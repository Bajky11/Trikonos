"""Order business logic. Views/serializers only shape request/response data -
every price, label, status transition and validation rule lives here, per
the API guide's "server never trusts the frontend" rule.
"""
import logging
from dataclasses import dataclass
from typing import Callable, Optional
from zoneinfo import ZoneInfo

import openpyxl
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone
from django.utils.translation import gettext as _
from django.utils.translation import gettext_lazy

from catalog.availability import offered_garments
from core.exceptions import (
    BusinessError,
    InvalidStatusTransitionError,
    OrderLockedError,
    PacketaApiError,
    ShipmentAlreadyCreatedError,
    ShippingPriceNotConfigured,
)

from .models import (
    CustomDesignPlacement,
    CustomPrintPrice,
    DeliveryType,
    Order,
    OrderItem,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    QuantityDiscount,
    ShipmentStatus,
)

logger = logging.getLogger(__name__)

MAX_ITEM_QUANTITY = 500
EDITABLE_STATUSES = {OrderStatus.NEW}


# ---------------------------------------------------------------------------
# Keep the reference short for Packeta labels. The digits also form the
# payment reference, so retain the full year and the entire sequence value.
# ---------------------------------------------------------------------------

def generate_order_number():
    # The sequence itself is provisioned by migrations/0002_order_number_seq.py,
    # not here - a sequence has no Django ORM representation, so that
    # migration is the one place that creates/drops it.
    with connection.cursor() as cursor:
        cursor.execute("SELECT nextval('order_number_seq')")
        value = cursor.fetchone()[0]
    # DEBUG only runs in local/dev environments (settings.DEBUG is False in
    # production - see docker-compose.yaml vs docker-compose.dev.yaml), so
    # prefixing here keeps test orders visibly distinct everywhere the
    # number is used, including the Packeta "number" sent in build_packet_attributes.
    prefix = 'TEST' if settings.DEBUG else 'TRK'
    return f'{prefix}{timezone.now().year}{value:04d}'


# ---------------------------------------------------------------------------
# Customer dedup
# ---------------------------------------------------------------------------

def get_or_create_customer(data):
    """Find by case-insensitive e-mail (stored lowercase) or create. On an
    existing match, refresh contact details from this order but never flip
    marketing_consent back to False automatically - only an explicit True
    does that; opting back out is an admin-only action.
    """
    from customers.models import Customer

    email = data['email'].strip().lower()
    customer = Customer.objects.filter(email__iexact=email).first()

    if customer is None:
        return Customer.objects.create(
            email=email,
            phone=data.get('phone', ''),
            first_name=data.get('first_name', ''),
            last_name=data.get('last_name', ''),
            company_name=data.get('company_name') or '',
            marketing_consent=bool(data.get('marketing_consent', False)),
        )

    customer.email = email
    customer.phone = data.get('phone', customer.phone)
    customer.first_name = data.get('first_name', customer.first_name)
    customer.last_name = data.get('last_name', customer.last_name)
    customer.company_name = data.get('company_name') or customer.company_name
    if data.get('marketing_consent'):
        customer.marketing_consent = True
    customer.save()
    return customer


# ---------------------------------------------------------------------------
# Item validation, labels, pricing
# ---------------------------------------------------------------------------

def _require_active(instance, label):
    if not instance.is_active:
        raise BusinessError(_('%(label)s is not active.') % {'label': label}, code='INACTIVE_REFERENCE')


def build_item_label(is_custom, motif, product_type, cut, color, size):
    first = _('Custom print') if is_custom else motif.name
    return f'{first} / {product_type.name} / {cut.name} / {color.name} / {size}'


def validate_placement_bounds(print_area, x, y, width, height):
    if width <= 0 or height <= 0:
        raise BusinessError(_('Placement dimensions must be positive.'), code='INVALID_PLACEMENT_SIZE')
    if x < 0 or y < 0:
        raise BusinessError(_('Placement must not start outside the print area.'), code='INVALID_PLACEMENT_POSITION')
    if x + width > print_area.width_mm or y + height > print_area.height_mm:
        raise BusinessError(_('Placement exceeds the print area dimensions.'), code='PLACEMENT_OUT_OF_BOUNDS')


