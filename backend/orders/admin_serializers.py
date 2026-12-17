from decimal import Decimal

from django.utils.translation import gettext as _
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from catalog.models import Color, Cut, Motif, PrintArea, ProductType
from catalog.serializers import MotifPreviewPlacementSerializer
from customers.models import Customer
from shipping.models import Carrier

from . import services
from .models import CustomDesignPlacement, CustomPrintPrice, DeliveryType, Order, OrderItem, PaymentMethod, PohodaInvoice, QuantityDiscount


class CustomerRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Customer
        fields = ['id', 'email', 'phone', 'first_name', 'last_name', 'company_name']


class CarrierRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Carrier
        fields = ['id', 'name', 'code']


class MotifRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Motif
        fields = ['id', 'name', 'slug']


class ProductTypeRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductType
        fields = ['id', 'name']


class CutRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Cut
        fields = ['id', 'name']


class ColorRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Color
        fields = ['id', 'name', 'hex_value']


class PrintAreaRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = PrintArea
        fields = ['id', 'name', 'width_mm', 'height_mm', 'x_mm', 'y_mm']


class AdminPlacementSerializer(serializers.ModelSerializer):
    print_area = PrintAreaRefSerializer(read_only=True)

    class Meta:
        model = CustomDesignPlacement
        fields = ['id', 'print_area', 'url', 'x', 'y', 'width', 'height', 'rotation_deg']


class AdminOrderItemSerializer(serializers.ModelSerializer):
    preview_placement = serializers.SerializerMethodField()

    @extend_schema_field(MotifPreviewPlacementSerializer(allow_null=True))
    def get_preview_placement(self, item):
        if not item.motif_id:
            return None
        return next((placement for placement in item.motif.preview_placements
                     if placement['product_type_id'] == str(item.product_type_id)), None)

    design_image_url = serializers.ImageField(source='motif.design_image', read_only=True, allow_null=True)
    motif = MotifRefSerializer(read_only=True, allow_null=True)
    product_type = ProductTypeRefSerializer(read_only=True)
    cut = CutRefSerializer(read_only=True)
    color = ColorRefSerializer(read_only=True)
    placements = AdminPlacementSerializer(source='design_placements', many=True, read_only=True)

    class Meta:
        model = OrderItem
        fields = [
            'id', 'is_custom', 'motif', 'custom_text', 'product_type', 'cut', 'color',
            'size', 'item_label', 'unit_price', 'quantity', 'placements', 'design_image_url', 'production_status',
            'preview_placement',
        ]
        read_only_fields = ['production_status']


class AdminOrderAddressSerializer(serializers.Serializer):
    full_name = serializers.CharField()
    company_name = serializers.CharField(required=False, allow_blank=True, default='')
    ico = serializers.CharField(required=False, allow_blank=True, default='')
    dic = serializers.CharField(required=False, allow_blank=True, default='')
    street = serializers.CharField()
    city = serializers.CharField()
    zip = serializers.CharField()
    country = serializers.CharField(default='CZ')


class AdminOrderListItemSerializer(serializers.ModelSerializer):
    motif = MotifRefSerializer(read_only=True, allow_null=True)
    product_type = ProductTypeRefSerializer(read_only=True)
    cut = CutRefSerializer(read_only=True)
    color = ColorRefSerializer(read_only=True)

    class Meta:
        model = OrderItem
        fields = [
            'id', 'is_custom', 'motif', 'custom_text', 'product_type', 'cut', 'color',
            'size', 'item_label', 'unit_price', 'quantity',
        ]


class AdminPohodaInvoiceSerializer(serializers.ModelSerializer):
    pdf_url = serializers.SerializerMethodField()

    class Meta:
        model = PohodaInvoice
        fields = [
            'status', 'pohoda_invoice_number', 'last_error', 'attempts',
            'pdf_url', 'pdf_fetch_last_error',
            'pdf_delivery_last_error', 'pdf_delivery_attempts', 'pdf_delivered_at',
            'created_at',
        ]

    def get_pdf_url(self, obj) -> str | None:
        return obj.pdf_file.url if obj.pdf_file else None


