from django.db import transaction
from django.db.models import CharField, Count, Exists, OuterRef, Prefetch, Q
from django.db.models.functions import Cast
from django.utils.translation import gettext as _
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, OpenApiTypes, extend_schema, extend_schema_view
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import MethodNotAllowed, NotFound
from rest_framework.response import Response

from accounts.permissions import IsAdmin
from core.exceptions import ContactUnavailableError
from core.pagination import AdminPagination
from shipping.models import CourierPickupPacket

from . import services
from .admin_serializers import (
    LOCKED_UPDATE_FIELDS,
    AdminConfirmOrderSerializer,
    AdminCreateShipmentSerializer,
    AdminCustomPrintPriceSerializer,
    AdminQuantityDiscountSerializer,
    AdminOrderDetailSerializer,
    AdminOrderItemPriceSerializer,
    AdminOrderListSerializer,
    AdminOrderMessageSerializer,
    AdminOrderStatusSerializer,
    AdminOrderUpdateSerializer,
    AdminPaymentStatusSerializer,
    AdminPlacementUpdateSerializer,
    AdminResendEmailSerializer,
    AdminShipmentStatusSerializer,
    AdminShippingCostSerializer,
)
from .models import QuantityDiscount, CustomPrintPrice, Order, OrderItem, OrderStatus, PaymentStatus, ShipmentStatus
from .serializers import OrderCreateSerializer

_TAG = ['Admin - objednávky']

_ORDERING_MAP = {
    '-createdAt': '-created_at',
    'createdAt': 'created_at',
    'total': 'total',
    '-total': '-total',
    'orderNumber': 'order_number',
    '-orderNumber': '-order_number',
}

_ITEM_ID_PARAM = OpenApiParameter('item_id', str, OpenApiParameter.PATH, description='UUID položky objednávky (order_items.id).')
_PLACEMENT_ID_PARAM = OpenApiParameter('placement_id', str, OpenApiParameter.PATH, description='UUID umístění potisku.')