def _validate_and_price_item(item_data):
    """item_data keys (already resolved to model instances by the caller):
    is_custom, motif, custom_text, product_type, cut, color, size, quantity,
    placements (list of dicts: print_area, url, x, y, width, height,
    rotation_deg). Raises BusinessError (422) on any rule violation, returns
    (item_label, unit_price) on success. Read-only - never writes to the
    database (the garment availability check below is a read).
    """
    is_custom = item_data['is_custom']
    motif = item_data.get('motif')
    product_type = item_data['product_type']
    cut = item_data['cut']
    color = item_data['color']
    size = item_data['size']
    quantity = item_data['quantity']
    placements = item_data.get('placements') or []

    if not (1 <= quantity <= MAX_ITEM_QUANTITY):
        raise BusinessError(
            _('Quantity must be between 1 and %(max)s.') % {'max': MAX_ITEM_QUANTITY},
            code='QUANTITY_OUT_OF_RANGE',
        )

    if is_custom:
        if motif is not None:
            raise BusinessError(_('A custom item cannot have a catalog motif assigned.'), code='CUSTOM_WITH_MOTIF')
        if not placements:
            raise BusinessError(
                _('A custom item must have at least one design placement.'), code='CUSTOM_WITHOUT_PLACEMENT',
            )
    else:
        if motif is None:
            raise BusinessError(_('A catalog item must have a motif assigned.'), code='CATALOG_WITHOUT_MOTIF')
        _require_active(motif, _('Motif'))
        if placements:
            raise BusinessError(_('A catalog item cannot have design placements.'), code='CATALOG_WITH_PLACEMENT')

    _require_active(product_type, _('Product type'))
    _require_active(cut, _('Cut'))
    _require_active(color, _('Color'))

    if not offered_garments(motif).filter(
        product_type=product_type, cut=cut, color=color, size=size,
    ).exists():
        raise BusinessError(
            _('This garment combination is not available.'), code='VARIANT_NOT_AVAILABLE',
        )

    for placement in placements:
        print_area = placement['print_area']
        if print_area.product_type_id != product_type.id:
            raise BusinessError(
                _('The print area belongs to a different product type than the item.'),
                code='PRINT_AREA_PRODUCT_TYPE_MISMATCH',
            )
        validate_placement_bounds(
            print_area, placement.get('x', 0), placement.get('y', 0), placement['width'], placement['height'],
        )

    # Admin manual order creation may pass an explicit unit_price (e.g. to
    # override the automatic one); public checkout never sets this key, so
    # it falls back to motif price + the product type's own surcharge, or
    # for a custom item, the CustomPrintPrice fee charged once per design
    # placement (two images on the shirt = pay for the print twice) plus
    # the product type's surcharge once.
    unit_price = item_data.get('unit_price')
    if unit_price is None:
        unit_price = (
            motif.price + product_type.price if not is_custom
            else CustomPrintPrice.get_solo().price * len(placements) + product_type.price
        )
    item_label = build_item_label(is_custom, motif, product_type, cut, color, size)
    return item_label, unit_price


def quantity_discount(total_quantity):
    return QuantityDiscount.objects.filter(
        is_active=True, min_quantity__lte=total_quantity,
    ).order_by('-min_quantity').values_list('discount_percent', flat=True).first() or 0


def discounted_price(price, percent):
    return (price * (100 - percent) + 50) // 100


def build_order_item(order, item_data, *, discount_percent=0):
    """Validates, prices and persists one order item + its placements."""
    item_label, unit_price = _validate_and_price_item(item_data)
    placements = item_data.get('placements') or []

    item = OrderItem.objects.create(
        order=order,
        is_custom=item_data['is_custom'],
        motif=item_data.get('motif'),
        custom_text=item_data.get('custom_text', ''),
        product_type=item_data['product_type'],
        cut=item_data['cut'],
        color=item_data['color'],
        size=item_data['size'],
        item_label=item_label,
        base_unit_price=unit_price if item_data.get('unit_price') is None else None,
        unit_price=discounted_price(unit_price, discount_percent) if item_data.get('unit_price') is None else unit_price,
        quantity=item_data['quantity'],
    )

    for placement in placements:
        CustomDesignPlacement.objects.create(
            order_item=item,
            print_area=placement['print_area'],
            url=placement['url'],
            x=placement.get('x', 0),
            y=placement.get('y', 0),
            width=placement['width'],
            height=placement['height'],
            rotation_deg=placement.get('rotation_deg', 0),
        )

    return item