class AdminOrderListSerializer(serializers.ModelSerializer):
    customer_email = serializers.CharField(source='customer.email', read_only=True)
    customer_first_name = serializers.CharField(source='customer.first_name', read_only=True)
    customer_last_name = serializers.CharField(source='customer.last_name', read_only=True)
    customer_name = serializers.SerializerMethodField()
    item_count = serializers.IntegerField(read_only=True)
    has_custom = serializers.BooleanField(read_only=True)
    items = AdminOrderListItemSerializer(many=True, read_only=True)
    carrier = CarrierRefSerializer(read_only=True, allow_null=True)
    pohoda_invoice = serializers.SerializerMethodField()
    recipient_compatible = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            'id', 'order_number', 'customer_email', 'customer_first_name', 'customer_last_name', 'customer_name', 'created_at',
            'item_count', 'total', 'currency', 'status', 'payment_status', 'shipment_status', 'has_custom',
            'items', 'carrier', 'delivery_type', 'payment_method', 'note', 'tracking_number',
            'carrier_shipment_id', 'pohoda_invoice', 'recipient_compatible',
        ]

    def get_customer_name(self, obj) -> str:
        return f'{obj.customer.first_name} {obj.customer.last_name}'.strip()

    def get_recipient_compatible(self, obj) -> bool:
        # Packeta shipment creation sends the *customer's* name/company, not
        # a distinct shipping recipient - mirrors the same check the admin
        # order detail page makes client-side, so a one-click "create
        # shipment" action from the list doesn't need the full shipping
        # address just to gate itself.
        normalize = lambda value: ' '.join((value or '').split()).casefold()  # noqa: E731
        return (
            normalize(obj.shipping_full_name) == normalize(f'{obj.customer.first_name} {obj.customer.last_name}')
            and normalize(obj.shipping_company_name) == normalize(obj.customer.company_name)
        )

    @extend_schema_field(AdminPohodaInvoiceSerializer(allow_null=True))
    def get_pohoda_invoice(self, obj):
        # `.all()` reuses the list view's prefetch_related cache; any
        # filter()/exclude() chained onto the related manager would issue a
        # fresh query per order instead (defeating the prefetch).
        active = next(
            (invoice for invoice in obj.pohoda_invoices.all() if invoice.status != PohodaInvoice.Status.SUPERSEDED),
            None,
        )
        return AdminPohodaInvoiceSerializer(active).data if active is not None else None


class AdminPohodaInvoiceListSerializer(serializers.ModelSerializer):
    """For the cross-order invoice registry (`GET /admin/pohoda-invoices`) -
    `has_pdf` rather than a direct `pdf_url`, since the admin UI downloads
    through the authenticated `/admin/orders/{id}/pohoda-invoice/pdf`
    action (keyed by `order_id` below), not the public media path.
    """
    order_id = serializers.UUIDField(source='order.id', read_only=True)
    customer_first_name = serializers.CharField(source='order.customer.first_name', read_only=True)
    customer_last_name = serializers.CharField(source='order.customer.last_name', read_only=True)
    customer_email = serializers.CharField(source='order.customer.email', read_only=True)
    has_pdf = serializers.SerializerMethodField()

    class Meta:
        model = PohodaInvoice
        fields = [
            'id', 'order_id', 'order_number', 'customer_first_name', 'customer_last_name', 'customer_email',
            'status', 'pohoda_invoice_number', 'total_amount', 'currency',
            'last_error', 'pdf_fetch_last_error', 'pdf_delivery_last_error', 'pdf_delivered_at',
            'has_pdf', 'created_at',
        ]

    def get_has_pdf(self, obj) -> bool:
        return bool(obj.pdf_file)


