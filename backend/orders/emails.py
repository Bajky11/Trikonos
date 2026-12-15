"""Every order-lifecycle notification from chapter 6 of the API guide,
rendered through templates/emails/ via core.emails.send_templated_email.
"""
from decimal import Decimal

from django.conf import settings

from core.emails import send_templated_email
from core.exceptions import BusinessError

from .models import PaymentMethod


def _order_access_url(order):
    from core.tokens import sign_order_access_token
    from urllib.parse import quote
    return f"{settings.FRONTEND_URL.rstrip('/')}/objednavka#pristup={quote(sign_order_access_token(order.id), safe='')}"


def send_order_message(order, subject, message):
    contact = settings.SHOP_CONFIG['CONTACT_EMAIL']
    send_templated_email(
        'order_message',
        {'order_number': order.order_number, 'message': message},
        subject=subject,
        recipient_list=[order.customer.email],
        reply_to=[contact] if contact else None,
        raise_on_failure=True,
    )


def send_order_received_email(order):
    send_templated_email(
        'order_received',
        {
            'order_number': order.order_number,
            'url': _order_access_url(order),
        },
        subject=f'Objednávka {order.order_number} přijata',
        recipient_list=[order.customer.email],
    )


def send_shop_notification_email(order):
    notify_email = settings.SHOP_CONFIG['NOTIFY_EMAIL']
    if not notify_email:
        return
    send_templated_email(
        'shop_notification',
        {
            'order_number': order.order_number,
            'customer_email': order.customer.email,
            'has_custom': order.items.filter(is_custom=True).exists(),
            'admin_url': f"{settings.FRONTEND_URL.rstrip('/')}/admin/objednavky/{order.id}",
        },
        subject=f'Nová objednávka {order.order_number}',
        recipient_list=[notify_email],
    )


def _format_price(halere):
    if halere is None:
        return None
    return f'{Decimal(halere) / 100:.2f}'.replace('.', ',')


def send_order_confirmed_email(order, message=None):
    variable_symbol = ''.join(ch for ch in order.order_number if ch.isdigit())
    send_templated_email(
        'order_confirmed',
        {
            'order_number': order.order_number,
            'total': _format_price(order.total),
            'shipping_cost': _format_price(order.shipping_cost),
            'currency': 'Kč' if order.currency == 'CZK' else order.currency,
            'bank_account': settings.SHOP_CONFIG['BANK_ACCOUNT'] if order.payment_method == PaymentMethod.BANK_TRANSFER else '',
            'variable_symbol': variable_symbol,
            'message': message,
            'url': _order_access_url(order),
        },
        subject=f'Objednávka {order.order_number} - potvrzení a platební údaje',
        recipient_list=[order.customer.email],
    )


def send_order_shipped_email(order):
    send_templated_email(
        'order_shipped',
        {
            'order_number': order.order_number,
            'carrier_name': order.carrier.name if order.carrier_id else '',
            'tracking_number': order.tracking_number,
            'url': _order_access_url(order),
        },
        subject=f'Objednávka {order.order_number} byla odeslána',
        recipient_list=[order.customer.email],
    )


def send_order_cancelled_email(order):
    send_templated_email(
        'order_cancelled',
        {'order_number': order.order_number},
        subject=f'Objednávka {order.order_number} byla zrušena',
        recipient_list=[order.customer.email],
    )


def send_invoice_email(order, pdf_bytes, invoice_number, *, raise_on_failure=False):
    send_templated_email(
        'invoice_email',
        {'order_number': order.order_number, 'invoice_number': invoice_number, 'url': _order_access_url(order)},
        subject=f'Faktura k objednávce {order.order_number}',
        recipient_list=[order.customer.email],
        attachments=[(f'faktura-{invoice_number}.pdf', pdf_bytes, 'application/pdf')],
        raise_on_failure=raise_on_failure,
    )


_RESEND_SENDERS = {
    'ORDER_RECEIVED': send_order_received_email,
    'ORDER_CONFIRMED': send_order_confirmed_email,
    'ORDER_SHIPPED': send_order_shipped_email,
    'ORDER_CANCELLED': send_order_cancelled_email,
}


def resend_order_email(order, email_type):
    sender = _RESEND_SENDERS.get(email_type)
    if sender is None:
        raise BusinessError('Neznámý typ e-mailu.', code='UNKNOWN_EMAIL_TYPE')
    sender(order)