def validate_cart_item(item_data, *, discount_percent=0):
    """Non-raising variant for POST /cart/validate - the cart UI needs a
    per-line verdict instead of the request aborting on the first bad item.
    """
    try:
        item_label, unit_price = _validate_and_price_item(item_data)
    except BusinessError as exc:
        return {'valid': False, 'errors': [str(exc.detail)], 'item_label': None, 'unit_price': None, 'line_total': None}

    quantity = item_data['quantity']
    price = discounted_price(unit_price, discount_percent)
    result = {'valid': True, 'errors': [], 'item_label': item_label, 'unit_price': price, 'line_total': price * quantity}
    if discount_percent:
        result['base_unit_price'] = unit_price
    return result


# ---------------------------------------------------------------------------
# Totals - recomputed after every price/quantity/shipping change.
# ---------------------------------------------------------------------------

def recalculate_totals(order):
    items = list(order.items.all())
    if items and all(item.unit_price is not None for item in items):
        subtotal = sum(item.unit_price * item.quantity for item in items)
    else:
        subtotal = None

    order.subtotal = subtotal
    order.total = subtotal + order.shipping_cost if subtotal is not None and order.shipping_cost is not None else None
    order.save(update_fields=['subtotal', 'total', 'updated_at'])
    return order


def _apply_automatic_shipping_cost(order, *, total_quantity):
    """Fills Order.shipping_cost from the admin-managed price for this
    order's (carrier, delivery_type) pair (shipping.services.
    calculate_shipping_cost) - at order creation time, and again whenever
    item quantity changes (see update_item_pricing). Unlike item pricing,
    this only depends on total item quantity, not unit prices. No-op once
    admin has set shipping_cost by hand
    (shipping_cost_manual) - see set_shipping_cost/reset_shipping_cost.
    An admin-supplied shippingCost on manual order creation is applied by
    the caller (OrderCreateSerializer.create) right after order creation
    and overrides whatever this sets.

    Raises ShippingPriceNotConfigured (503) if a carrier/delivery_type was
    actually chosen but admin never set a price for that pair - a real
    order must never silently persist without a shipping cost, see API
    guide chapter 3. If no carrier is set yet (delivery not chosen, e.g. an
    admin-drafted phone order), that's not a config error - shipping_cost
    is simply left NULL until delivery is decided.
    """
    if order.shipping_cost_manual:
        return

    from shipping.services import calculate_shipping_cost

    cost = calculate_shipping_cost(
        carrier=order.carrier, delivery_type=order.delivery_type,
        payment_method=order.payment_method, total_quantity=total_quantity,
    )
    if cost is None:
        if order.carrier_id is not None:
            logger.error(
                'Shipping price not configured for carrier_id=%s delivery_type=%s (order %s)',
                order.carrier_id, order.delivery_type, order.order_number,
            )
            raise ShippingPriceNotConfigured()
        return

    order.shipping_cost = cost
    order.save(update_fields=['shipping_cost', 'updated_at'])
    recalculate_totals(order)


# ---------------------------------------------------------------------------
# Order creation - customer + order + items + placements, one transaction.
# ---------------------------------------------------------------------------

@transaction.atomic
def create_order(
    *, customer_data, billing_data, shipping_data, delivery_data, payment_method, note, items_data,
    order_id=None, is_admin=False, card_live=False,
):
    """`order_id`, if given, becomes the order's primary key instead of a
    random UUID - lets a caller make creation idempotent (see
    OrderCreateSerializer: a retried request with the same order_id must
    not create a second order). Raises IntegrityError if that id is
    already taken (handled by the caller, which re-fetches instead of
    treating it as a real error).

    `is_admin=True` (an admin-drafted phone order) never auto-confirms,
    even if it happens to already be fully priced - an admin building an
    order by hand still reviews and confirms it explicitly.
    """
    customer = get_or_create_customer(customer_data)

    order_kwargs = {'id': order_id} if order_id is not None else {}
    order = Order.objects.create(
        order_number=generate_order_number(),
        customer=customer,
        status=OrderStatus.NEW,
        currency='CZK',
        payment_method=payment_method,
        card_live=card_live,
        note=note or '',
        **order_kwargs,
        **billing_data,
        **shipping_data,
        **delivery_data,
    )

    total_quantity = sum(item['quantity'] for item in items_data)
    discount_percent = quantity_discount(total_quantity)
    for item_data in items_data:
        build_order_item(order, item_data, discount_percent=discount_percent)

    recalculate_totals(order)
    _apply_automatic_shipping_cost(order, total_quantity=total_quantity)

    from .emails import send_order_confirmed_email, send_order_received_email, send_shop_notification_email
    if not is_admin and order.total is not None:
        # Price is already known at creation time for a normal checkout -
        # confirm immediately so the customer gets the priced email without
        # an admin having to press "Potvrdit objednávku" first.
        confirm_order(order)
        transaction.on_commit(lambda: send_order_confirmed_email(order))
    else:
        transaction.on_commit(lambda: send_order_received_email(order))
    transaction.on_commit(lambda: send_shop_notification_email(order))

    return order