class AdminOrderDetailSerializer(serializers.ModelSerializer):
    customer = CustomerRefSerializer(read_only=True)
    carrier = CarrierRefSerializer(read_only=True, allow_null=True)
    status_label = serializers.CharField(source='get_status_display', read_only=True)
    items = AdminOrderItemSerializer(many=True, read_only=True)
    billing = serializers.SerializerMethodField()
    shipping = serializers.SerializerMethodField()
    allowed_transitions = serializers.SerializerMethodField()
    is_locked = serializers.SerializerMethodField()
    pohoda_invoice = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            'id', 'order_number', 'customer', 'status', 'status_label',
            'subtotal', 'shipping_cost', 'shipping_cost_manual', 'total', 'currency',
            'carrier', 'delivery_type', 'pickup_point_id', 'pickup_point_name',
            'tracking_number', 'carrier_shipment_id', 'shipment_status', 'carrier_status_text', 'carrier_checked_at',
            'payment_method', 'payment_status',
            'billing', 'shipping', 'note', 'items',
            'allowed_transitions', 'is_locked', 'pohoda_invoice',
            'confirmed_at', 'created_at', 'updated_at',
        ]

    @extend_schema_field(AdminPohodaInvoiceSerializer(allow_null=True))
    def get_pohoda_invoice(self, obj):
        active = obj.pohoda_invoices.exclude(status=PohodaInvoice.Status.SUPERSEDED).first()
        return AdminPohodaInvoiceSerializer(active).data if active is not None else None

    @extend_schema_field(AdminOrderAddressSerializer)
    def get_billing(self, obj):
        return AdminOrderAddressSerializer({
            'full_name': obj.billing_full_name, 'company_name': obj.billing_company_name,
            'ico': obj.billing_ico, 'dic': obj.billing_dic, 'street': obj.billing_street,
            'city': obj.billing_city, 'zip': obj.billing_zip, 'country': obj.billing_country,
        }).data

    @extend_schema_field(AdminOrderAddressSerializer)
    def get_shipping(self, obj):
        return AdminOrderAddressSerializer({
            'full_name': obj.shipping_full_name, 'company_name': obj.shipping_company_name,
            'ico': '', 'dic': '', 'street': obj.shipping_street,
            'city': obj.shipping_city, 'zip': obj.shipping_zip, 'country': obj.shipping_country,
        }).data

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_allowed_transitions(self, obj):
        return services.get_allowed_transitions(obj)

    def get_is_locked(self, obj) -> bool:
        return obj.status not in services.EDITABLE_STATUSES


class AdminOrderUpdateSerializer(serializers.Serializer):
    """PATCH /orders/{id} - addresses/carrier/delivery/payment method/note.
    trackingNumber is handled separately by the view since it may change in
    any status; everything else here is locked outside status NEW.
    """
    billing = AdminOrderAddressSerializer(required=False)
    shipping = AdminOrderAddressSerializer(required=False)
    carrier_id = serializers.PrimaryKeyRelatedField(
        source='carrier', queryset=Carrier.objects.all(), required=False, allow_null=True,
    )
    delivery_type = serializers.ChoiceField(choices=DeliveryType.choices, required=False, allow_null=True)
    pickup_point_id = serializers.CharField(required=False, allow_blank=True)
    pickup_point_name = serializers.CharField(required=False, allow_blank=True)
    payment_method = serializers.ChoiceField(choices=PaymentMethod.choices, required=False, allow_null=True)
    note = serializers.CharField(required=False, allow_blank=True)
    tracking_number = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        # Partial update - only cross-check carrier/delivery_type against
        # the resulting state (this PATCH's value if present, else the
        # order's current value) when either one is actually being changed.
        if 'delivery_type' not in attrs and 'carrier' not in attrs:
            return attrs

        delivery_type = attrs['delivery_type'] if 'delivery_type' in attrs else (
            self.instance.delivery_type if self.instance else None
        )
        carrier = attrs['carrier'] if 'carrier' in attrs else (self.instance.carrier if self.instance else None)

        if delivery_type == DeliveryType.PERSONAL_PICKUP:
            if carrier is not None:
                raise serializers.ValidationError(_('Personal pickup must not have a carrier.'))
        elif delivery_type:
            if carrier is None:
                raise serializers.ValidationError(_('A carrier is required for this delivery type.'))
            if delivery_type == DeliveryType.PICKUP_POINT:
                pickup_point_id = attrs.get(
                    'pickup_point_id', self.instance.pickup_point_id if self.instance else '',
                )
                pickup_point_name = attrs.get(
                    'pickup_point_name', self.instance.pickup_point_name if self.instance else '',
                )
                if not pickup_point_id or not pickup_point_name:
                    raise serializers.ValidationError(
                        _('A pickup point requires both pickupPointId and pickupPointName.'),
                    )
        return attrs