@method_decorator(never_cache, name='dispatch')
@extend_schema_view(
    list=extend_schema(
        tags=_TAG,
        summary='Seznam objednávek',
        parameters=[OpenApiParameter(name, str, OpenApiParameter.QUERY) for name in (
            'status', 'paymentStatus', 'shipmentStatus', 'paymentMethod', 'carrier',
            'customer', 'hasCustom', 'pickupEligible', 'createdFrom', 'createdTo', 'q', 'ordering',
        )],
        description=(
            'Filtry: `status` (víc hodnot oddělených čárkou, např. '
            '`NEW,PAID,PROCESSING`), `paymentStatus` (PENDING bez dobírky, storen a refundací), `shipmentStatus`, '
            '`paymentMethod`, `carrier` (id dopravce), `customer` (id '
            'zákazníka - pro zobrazení "všechny objednávky tohoto zákazníka"), '
            '`hasCustom` (true/false - jen objednávky s/bez vlastního potisku), '
            '`createdFrom`/`createdTo` (ISO datum), `q` (fulltext: číslo '
            'objednávky, e-mail a jméno zákazníka, sledovací číslo). Řazení '
            '`ordering`: `-createdAt` (výchozí), `total`, `orderNumber` (a '
            'jejich varianty s/bez pomlčky). Řádek obsahuje `itemCount` a '
            '`hasCustom` jako anotace z databáze (ne N+1).'
        ),
    ),
    retrieve=extend_schema(
        tags=_TAG,
        summary='Detail objednávky',
        description=(
            'Kompletní detail: zákazník, obě adresy, doprava, platba, '
            'poznámka, rozpad položek (motiv/typ/střih/barva/velikost/cena) a u '
            'vlastních položek `customText` + umístění s náhledem a názvem '
            'bloku. Navíc:\n'
            '- `allowedTransitions` - do kterých stavů lze objednávku z jejího '
            'aktuálního stavu právě teď posunout; prázdné '
            'pole = žádný přechod není momentálně možný.\n'
            '- `isLocked` - `true` mimo stav NEW, kdy nejde '
            'měnit ceny, dopravu ani adresy (`trackingNumber` lze měnit '
            'kdykoli).\n'
            '- `confirmedAt` - kdy admin objednávku naposledy potvrdil '
            '(`null` = ještě nikdy, nebo byla potvrzená cena od té doby '
            'změněna a potvrzení tím zaniklo).'
        ),
    ),
)
class AdminOrderViewSet(viewsets.ModelViewSet):
    """Objednávky - jádro administrace. Nikdy se nemažou, zrušení = status CANCELLED."""
    permission_classes = [IsAdmin]
    http_method_names = ['get', 'post', 'patch', 'put', 'delete', 'head', 'options']
    filter_backends = []  # every filter below is bespoke (comma lists, camelCase params)

    def get_queryset(self):
        # has_custom must be an Exists() subquery, not a Case/When sourced
        # from the items relation - combining a relation-sourced expression
        # with the Count aggregate below in one annotate() forces an implicit
        # GROUP BY that includes has_custom, which produces one row PER
        # DISTINCT has_custom VALUE for an order that has both a catalog and
        # a custom item (i.e. the same order twice). Exists() is evaluated
        # per-outer-row via a correlated subquery and never joins into the
        # FROM clause, so it can't disturb the Count aggregate.
        has_custom_item = OrderItem.objects.filter(order=OuterRef('pk'), is_custom=True)
        queryset = (
            Order.objects.select_related('customer', 'carrier')
            .annotate(
                item_count=Count('items', distinct=True),
                has_custom=Exists(has_custom_item),
            )
        )
        params = self.request.query_params
        if self.action == 'list':
            queryset = queryset.prefetch_related(
                Prefetch('items', queryset=OrderItem.objects.select_related('motif', 'product_type', 'cut', 'color')),
                'pohoda_invoices',
            )

        status_param = params.get('status')
        if status_param:
            queryset = queryset.filter(status__in=[v.strip() for v in status_param.split(',') if v.strip()])

        payment_status = params.get('paymentStatus')
        if payment_status == PaymentStatus.PENDING:
            queryset = queryset.awaiting_payment()
        elif payment_status:
            queryset = queryset.filter(payment_status=payment_status)

        for model_field, query_param in (
            ('shipment_status', 'shipmentStatus'),
            ('payment_method', 'paymentMethod'),
            ('carrier_id', 'carrier'),
            ('customer_id', 'customer'),
        ):
            value = params.get(query_param)
            if value:
                queryset = queryset.filter(**{model_field: value})

        has_custom = params.get('hasCustom')
        if has_custom is not None:
            wants_custom = has_custom.lower() in ('1', 'true', 'yes')
            queryset = queryset.filter(Exists(has_custom_item)) if wants_custom else queryset.exclude(Exists(has_custom_item))

        if params.get('pickupEligible') == 'true':
            reserved = CourierPickupPacket.objects.annotate(packet_code=Cast('packet_id', CharField())).filter(
                packet_code=OuterRef('carrier_shipment_id'),
            )
            queryset = queryset.filter(
                carrier__code='PACKETA', carrier_shipment_id__regex=r'^[1-9][0-9]{0,18}$',
                shipment_status__in=[ShipmentStatus.CREATED, ShipmentStatus.LABEL_PRINTED],
            ).exclude(status__in=[OrderStatus.CANCELLED, OrderStatus.REFUNDED]).exclude(Exists(reserved))

        created_from = params.get('createdFrom')
        if created_from:
            queryset = queryset.filter(created_at__date__gte=created_from)
        created_to = params.get('createdTo')
        if created_to:
            queryset = queryset.filter(created_at__date__lte=created_to)

        search_term = params.get('q')
        if search_term:
            queryset = queryset.filter(
                Q(order_number__icontains=search_term)
                | Q(customer__email__icontains=search_term)
                | Q(customer__first_name__icontains=search_term)
                | Q(customer__last_name__icontains=search_term)
                | Q(tracking_number__icontains=search_term)
            )

        ordering = _ORDERING_MAP.get(params.get('ordering', '-createdAt'), '-created_at')
        return queryset.order_by(ordering, 'id')

    def get_serializer_class(self):
        if self.action == 'list':
            return AdminOrderListSerializer
        if self.action == 'create':
            return OrderCreateSerializer
        return AdminOrderDetailSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.action == 'create':
            context['is_admin'] = True
        return context

    @extend_schema(
        tags=_TAG,
        summary='Ručně založit objednávku (telefon/e-mail)',
        description=(
            'Pro objednávky přijaté telefonicky nebo e-mailem, kdy je admin '
            'zadává za zákazníka. **Stejné tělo a validace jako veřejné `POST '
            '/orders`**, se dvěma rozdíly: `termsAccepted` není povinné a u '
            'položek navíc smíš poslat `unitPrice` rovnou (hodí se pro vlastní '
            'potisk, kde cenu domlouváš předem telefonem - bez toho zůstane '
            '`unitPrice` null jako u veřejné cesty). Zákazník se stejně jako '
            'při veřejném checkoutu dohledá/založí podle e-mailu.'
        ),
        request=OrderCreateSerializer,
        responses={201: AdminOrderDetailSerializer},
    )
    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order = serializer.save()
        detail = AdminOrderDetailSerializer(order, context=self.get_serializer_context())
        return Response(detail.data, status=status.HTTP_201_CREATED)

    @extend_schema(
        tags=_TAG,
        summary='Upravit adresy, dopravu, platební metodu, poznámku',
        description=(
            'Částečná úprava (PATCH) - pošli jen pole, která měníš. '
            '`billing`/`shipping`/`carrierId`/`deliveryType`/`pickupPointId`/'
            '`pickupPointName`/`paymentMethod`/`note` jdou měnit **jen ve '
            'stavu NEW** - jinde vrátí 409 `ORDER_LOCKED`. '
            '`trackingNumber` je výjimka a smí se měnit kdykoli (i na '
            'odeslané/doručené objednávce, pro dodatečnou opravu). Pro ocenění '
            'položek a dopravy použij samostatné endpointy '
            '(`.../items/{itemId}`, `.../shipping-cost`), ne tento. Změna '
            'dopravce, doručení nebo platební metody přepočítá automatickou '
            'dopravu a zruší potvrzení; ruční cena zůstává zachovaná.'
        ),
        request=AdminOrderUpdateSerializer,
        responses={
            200: AdminOrderDetailSerializer,
            409: OpenApiResponse(description='ORDER_LOCKED - objednávka není ve stavu NEW.'),
        },
    )
    @transaction.atomic
    def partial_update(self, request, *args, **kwargs):
        order = self.get_object()
        serializer = AdminOrderUpdateSerializer(order, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if set(data.keys()) & LOCKED_UPDATE_FIELDS:
            services.ensure_order_editable(order)

        if 'billing' in data:
            billing = data['billing']
            order.billing_full_name = billing['full_name']
            order.billing_company_name = billing.get('company_name', '')
            order.billing_ico = billing.get('ico', '')
            order.billing_dic = billing.get('dic', '')
            order.billing_street = billing['street']
            order.billing_city = billing['city']
            order.billing_zip = billing['zip']
            order.billing_country = billing.get('country', 'CZ')
        if 'shipping' in data:
            shipping = data['shipping']
            order.shipping_full_name = shipping['full_name']
            order.shipping_company_name = shipping.get('company_name', '')
            order.shipping_street = shipping['street']
            order.shipping_city = shipping['city']
            order.shipping_zip = shipping['zip']
            order.shipping_country = shipping.get('country', 'CZ')
        if 'carrier' in data:
            order.carrier = data['carrier']
        if 'delivery_type' in data:
            order.delivery_type = data['delivery_type']
        if 'pickup_point_id' in data:
            order.pickup_point_id = data['pickup_point_id']
        if 'pickup_point_name' in data:
            order.pickup_point_name = data['pickup_point_name']
        if 'payment_method' in data:
            order.payment_method = data['payment_method']
        if 'note' in data:
            order.note = data['note']
        if 'tracking_number' in data:
            order.tracking_number = data['tracking_number']  # never locked

        order.save()
        if {'carrier', 'delivery_type', 'payment_method'} & data.keys():
            services.refresh_order_shipping(order)
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(exclude=True)
    def update(self, request, *args, **kwargs):
        # 'put' is in http_method_names only so the shipping-cost action can
        # use PUT (per the API guide) - that enables the router's default
        # full-replace PUT on the detail route too (ModelViewSet always
        # provides `update`), which was never intended or designed for. Block
        # it explicitly instead of leaving an untested full-replace live.
        raise MethodNotAllowed('PUT')

    @extend_schema(exclude=True)
    def destroy(self, request, *args, **kwargs):
        # Same reasoning as update() above, for 'delete' (needed only for
        # the shipping-cost reset action) - orders are never hard-deleted,
        # cancellation is a status (see class docstring).
        raise MethodNotAllowed('DELETE')

    @extend_schema(
        tags=_TAG,
        summary='Ocenit položku objednávky',
        description=(
            '**Ruční přepsání ceny položky** - katalogová i vlastní položka '
            'má cenu spočítanou automaticky už při vytvoření objednávky '
            '(katalogová: motiv + typ oblečení; vlastní potisk: jednotná '
            'cena z `/admin/custom-print-price` + typ oblečení), tento '
            'endpoint slouží jen k ruční opravě. `unitPrice` v haléřích '
            '(pošli `null` pro vrácení položky do stavu "bez ceny") a/nebo '
            '`quantity` (1-500) - obě pole nepovinná, pošli jen to, co '
            'měníš. Po uložení se automaticky přepočítá `subtotal` a '
            '`total` celé objednávky a vrátí se **celá objednávka**, ne jen '
            'položka. Jen ve stavu NEW, jinak 409 `ORDER_LOCKED`. Pokud byla '
            'objednávka už potvrzená (`confirmedAt` nebylo null), změna ceny '
            'potvrzení zruší (`confirmedAt` → null) - admin musí zavolat '
            '`/confirm` znovu, aby zákazník dostal e-mail s aktuální cenou.'
        ),
        parameters=[_ITEM_ID_PARAM],
        request=AdminOrderItemPriceSerializer,
        responses={
            200: AdminOrderDetailSerializer,
            404: OpenApiResponse(description='Položka s daným item_id v této objednávce neexistuje.'),
            409: OpenApiResponse(description='ORDER_LOCKED - objednávka není ve stavu NEW.'),
        },
    )
    @action(detail=True, methods=['patch'], url_path=r'items/(?P<item_id>[^/.]+)')
    @transaction.atomic
    def update_item(self, request, pk=None, item_id=None):
        order = Order.objects.select_for_update().get(pk=self.get_object().pk)
        item = order.items.filter(id=item_id).first()
        if item is None:
            raise NotFound(_('Item not found.'))

        serializer = AdminOrderItemPriceSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        kwargs = {k: v for k, v in serializer.validated_data.items() if k in ('unit_price', 'quantity')}
        services.update_item_pricing(order, item, **kwargs)

        order.refresh_from_db()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=_TAG,
        summary='Upravit umístění vlastního potisku',
        description=(
            'Oprava rozměrů/pozice/rotace umístění, nebo přesun na jiný '
            'tiskový blok (`printAreaId`) - všechna pole nepovinná, pošli jen '
            'co měníš. Server znovu zkontroluje, že (případně nový) tiskový '
            'blok patří ke stejnému typu oblečení jako položka a že se '
            '(případně nové) rozměry vejdou do bloku - při porušení 422, '
            'stejně jako při `POST /orders`. Jen ve stavech '
            'NEW, jinak 409 `ORDER_LOCKED`.'
        ),
        parameters=[_ITEM_ID_PARAM, _PLACEMENT_ID_PARAM],
        request=AdminPlacementUpdateSerializer,
        responses={
            200: AdminOrderDetailSerializer,
            404: OpenApiResponse(description='Položka nebo umístění s daným id v této objednávce neexistuje.'),
            409: OpenApiResponse(description='ORDER_LOCKED - objednávka není ve stavu NEW.'),
            422: OpenApiResponse(description='Blok jiného typu oblečení, nebo umístění se nevejde do rozměrů bloku.'),
        },
    )
    @action(detail=True, methods=['patch'], url_path=r'items/(?P<item_id>[^/.]+)/placements/(?P<placement_id>[^/.]+)')
    @transaction.atomic
    def update_placement(self, request, pk=None, item_id=None, placement_id=None):
        order = Order.objects.select_for_update().get(pk=self.get_object().pk)
        services.ensure_order_editable(order)
        item = order.items.filter(id=item_id).first()
        if item is None:
            raise NotFound(_('Item not found.'))
        placement = item.design_placements.filter(id=placement_id).first()
        if placement is None:
            raise NotFound(_('Placement not found.'))

        serializer = AdminPlacementUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        print_area = data.get('print_area', placement.print_area)
        width = data.get('width', placement.width)
        height = data.get('height', placement.height)
        x = data.get('x', placement.x)
        y = data.get('y', placement.y)

        if print_area.product_type_id != item.product_type_id:
            raise services.BusinessError(
                _('The print area belongs to a different product type than the item.'),
                code='PRINT_AREA_PRODUCT_TYPE_MISMATCH',
            )
        services.validate_placement_bounds(print_area, x, y, width, height)

        changed = any(getattr(placement, field) != value for field, value in data.items())
        for field in ('print_area', 'x', 'y', 'width', 'height', 'rotation_deg'):
            if field in data:
                setattr(placement, field, data[field])
        placement.save()
        if changed:
            item.production_status = 'WAITING'
            item.production_revision += 1
            item.save(update_fields=['production_status', 'production_revision'])

        order.refresh_from_db()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=_TAG,
        summary='Stáhnout originální podklad zákazníka',
        description=(
            'Stažení souboru, který zákazník nahrál pro vlastní potisk na '
            'dané umístění - pro tisk nebo kontrolu. Odpověď přesměruje na '
            'uložený soubor (`url` z `custom_design_placements`); v '
            'produkčním nastavení za privátním úložištěm by se toto chování '
            'nahradilo proxováním s `Content-Disposition: attachment`.'
        ),
        parameters=[_ITEM_ID_PARAM, _PLACEMENT_ID_PARAM],
        responses={
            302: OpenApiResponse(description='Přesměrování na uložený soubor.'),
            404: OpenApiResponse(description='Položka nebo umístění s daným id v této objednávce neexistuje.'),
        },
    )
    @action(detail=True, methods=['get'], url_path=r'items/(?P<item_id>[^/.]+)/placements/(?P<placement_id>[^/.]+)/file')
    def placement_file(self, request, pk=None, item_id=None, placement_id=None):
        from django.http import HttpResponseRedirect

        order = self.get_object()
        item = order.items.filter(id=item_id).first()
        if item is None:
            raise NotFound(_('Item not found.'))
        placement = item.design_placements.filter(id=placement_id).first()
        if placement is None:
            raise NotFound(_('Placement not found.'))
        # Local/dev storage serves files directly; swap for an attachment
        # proxy response if/when file storage moves behind a private bucket.
        return HttpResponseRedirect(placement.url)

    @extend_schema(
        methods=['PUT'],
        tags=_TAG,
        summary='Nastavit cenu dopravy',
        description=(
            '`shippingCost` v haléřích (`0` znamená dopravu zdarma, ne '
            '"nenastaveno" - rozdíl od `null`, které znamená "ještě '
            'nerozhodnuto"). Nastaví `shippingCostManual: true` - od té '
            'chvíle se cena dopravy při změně počtu kusů nepřepočítává '
            'automaticky (vrať se k automatice přes `DELETE` na stejné '
            'URL). Po uložení se přepočítá `total` celé objednávky. Jen ve '
            'stavu NEW, jinak 409 `ORDER_LOCKED`. Stejně '
            'jako u ocenění položky, pokud byla objednávka už potvrzená, '
            'tímto se potvrzení zruší a je nutné zavolat `/confirm` znovu.'
        ),
        request=AdminShippingCostSerializer,
        responses={
            200: AdminOrderDetailSerializer,
            409: OpenApiResponse(description='ORDER_LOCKED - objednávka není ve stavu NEW.'),
        },
    )
    @extend_schema(
        methods=['DELETE'],
        tags=_TAG,
        summary='Vrátit cenu dopravy na automatiku',
        description=(
            'Zruší `shippingCostManual` a dopočítá cenu dopravy znovu podle '
            'aktuálního dopravce, typu doručení a počtu kusů (stejně jako '
            'při vzniku objednávky) - `null`, pokud pro tuto kombinaci není '
            'nastavená cena. Jen ve stavu NEW, jinak 409 '
            '`ORDER_LOCKED`.'
        ),
        responses={
            200: AdminOrderDetailSerializer,
            409: OpenApiResponse(description='ORDER_LOCKED - objednávka není ve stavu NEW.'),
        },
    )
    @action(detail=True, methods=['put', 'delete'], url_path='shipping-cost')
    def shipping_cost(self, request, pk=None):
        order = self.get_object()
        if request.method == 'DELETE':
            services.reset_shipping_cost(order)
        else:
            serializer = AdminShippingCostSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            services.set_shipping_cost(order, serializer.validated_data['shipping_cost'])
        order.refresh_from_db()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=_TAG,
        summary='Export seznamu objednávek (Excel)',
        parameters=[OpenApiParameter(name, str, OpenApiParameter.QUERY) for name in (
            'status', 'paymentStatus', 'shipmentStatus', 'paymentMethod', 'carrier',
            'customer', 'hasCustom', 'pickupEligible', 'createdFrom', 'createdTo', 'q', 'ordering',
        )],
        description=(
            'Vrátí `.xlsx` soubor se stejnou množinou objednávek, jakou by vrátil '
            '`GET /admin/orders` se stejnými filtry (žádné stránkování - export '
            'vždy obsahuje všechny odpovídající řádky najednou, ne jen jednu '
            'stránku). Peněžní částky jsou v **Kč**, ne v haléřích jako jinde v '
            'API - tenhle soubor je pro lidi v Excelu, ne pro další zpracování '
            'přes API.'
        ),
        responses={
            (200, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'): OpenApiResponse(
                response=OpenApiTypes.BINARY,
                description='Soubor .xlsx, Content-Type application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.',
            ),
        },
    )
    @action(detail=False, methods=['get'], url_path='export')
    def export(self, request):
        from io import BytesIO

        from django.http import HttpResponse

        workbook = services.build_orders_export_workbook(self.get_queryset())
        buffer = BytesIO()
        workbook.save(buffer)

        response = HttpResponse(
            buffer.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = 'attachment; filename="objednavky.xlsx"'
        return response

    @extend_schema(
        tags=_TAG,
        summary='Založit zásilku u Packety',
        description=(
            'Zavolá Packeta API a založí zásilku - funguje pro výdejní místo '
            'i doručení na adresu podle `deliveryType` objednávky. `weight` '
            '(kg) je povinné, nic v systému váhu balíku nepočítá, admin ji '
            'zadá podle skutečnosti. `value` (haléře) je nepovinný override '
            'pojistné hodnoty, jinak se použije `total` objednávky. '
            'Vyžaduje nastaveného dopravce PACKETA a `deliveryType` na '
            'objednávce. Výsledné `trackingNumber` a `carrierShipmentId` se '
            'uloží na objednávku. Nejde zavolat podruhé pro stejnou '
            'objednávku (409 `SHIPMENT_ALREADY_CREATED`) - zásilka u Packety '
            'by se zdvojila.'
        ),
        request=AdminCreateShipmentSerializer,
        responses={
            200: AdminOrderDetailSerializer,
            409: OpenApiResponse(description='SHIPMENT_ALREADY_CREATED - zásilka pro tuto objednávku už existuje.'),
            502: OpenApiResponse(description='CARRIER_API_ERROR - Packeta vrátila chybu (špatné údaje, neplatné apiPassword, ...).'),
        },
    )
    @action(detail=True, methods=['post'], url_path='shipment')
    def create_shipment(self, request, pk=None):
        order = self.get_object()
        serializer = AdminCreateShipmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.create_shipment(
            order,
            weight=serializer.validated_data['weight'],
            value=serializer.validated_data.get('value'),
        )
        order.refresh_from_db()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=_TAG,
        summary='Stáhnout štítek zásilky',
        description=(
            'Stáhne PDF se štítkem zásilky od Packety (vyžaduje už založenou '
            'zásilku, jinak 422). Při prvním stažení posune `shipmentStatus` '
            'z CREATED na LABEL_PRINTED.'
        ),
        responses={
            (200, 'application/pdf'): OpenApiResponse(response=OpenApiTypes.BINARY, description='PDF se štítkem.'),
            422: OpenApiResponse(description='SHIPMENT_NOT_CREATED - zásilka pro tuto objednávku ještě nebyla založena.'),
            502: OpenApiResponse(description='CARRIER_API_ERROR - Packeta vrátila chybu.'),
        },
    )
    @action(detail=True, methods=['get'], url_path='shipment/label')
    def shipment_label(self, request, pk=None):
        from django.http import HttpResponse

        order = self.get_object()
        pdf_bytes = services.get_shipment_label_pdf(order)
        response = HttpResponse(pdf_bytes, content_type='application/pdf')
        response['Content-Disposition'] = f'inline; filename="{order.order_number}-label.pdf"'
        return response

    @extend_schema(
        tags=_TAG,
        summary='Zjistit aktuální stav zásilky u Packety',
        description=(
            'Zavolá Packeta API (`packetStatus`) a zjistí aktuální stav '
            'zásilky v jejich síti. Pokud se mapuje na náš '
            '`shipmentStatus` (CREATED/IN_TRANSIT/DELIVERED/RETURNED/CANCELLED) a je '
            'to posun **dopředu**, uloží se - stav nikdy nejde zpátky, i '
            'kdyby Packeta vrátila zastaralá data. Vyžaduje už založenou '
            'zásilku (422 `SHIPMENT_NOT_CREATED`, pokud ne).'
        ),
        responses={
            200: AdminOrderDetailSerializer,
            422: OpenApiResponse(description='SHIPMENT_NOT_CREATED - zásilka pro tuto objednávku ještě nebyla založena.'),
            502: OpenApiResponse(description='CARRIER_API_ERROR - Packeta vrátila chybu.'),
        },
    )
    @action(detail=True, methods=['get'], url_path='shipment/status')
    def shipment_tracking(self, request, pk=None):
        order = self.get_object()
        services.sync_shipment_status(order)
        order.refresh_from_db()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=_TAG,
        summary='Potvrdit objednávku zákazníkovi',
        description=(
            'Odešle zákazníkovi e-mail s finální cenou a platebními '
            'instrukcemi (u platby převodem: účet, částka, variabilní '
            'symbol). Vyžaduje, aby `total` nebyl `null` (všechny položky '
            'oceněné + nastavená doprava), jinak 422 `ORDER_NOT_PRICED`. '
            'Nastaví `confirmedAt` na aktuální čas - to je podmínka pro '
            'pozdější přechod NEW → PROCESSING. Nepovinné `message` je osobní '
            'text admina, který se vloží do e-mailu (např. poznámka k '
            'objednávce). **Je idempotentní** - opakované volání jen znovu '
            'pošle e-mail, nic se tím nerozbije. Potvrzovat lze jen '
            'editovatelný stav NEW; jinak 409 ORDER_LOCKED.'
        ),
        request=AdminConfirmOrderSerializer,
        responses={
            200: AdminOrderDetailSerializer,
            422: OpenApiResponse(description='ORDER_NOT_PRICED - total je stále null.'),
            409: OpenApiResponse(description='ORDER_LOCKED - objednávka již není editovatelná.'),
        },
    )
    @action(detail=True, methods=['post'])
    def confirm(self, request, pk=None):
        from .emails import send_order_confirmed_email

        order = self.get_object()
        serializer = AdminConfirmOrderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message = serializer.validated_data.get('message')
        with transaction.atomic():
            services.confirm_order(order)
            transaction.on_commit(lambda: send_order_confirmed_email(order, message=message))
        order.refresh_from_db()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=_TAG,
        summary='Vystavit/exportovat fakturu v POHODĚ',
        description=(
            'Synchronně vystaví vydanou fakturu v POHODĚ (mServer) a hned stáhne její '
            'PDF - nezávisí na `/confirm`, admin ji spouští, kdy uzná za vhodné. '
            'Je bezpečné volat opakovaně na stejnou objednávku: podle toho, kde se '
            'předchozí pokus zastavil, buď znovu zkusí vystavení se stejným `request_id` '
            '(POHODA odmítne duplicitu, takže nikdy nevznikne druhá faktura), nebo jen '
            'doplní stažení PDF, pokud už je faktura vystavená. Při selhání (POHODA '
            'nedostupná, nebo fakturu odmítla) vrátí chybu - admin to zopakuje tímto '
            'stejným tlačítkem, až se podaří.'
        ),
        request=None,
        responses={
            200: AdminOrderDetailSerializer,
            422: OpenApiResponse(description='ORDER_NOT_PRICED / POHODA_DISABLED / POHODA_INVOICE_REJECTED.'),
            502: OpenApiResponse(description='POHODA_API_ERROR - POHODA mServer nedostupná nebo vrátila neočekávanou odpověď.'),
        },
    )
    @action(detail=True, methods=['post'], url_path='pohoda-invoice/export')
    def pohoda_invoice_export(self, request, pk=None):
        from . import pohoda

        order = self.get_object()
        pohoda.export_invoice(order)
        order.refresh_from_db()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=_TAG,
        summary='Stáhnout PDF faktury POHODA',
        description=(
            'Vrátí PDF faktury stažené přes export (viz výše) přímo jako soubor - '
            'stejně jako `shipment/label`, ne přes veřejnou URL úložiště, protože '
            'faktura nese jméno/adresu/částku zákazníka. Vyžaduje, aby PDF už bylo '
            'stažené, jinak 404.'
        ),
        request=None,
        responses={
            (200, 'application/pdf'): OpenApiResponse(response=OpenApiTypes.BINARY, description='PDF faktury.'),
            404: OpenApiResponse(description='Faktura ještě nemá stažené PDF.'),
        },
    )
    @action(detail=True, methods=['get'], url_path='pohoda-invoice/pdf')
    def pohoda_invoice_pdf(self, request, pk=None):
        from django.http import HttpResponse

        from .models import PohodaInvoice

        order = self.get_object()
        invoice = order.pohoda_invoices.exclude(status=PohodaInvoice.Status.SUPERSEDED).first()
        if invoice is None or not invoice.pdf_file:
            raise NotFound('Faktura ještě nemá stažené PDF.')
        with invoice.pdf_file.open('rb') as fh:
            pdf_bytes = fh.read()
        response = HttpResponse(pdf_bytes, content_type='application/pdf')
        response['Content-Disposition'] = f'inline; filename="{invoice.order_number}.pdf"'
        return response

    @extend_schema(
        tags=_TAG,
        summary='Poslat fakturu POHODA zákazníkovi e-mailem',
        description=(
            'Odešle zákazníkovi PDF faktury už vystavené a stažené přes export '
            '(viz výše) - vyžaduje, aby faktura byla ISSUED a PDF staženo, jinak 422 '
            '`POHODA_INVOICE_NOT_READY`. Lze volat opakovaně (např. zákazník tvrdí, '
            'že e-mail nedošel) - pokaždé znovu odešle, nikdy nic nevystavuje v POHODĚ.'
        ),
        request=None,
        responses={
            200: AdminOrderDetailSerializer,
            422: OpenApiResponse(description='POHODA_INVOICE_NOT_READY - faktura ještě není vystavená/stažená.'),
            502: OpenApiResponse(description='INVOICE_EMAIL_FAILED - e-mail se nepodařilo odeslat.'),
        },
    )
    @action(detail=True, methods=['post'], url_path='pohoda-invoice/send-email')
    def pohoda_invoice_send_email(self, request, pk=None):
        from . import pohoda

        order = self.get_object()
        pohoda.send_invoice_email_to_customer(order)
        order.refresh_from_db()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=_TAG,
        summary='Změnit stav objednávky',
        description=(
            'Posune `status` podle pevné mapy povolených přechodů (viz návod, '
            'kapitola 3) - nepovolený přechod vrací 409 '
            '`INVALID_STATUS_TRANSITION`. Některé přechody navíc vyžadují '
            'splněnou podmínku (např. NEW→PAID potřebuje stanovený `total`, '
            'PROCESSING→SHIPPED potřebuje vyplněného dopravce) - při nesplnění '
            'také 409. Zjisti dopředu, co je právě povolené, z pole '
            '`allowedTransitions` v detailu objednávky. Speciální případ: '
            'cílový stav `PAID` u objednávky placené na dobírku se automaticky '
            'přesměruje na `PROCESSING` (dobírka nikdy neprochází stavem '
            'PAID). Návazné změny (např. SHIPPED nastaví `shipmentStatus` na '
            'HANDED_OVER, pokud byl nižší) se dějí automaticky. Nepovinné '
            '`note` jde k internímu záznamu.'
        ),
        request=AdminOrderStatusSerializer,
        responses={
            200: AdminOrderDetailSerializer,
            409: OpenApiResponse(description='INVALID_STATUS_TRANSITION - přechod není povolen nebo podmínka nesplněna.'),
        },
    )
    @action(detail=True, methods=['post'])
    def status(self, request, pk=None):
        from .emails import send_order_cancelled_email, send_order_shipped_email

        order = self.get_object()
        serializer = AdminOrderStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        target_status = serializer.validated_data['status']
        if target_status not in OrderStatus.values:
            raise serializers.ValidationError({'status': _('Unknown order status.')})

        with transaction.atomic():
            services.transition_order_status(order, target_status)
            if order.status == OrderStatus.SHIPPED:
                transaction.on_commit(lambda: send_order_shipped_email(order))
            elif order.status == OrderStatus.CANCELLED:
                transaction.on_commit(lambda: send_order_cancelled_email(order))

        order.refresh_from_db()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=_TAG,
        summary='Změnit stav platby',
        description=(
            '`paymentStatus` nezávisle na `status` objednávky - např. ruční '
            'potvrzení příchozí platby převodem, aniž by se měnil stav '
            'objednávky. Frontend může po zaplacení nabídnout i posun '
            '`status` na PAID, ale server to **sám automaticky neudělá** - '
            'jsou to dvě oddělené akce.\n\n'
            'Povolené přechody: `PENDING→PAID`, `PENDING→FAILED`, '
            '`FAILED→PENDING`, `FAILED→PAID`, `PAID→REFUNDED` - jiná '
            'kombinace 409. `PAID` navíc vyžaduje stanovenou cenu (422 `ORDER_NOT_PRICED`). '
            'U zrušené nebo vrácené objednávky (status CANCELLED/REFUNDED) '
            'nejde platební stav změnit vůbec (409).'
        ),
        request=AdminPaymentStatusSerializer,
        responses={
            200: AdminOrderDetailSerializer,
            409: OpenApiResponse(description='Nepovolený přechod, nebo objednávka je CANCELLED/REFUNDED.'),
            422: OpenApiResponse(description='ORDER_NOT_PRICED - total je stále null.'),
        },
    )
    @action(detail=True, methods=['patch'], url_path='payment-status')
    def payment_status(self, request, pk=None):
        order = self.get_object()
        serializer = AdminPaymentStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        value = serializer.validated_data['payment_status']
        if value not in PaymentStatus.values:
            raise serializers.ValidationError({'payment_status': _('Unknown payment status.')})
        services.transition_payment_status(order, value)
        order.refresh_from_db()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=_TAG,
        summary='Změnit stav zásilky',
        description=(
            '`shipmentStatus` a nepovinně `trackingNumber` najednou - typicky '
            'při vytištění štítku nebo předání dopravci, bez nutnosti měnit '
            'hlavní `status` objednávky.\n\n'
            '`shipmentStatus` jde jen **dopředu** (`CREATED → LABEL_PRINTED → '
            'HANDED_OVER → IN_TRANSIT → DELIVERED`); `RETURNED` jen od '
            '`HANDED_OVER` a dál. Mění se jen u objednávky, která je už ve '
            'výrobě nebo dál (`PROCESSING`/`SHIPPED`/`DELIVERED`) - jiná '
            'kombinace 409. `trackingNumber` lze opravit kdykoli, nezávisle '
            'na tomhle omezení.'
        ),
        request=AdminShipmentStatusSerializer,
        responses={
            200: AdminOrderDetailSerializer,
            409: OpenApiResponse(description='INVALID_STATUS_TRANSITION - přechod není povolen nebo objednávka ještě není ve výrobě.'),
        },
    )
    @action(detail=True, methods=['patch'], url_path='shipment-status')
    def shipment_status(self, request, pk=None):
        order = self.get_object()
        serializer = AdminShipmentStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        value = serializer.validated_data['shipment_status']
        if value not in ShipmentStatus.values:
            raise serializers.ValidationError({'shipment_status': _('Unknown shipment status.')})

        # trackingNumber may be corrected any time, independent of the
        # shipmentStatus gate below - saved first and separately so a
        # rejected status transition never rolls back a valid correction.
        if 'tracking_number' in serializer.validated_data:
            order.tracking_number = serializer.validated_data['tracking_number']
            order.save(update_fields=['tracking_number', 'updated_at'])

        services.transition_shipment_status(order, value)
        order.refresh_from_db()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=_TAG,
        summary='Odeslat vlastní zprávu zákazníkovi bez změny objednávky',
        request=AdminOrderMessageSerializer,
        responses={
            204: OpenApiResponse(description='E-mail přijat k odeslání.'),
            503: OpenApiResponse(description='Odeslání se nepodařilo potvrdit.'),
        },
    )
    @action(detail=True, methods=['post'], url_path='message')
    def message(self, request, pk=None):
        from .emails import send_order_message

        order = self.get_object()
        serializer = AdminOrderMessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data['expected_email'] != order.customer.email:
            raise serializers.ValidationError({'expected_email': 'Adresa zákazníka se změnila. Obnovte objednávku.'})
        try:
            send_order_message(order, data['subject'], data['message'])
        except Exception as exc:
            raise ContactUnavailableError() from exc
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        tags=_TAG,
        summary='Znovu odeslat e-mail k objednávce',
        description=(
            'Ruční přeposlání jednoho z automatických e-mailů, pro případ že '
            'zákazník tvrdí, že mu nic nedošlo (spam, překlep v adrese po '
            'opravě...). `type` je jeden z `ORDER_RECEIVED`, `ORDER_CONFIRMED`, '
            '`ORDER_SHIPPED`, `ORDER_CANCELLED` - obsah e-mailu se vygeneruje '
            'z aktuálních dat objednávky, ne z historie.'
        ),
        request=AdminResendEmailSerializer,
        responses={204: OpenApiResponse(description='E-mail znovu odeslán.')},
    )
    @action(detail=True, methods=['post'], url_path='resend-email')
    def resend_email(self, request, pk=None):
        order = self.get_object()
        serializer = AdminResendEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        from .emails import resend_order_email
        resend_order_email(order, serializer.validated_data['type'])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        tags=_TAG,
        summary='Data pro výrobní list (volitelné)',
        description=(
            'Podklad pro tisknutelný výrobní list jedné objednávky - aktuálně '
            'vrací stejná data jako `GET /admin/orders/{id}`; samotné '
            'generování PDF/tisknutelného formátu je na frontendu.'
        ),
        responses={200: AdminOrderDetailSerializer},
    )
    @action(detail=True, methods=['get'], url_path='print-sheet')
    def print_sheet(self, request, pk=None):
        order = self.get_object()
        return Response(AdminOrderDetailSerializer(order, context=self.get_serializer_context()).data)