# ---------------------------------------------------------------------------
# Lock rule - prices/shipping/addresses only change in status NEW.
# ---------------------------------------------------------------------------

def ensure_order_editable(order):
    if order.status not in EDITABLE_STATUSES:
        raise OrderLockedError()


UNSET = object()


def _unconfirm_if_confirmed(order):
    """A price/quantity/shipping change on an already-confirmed NEW order
    invalidates that confirmation - the customer saw a price that no longer
    holds, so admin must call /confirm again before NEW -> PROCESSING.

    Independently of that, always supersede any active POHODA invoice
    request for this order - POHODA export is its own admin action, not
    tied to confirmation, so an invoice can exist (or even already be
    ISSUED) whether or not the order was ever confirmed. A changed price
    needs a fresh invoice request, never a resend of the old one under its
    old amounts.
    """
    if order.confirmed_at is not None:
        order.confirmed_at = None
        order.save(update_fields=['confirmed_at', 'updated_at'])
    from . import pohoda
    pohoda.supersede_active_invoice(order)


@transaction.atomic
def update_item_pricing(order, item, *, unit_price=UNSET, quantity=UNSET):
    """unit_price/quantity default to the UNSET sentinel (not None) so a
    caller can explicitly set unit_price=None to revert an item back to
    "awaiting quote" without that being indistinguishable from "not passed".
    """
    ensure_order_editable(order)
    quantity_changed = quantity is not UNSET and quantity != item.quantity
    if unit_price is not UNSET and unit_price != item.unit_price:
        item.base_unit_price = None
        item.unit_price = unit_price
    if quantity is not UNSET:
        if not (1 <= quantity <= MAX_ITEM_QUANTITY):
            raise BusinessError(
                _('Quantity must be between 1 and %(max)s.') % {'max': MAX_ITEM_QUANTITY},
                code='QUANTITY_OUT_OF_RANGE',
            )
        item.quantity = quantity
    if quantity_changed:
        item.production_status = 'WAITING'
        item.production_revision += 1
    item.save()
    if quantity_changed:
        lines = list(OrderItem.objects.filter(order=order))
        total_quantity = sum(line.quantity for line in lines)
        percent = quantity_discount(total_quantity)
        changed = []
        for line in lines:
            if line.base_unit_price is None:
                continue
            price = discounted_price(line.base_unit_price, percent)
            if price != line.unit_price:
                line.unit_price = price
                changed.append(line)
                if line.pk == item.pk:
                    item.unit_price = price
        if changed:
            OrderItem.objects.bulk_update(changed, ['unit_price'])
        _apply_automatic_shipping_cost(order, total_quantity=total_quantity)
    recalculate_totals(order)
    _unconfirm_if_confirmed(order)
    return item


@transaction.atomic
def set_shipping_cost(order, shipping_cost):
    ensure_order_editable(order)
    order.shipping_cost = shipping_cost
    order.shipping_cost_manual = True
    order.save(update_fields=['shipping_cost', 'shipping_cost_manual', 'updated_at'])
    recalculate_totals(order)
    _unconfirm_if_confirmed(order)
    return order


@transaction.atomic
def reset_shipping_cost(order):
    """DELETE /admin/orders/{id}/shipping-cost. Reverts a manual override
    back to the automatic price for this order's (carrier, delivery_type)
    and current item quantity - same price a brand new equivalent order
    would get right now, not whatever it was at creation time.
    """
    ensure_order_editable(order)
    order.shipping_cost_manual = False
    order.shipping_cost = None
    order.save(update_fields=['shipping_cost', 'shipping_cost_manual', 'updated_at'])
    total_quantity = sum(item.quantity for item in order.items.all())
    _apply_automatic_shipping_cost(order, total_quantity=total_quantity)
    recalculate_totals(order)
    _unconfirm_if_confirmed(order)
    return order