LOCKED_UPDATE_FIELDS = {
    'billing', 'shipping', 'carrier_id', 'delivery_type',
    'pickup_point_id', 'pickup_point_name', 'payment_method', 'note',
}


class AdminOrderItemPriceSerializer(serializers.Serializer):
    unit_price = serializers.IntegerField(required=False, allow_null=True, min_value=0)
    quantity = serializers.IntegerField(required=False, min_value=1, max_value=services.MAX_ITEM_QUANTITY)


class AdminShippingCostSerializer(serializers.Serializer):
    shipping_cost = serializers.IntegerField(min_value=0)


class AdminConfirmOrderSerializer(serializers.Serializer):
    message = serializers.CharField(required=False, allow_blank=True)


class AdminOrderStatusSerializer(serializers.Serializer):
    status = serializers.CharField()
    note = serializers.CharField(required=False, allow_blank=True)


class AdminPaymentStatusSerializer(serializers.Serializer):
    payment_status = serializers.CharField()


class AdminCreateShipmentSerializer(serializers.Serializer):
    """POST /orders/{id}/shipment. `weight` isn't tracked anywhere on the
    order/items (no product weighs anything in this system) - admin weighs
    the package and enters it here. `value` overrides the insurance value
    sent to Packeta (defaults to the order's total) in case admin wants to
    declare something else.
    """
    weight = serializers.DecimalField(max_digits=6, decimal_places=3, min_value=Decimal('0.001'))
    value = serializers.IntegerField(required=False, min_value=0)


class AdminShipmentStatusSerializer(serializers.Serializer):
    shipment_status = serializers.CharField()
    tracking_number = serializers.CharField(required=False, allow_blank=True)


class AdminOrderMessageSerializer(serializers.Serializer):
    expected_email = serializers.EmailField()
    subject = serializers.RegexField(r'^[^\r\n]+\Z', max_length=180)
    message = serializers.CharField(max_length=10000)


class AdminResendEmailSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=[
        'ORDER_RECEIVED', 'ORDER_CONFIRMED', 'ORDER_SHIPPED', 'ORDER_CANCELLED',
    ])


class AdminPlacementUpdateSerializer(serializers.Serializer):
    print_area_id = serializers.PrimaryKeyRelatedField(source='print_area', queryset=PrintArea.objects.all(), required=False)
    x = serializers.IntegerField(required=False)
    y = serializers.IntegerField(required=False)
    width = serializers.IntegerField(required=False, min_value=1)
    height = serializers.IntegerField(required=False, min_value=1)
    rotation_deg = serializers.IntegerField(required=False)


class AdminCustomPrintPriceSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomPrintPrice
        fields = ['price', 'updated_at']
        read_only_fields = ['updated_at']


class AdminQuantityDiscountSerializer(serializers.ModelSerializer):
    min_quantity = serializers.IntegerField(min_value=1, max_value=2147483647)
    discount_percent = serializers.IntegerField(min_value=1, max_value=100)

    class Meta:
        model = QuantityDiscount
        fields = ['id', 'min_quantity', 'discount_percent', 'is_active']

    def validate_min_quantity(self, value):
        tiers = QuantityDiscount.objects.filter(min_quantity=value)
        if self.instance:
            tiers = tiers.exclude(pk=self.instance.pk)
        if tiers.exists():
            raise serializers.ValidationError('Pro tento počet kusů už sleva existuje.')
        return value