@extend_schema_view(
    retrieve=extend_schema(
        tags=_TAG,
        summary='Zobrazit cenu vlastního potisku',
        description=(
            'Jednotná cena (haléře) připočítaná k `productType.price` u '
            'každé položky s vlastním potiskem (`isCustom: true`) - nahrazuje '
            'dřívější ruční ocenění adminem, počítá se automaticky hned při '
            'vytvoření objednávky, bez ohledu na počet umístění/obrázků v '
            'designu. `price: 0` (výchozí) = vlastní potisk stojí jen jako '
            'typ oblečení.'
        ),
        responses={200: AdminCustomPrintPriceSerializer},
    ),
    update=extend_schema(
        tags=_TAG,
        summary='Nastavit cenu vlastního potisku',
        description='Vyžaduje přihlášení do administrace.',
        request=AdminCustomPrintPriceSerializer,
        responses={200: AdminCustomPrintPriceSerializer},
    ),
)
@method_decorator(never_cache, name='dispatch')
class AdminCustomPrintPriceView(viewsets.ViewSet):
    """GET/PUT /admin/custom-print-price - singleton cena vlastního potisku."""
    permission_classes = [IsAdmin]

    def retrieve(self, request):
        serializer = AdminCustomPrintPriceSerializer(CustomPrintPrice.get_solo())
        return Response(serializer.data)

    def update(self, request):
        instance = CustomPrintPrice.get_solo()
        serializer = AdminCustomPrintPriceSerializer(instance, data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class AdminQuantityDiscountViewSet(viewsets.ModelViewSet):
    queryset = QuantityDiscount.objects.all()
    serializer_class = AdminQuantityDiscountSerializer
    permission_classes = [IsAdmin]
    pagination_class = AdminPagination
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']