def refresh_order_shipping(order):
    """Reprice after changing delivery/carrier/payment, preserving manual overrides."""
    ensure_order_editable(order)
    if not order.shipping_cost_manual:
        order.shipping_cost = None
        order.save(update_fields=['shipping_cost', 'updated_at'])
        _apply_automatic_shipping_cost(order, total_quantity=sum(item.quantity for item in order.items.all()))
        recalculate_totals(order)
    _unconfirm_if_confirmed(order)


def confirm_order(order):
    """POST /orders/{id}/confirm. Idempotent - calling it again just re-sends
    the e-mail (that part is wired in the view/task #11), confirmed_at only
    gets set once but is re-saved to keep `updated_at` honest.
    """
    ensure_order_editable(order)
    if order.total is None:
        raise BusinessError(_('The order does not have a total price set.'), code='ORDER_NOT_PRICED')
    order.confirmed_at = order.confirmed_at or timezone.now()
    order.save(update_fields=['confirmed_at', 'updated_at'])
    return order


# ---------------------------------------------------------------------------
# Status transition map (chapter 3 of the API guide) - one table, not
# scattered ifs. Each entry can carry a condition and an admin-only flag.
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class StatusTransition:
    source: str
    target: str
    condition: Optional[Callable] = None
    condition_message: str = ''


def _total_is_set(order):
    return order.total is not None


def _confirmed_and_priced(order):
    return order.total is not None and order.confirmed_at is not None


def _carrier_and_delivery_set(order):
    if order.delivery_type == DeliveryType.PERSONAL_PICKUP:
        return True
    return order.carrier_id is not None and bool(order.delivery_type)


# condition_message values are built once at module import time, so they use
# gettext_lazy (resolved on access/str(), not at import time) rather than the
# eager gettext used everywhere else in this module.
TRANSITIONS = [
    StatusTransition(OrderStatus.NEW, OrderStatus.CANCELLED),
    StatusTransition(
        OrderStatus.NEW, OrderStatus.PAID,
        condition=_total_is_set, condition_message=gettext_lazy('The total price must be set.'),
    ),
    StatusTransition(
        OrderStatus.NEW, OrderStatus.PROCESSING,
        condition=_confirmed_and_priced,
        condition_message=gettext_lazy('The order must have a total price and must be confirmed by an admin.'),
    ),
    StatusTransition(OrderStatus.PAID, OrderStatus.PROCESSING),
    StatusTransition(
        OrderStatus.PROCESSING, OrderStatus.SHIPPED,
        condition=_carrier_and_delivery_set, condition_message=gettext_lazy('A carrier and delivery type must be set.'),
    ),
    StatusTransition(OrderStatus.PROCESSING, OrderStatus.CANCELLED),
    StatusTransition(OrderStatus.SHIPPED, OrderStatus.DELIVERED),
    StatusTransition(OrderStatus.PAID, OrderStatus.REFUNDED),
    StatusTransition(OrderStatus.PROCESSING, OrderStatus.REFUNDED),
    StatusTransition(OrderStatus.SHIPPED, OrderStatus.REFUNDED),
    StatusTransition(OrderStatus.DELIVERED, OrderStatus.REFUNDED),
]

_TRANSITIONS_BY_PAIR = {(t.source, t.target): t for t in TRANSITIONS}

_SHIPMENT_STATUS_ORDER = [
    ShipmentStatus.CREATED,
    ShipmentStatus.LABEL_PRINTED,
    ShipmentStatus.HANDED_OVER,
    ShipmentStatus.IN_TRANSIT,
    ShipmentStatus.DELIVERED,
    ShipmentStatus.RETURNED,
    ShipmentStatus.CANCELLED,
]


def _shipment_status_rank(value):
    try:
        return _SHIPMENT_STATUS_ORDER.index(value)
    except ValueError:
        return -1


def get_allowed_transitions(order):
    """Target statuses reachable from the order's current status - drives
    the `allowedTransitions` field in the admin order detail.
    """
    targets = []
    for transition in TRANSITIONS:
        if transition.source != order.status:
            continue
        if transition.condition and not transition.condition(order):
            continue
        targets.append(transition.target)
    return targets


def transition_order_status(order, target_status):
    transition = _TRANSITIONS_BY_PAIR.get((order.status, target_status))
    if transition is None:
        raise InvalidStatusTransitionError(
            _('Transition from status %(source)s to %(target)s is not allowed.')
            % {'source': order.status, 'target': target_status}
        )
    if transition.condition and not transition.condition(order):
        raise InvalidStatusTransitionError(transition.condition_message or _('The transition condition was not met.'))

    resulting_status = target_status
    # Cash on delivery never sits in PAID - it goes straight to PROCESSING.
    if target_status == OrderStatus.PAID and order.payment_method == PaymentMethod.CASH_ON_DELIVERY:
        resulting_status = OrderStatus.PROCESSING

    order.status = resulting_status

    # Checked against resulting_status, not target_status - a COD order
    # redirected PAID->PROCESSING above must NOT be marked paid here (the
    # money hasn't been collected yet). It only becomes PAID at DELIVERED
    # below, when the carrier has actually handed over the cash.
    if resulting_status == OrderStatus.PAID:
        order.payment_status = PaymentStatus.PAID
    if target_status == OrderStatus.SHIPPED:
        if _shipment_status_rank(order.shipment_status) < _shipment_status_rank(ShipmentStatus.HANDED_OVER):
            order.shipment_status = ShipmentStatus.HANDED_OVER
    if target_status == OrderStatus.DELIVERED:
        if order.shipment_status != ShipmentStatus.CANCELLED:
            order.shipment_status = ShipmentStatus.DELIVERED
        if order.payment_method == PaymentMethod.CASH_ON_DELIVERY:
            order.payment_status = PaymentStatus.PAID
    if target_status == OrderStatus.REFUNDED:
        order.payment_status = PaymentStatus.REFUNDED

    order.save()
    return order


# ---------------------------------------------------------------------------
# Payment status - independent of order status (e.g. admin manually
# confirming an incoming bank transfer), but still constrained to
# meaningful transitions so it can't drift out of sync.
# ---------------------------------------------------------------------------

_PAYMENT_STATUS_TRANSITIONS = {
    (PaymentStatus.PENDING, PaymentStatus.PAID),
    (PaymentStatus.PENDING, PaymentStatus.FAILED),
    (PaymentStatus.FAILED, PaymentStatus.PENDING),
    (PaymentStatus.FAILED, PaymentStatus.PAID),
    (PaymentStatus.PAID, PaymentStatus.REFUNDED),
}


def transition_payment_status(order, target_status):
    if order.status in (OrderStatus.CANCELLED, OrderStatus.REFUNDED):
        raise InvalidStatusTransitionError(
            _('Payment status cannot change on a cancelled or refunded order.'),
        )
    if (order.payment_status, target_status) not in _PAYMENT_STATUS_TRANSITIONS:
        raise InvalidStatusTransitionError(
            _('Transition from payment status %(source)s to %(target)s is not allowed.')
            % {'source': order.payment_status, 'target': target_status}
        )
    if target_status == PaymentStatus.PAID and order.total is None:
        raise BusinessError(_('The order does not have a total price set.'), code='ORDER_NOT_PRICED')

    order.payment_status = target_status
    order.save(update_fields=['payment_status', 'updated_at'])
    return order


# ---------------------------------------------------------------------------
# Shipment status - forward-only (chapter 6 of the API guide), and only
# once the order is actually being produced/shipped - a brand new or
# not-yet-confirmed order has nothing to ship yet.
# ---------------------------------------------------------------------------

_SHIPMENT_STATUS_EDITABLE_ORDER_STATUSES = {OrderStatus.PROCESSING, OrderStatus.SHIPPED, OrderStatus.DELIVERED}


def transition_shipment_status(order, target_status):
    if order.status not in _SHIPMENT_STATUS_EDITABLE_ORDER_STATUSES:
        raise InvalidStatusTransitionError(
            _('Shipment status can only change once the order is in production or later.'),
        )

    if ShipmentStatus.CANCELLED in (order.shipment_status, target_status):
        raise InvalidStatusTransitionError(_('Shipment cancellation is confirmed by the carrier.'))
    current_rank = _shipment_status_rank(order.shipment_status)
    if target_status == ShipmentStatus.RETURNED:
        if current_rank < _shipment_status_rank(ShipmentStatus.HANDED_OVER):
            raise InvalidStatusTransitionError(
                _('A shipment can only be marked returned once it has been handed to the carrier.'),
            )
    elif _shipment_status_rank(target_status) <= current_rank:
        raise InvalidStatusTransitionError(_('Shipment status can only move forward.'))

    order.shipment_status = target_status
    order.save(update_fields=['shipment_status', 'updated_at'])
    return order


# ---------------------------------------------------------------------------
# Packeta shipment creation + label.
# ---------------------------------------------------------------------------

def create_shipment(order, *, weight, value=None):
    """POST /admin/orders/{id}/shipment. Creates the packet at Packeta and
    stores the resulting carrier_shipment_id/tracking_number - only after a
    successful API call, so a failed call never leaves the order half
    updated. Not idempotent: calling it twice for the same order would
    create a duplicate shipment at Packeta, so a shipment already on the
    order is a hard error, not a silent no-op.
    """
    if order.carrier_shipment_id:
        raise ShipmentAlreadyCreatedError(
            _('A shipment was already created for this order (tracking %(tracking)s).')
            % {'tracking': order.tracking_number},
        )

    from shipping.packeta_client import create_packet
    from shipping.services import build_packet_attributes

    attributes = build_packet_attributes(order, weight=weight, value=value)
    result = create_packet(packet_attributes=attributes)

    order.carrier_shipment_id = result.packet_id
    order.tracking_number = result.barcode_text
    order.save(update_fields=['carrier_shipment_id', 'tracking_number', 'updated_at'])
    return order


def get_shipment_label_pdf(order):
    """GET /admin/orders/{id}/shipment/label. Fetches the label PDF from
    Packeta and bumps shipment_status CREATED -> LABEL_PRINTED - a one-way
    step, same as the rest of the shipment status machine.
    """
    if not order.carrier_shipment_id:
        raise BusinessError(_('No shipment has been created for this order yet.'), code='SHIPMENT_NOT_CREATED')

    from shipping.models import PacketaConfig
    from shipping.packeta_client import get_label_pdf, get_packet_status

    pdf_bytes = get_label_pdf(
        packet_id=order.carrier_shipment_id, label_format=PacketaConfig.get_solo().label_format,
    )

    # Packeta's packetLabelPdf can return a "successful" base64 blob that
    # isn't actually a PDF (e.g. the packet was cancelled after creation,
    # such as for an invalid pickup point) - without this check that garbage
    # would go straight to the frontend labelled application/pdf, and
    # shipment_status would silently advance below as if printing had worked.
    if not pdf_bytes.startswith(b'%PDF'):
        status = get_packet_status(packet_id=order.carrier_shipment_id)
        raise PacketaApiError(
            _('Packeta did not return a valid label (packet status: %(status)s).')
            % {'status': status.status_text},
        )

    # DEBUG-only (local/dev, see generate_order_number above) - persists the
    # label to disk so it can be opened/inspected while developing/testing
    # the Packeta integration, without re-hitting their API each time.
    if settings.DEBUG:
        from django.core.files.base import ContentFile
        from django.core.files.storage import default_storage

        default_storage.save(f'labels/{order.order_number}.pdf', ContentFile(pdf_bytes))

    if order.shipment_status == ShipmentStatus.CREATED:
        order.shipment_status = ShipmentStatus.LABEL_PRINTED
        order.save(update_fields=['shipment_status', 'updated_at'])

    return pdf_bytes


# Packeta's packetStatus codes (see Packeta API docs, packet-tracking/status-codes)
# mapped onto our own, coarser ShipmentStatus. Codes with no clear local
# equivalent (16 delivery attempt, 17 rejected by recipient,
# 999 unknown) are intentionally left unmapped - sync_shipment_status then
# leaves shipment_status untouched for those, admin handles them through the
# order status machine instead.
_PACKETA_STATUS_CODE_MAP = {
    1: ShipmentStatus.CREATED,            # received data
    2: ShipmentStatus.IN_TRANSIT,         # arrived at branch
    3: ShipmentStatus.IN_TRANSIT,         # prepared for departure
    4: ShipmentStatus.IN_TRANSIT,         # departed
    5: ShipmentStatus.IN_TRANSIT,         # ready for pickup
    6: ShipmentStatus.IN_TRANSIT,         # handed to external carrier
    7: ShipmentStatus.DELIVERED,          # delivered
    9: ShipmentStatus.RETURNED,           # posted back
    10: ShipmentStatus.RETURNED,          # returned
    11: ShipmentStatus.CANCELLED,         # cancelled by carrier
    12: ShipmentStatus.IN_TRANSIT,        # collected
    14: ShipmentStatus.IN_TRANSIT,        # customs
    15: ShipmentStatus.IN_TRANSIT,        # reverse packet arrived
}


def sync_shipment_status(order):
    """GET /admin/orders/{id}/shipment/status. Pulls the packet's current
    state from Packeta and maps it onto shipment_status - only ever moves
    forward (_shipment_status_rank), since Packeta's tracking is more
    granular than ours and a response should never regress what we already
    recorded (e.g. a manual override via PATCH .../shipment-status).
    """
    if not order.carrier_shipment_id:
        raise BusinessError(_('No shipment has been created for this order yet.'), code='SHIPMENT_NOT_CREATED')

    from shipping.packeta_client import get_packet_status

    packeta_status = get_packet_status(packet_id=order.carrier_shipment_id)
    order.carrier_status_text = packeta_status.status_text or packeta_status.code_text or str(packeta_status.status_code)
    order.carrier_checked_at = timezone.now()
    fields = ['carrier_status_text', 'carrier_checked_at']
    mapped = _PACKETA_STATUS_CODE_MAP.get(packeta_status.status_code)
    if mapped is not None and _shipment_status_rank(mapped) > _shipment_status_rank(order.shipment_status):
        order.shipment_status = mapped
        fields.extend(['shipment_status', 'updated_at'])
    order.save(update_fields=fields)

    return order


# ---------------------------------------------------------------------------
# Order list export (Excel) - GET /admin/orders/export. Money columns are
# converted from haléře to Kč here, unlike everywhere else in the API -
# this file is opened by a person in Excel, not consumed by code.
# ---------------------------------------------------------------------------

def _money_to_czk(value):
    return value / 100 if value is not None else None


_EXPORT_COLUMNS = [
    ('Číslo objednávky', 22, lambda o: o.order_number),
    ('Vytvořeno', 18, lambda o: timezone.localtime(o.created_at, ZoneInfo('Europe/Prague')).replace(tzinfo=None)),
    ('Zákazník', 25, lambda o: f'{o.customer.first_name} {o.customer.last_name}'.strip()),
    ('E-mail', 28, lambda o: o.customer.email),
    ('Telefon', 16, lambda o: o.customer.phone),
    ('Firma', 25, lambda o: o.customer.company_name),
    ('Stav objednávky', 20, lambda o: o.get_status_display()),
    ('Stav platby', 16, lambda o: o.get_payment_status_display()),
    ('Způsob platby', 16, lambda o: o.get_payment_method_display() if o.payment_method else ''),
    ('Stav zásilky', 16, lambda o: o.get_shipment_status_display()),
    ('Dopravce', 18, lambda o: o.carrier.name if o.carrier_id else ''),
    ('Sledovací číslo', 20, lambda o: o.tracking_number),
    ('Počet položek', 14, lambda o: o.item_count),
    ('Vlastní potisk', 12, lambda o: 'Ano' if o.has_custom else 'Ne'),
    ('Mezisoučet (Kč)', 14, lambda o: _money_to_czk(o.subtotal)),
    ('Doprava (Kč)', 12, lambda o: _money_to_czk(o.shipping_cost)),
    ('Celkem (Kč)', 14, lambda o: _money_to_czk(o.total)),
    ('Poznámka', 30, lambda o: o.note),
]


def build_orders_export_workbook(orders):
    """GET /admin/orders/export. Builds an .xlsx workbook from the given
    orders - the caller passes AdminOrderViewSet.get_queryset() so the
    export always matches whatever filters/ordering produced the on-screen
    list, with no separate filtering logic to keep in sync. Expects the
    queryset's select_related/annotate (customer, carrier, item_count,
    has_custom) already applied by the caller - this function only reads
    attributes, it never queries.
    """
    workbook = openpyxl.Workbook()
    sheet = workbook.active
    sheet.title = 'Objednávky'

    sheet.append([label for label, _width, _getter in _EXPORT_COLUMNS])
    for cell in sheet[1]:
        cell.font = Font(bold=True)

    for order in orders:
        sheet.append([getter(order) for _label, _width, getter in _EXPORT_COLUMNS])
        for cell in sheet[sheet.max_row]:
            if cell.data_type in ('f', 'e'):
                cell.data_type = 's'

    for index, (_label, width, _getter) in enumerate(_EXPORT_COLUMNS, start=1):
        sheet.column_dimensions[get_column_letter(index)].width = width

    return workbook
