"""Django-aware orchestration for POHODA mServer invoicing - the HTTP/XML
plumbing lives in `orders.pohoda_client`, this module owns the DB state
machine (see `orders.models.PohodaInvoice`) and decides what to do with
each outcome.

Everything here runs synchronously, inline in the admin request that
triggered it - there is no cron/background worker for this integration.
`export_invoice` is the entry point for "export to POHODA" (admin_views.py);
it is safe to call repeatedly for the same order, since it always resumes
whatever step is still outstanding (issue -> fetch PDF) instead of starting
over or creating a second invoice. `send_invoice_email_to_customer` is the
entry point for the separate, always-manual "send to customer" action.
"""
import logging

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from core.exceptions import BusinessError, InvoiceEmailError, PohodaApiError, PohodaInvoiceRejectedError

from . import pohoda_client
from .models import Order, PohodaInvoice

logger = logging.getLogger(__name__)


def _billing_snapshot(order):
    return {
        'full_name': order.billing_full_name,
        'company_name': order.billing_company_name,
        'ico': order.billing_ico,
        'dic': order.billing_dic,
        'street': order.billing_street,
        'city': order.billing_city,
        'zip': order.billing_zip,
        'country': order.billing_country,
    }


def _items_snapshot(order):
    return [
        {'label': item.item_label, 'unit_price': item.unit_price, 'quantity': item.quantity}
        for item in order.items.all()
    ]


def create_invoice_request(order):
    """Returns the order's active (non-SUPERSEDED) PohodaInvoice, creating a
    fresh PENDING one from the order's current price/billing/items if none
    exists yet. Never talks to mServer itself.
    """
    locked_order = Order.objects.select_for_update().get(pk=order.pk)
    existing = PohodaInvoice.objects.filter(order=locked_order).exclude(status=PohodaInvoice.Status.SUPERSEDED).first()
    if existing is not None:
        return existing

    return PohodaInvoice.objects.create(
        order=locked_order,
        order_number=locked_order.order_number,
        currency=locked_order.currency,
        subtotal_amount=locked_order.subtotal or 0,
        shipping_cost_amount=locked_order.shipping_cost or 0,
        total_amount=locked_order.total or 0,
        billing_snapshot=_billing_snapshot(locked_order),
        items_snapshot=_items_snapshot(locked_order),
    )


def supersede_active_invoice(order):
    """Called whenever `_unconfirm_if_confirmed` actually clears
    `confirmed_at` - the order must be reconfirmed (and, if it still needs
    invoicing, get a brand new PohodaInvoice row/request_id) before
    invoicing can proceed again.
    """
    active = PohodaInvoice.objects.filter(order=order).exclude(status=PohodaInvoice.Status.SUPERSEDED).first()
    if active is None:
        return
    if active.status == PohodaInvoice.Status.ISSUED:
        logger.warning(
            'Superseding an already-ISSUED PohodaInvoice %s for order %s - a stale invoice '
            '(number %s) may exist in POHODA and needs accountant follow-up.',
            active.id, order.order_number, active.pohoda_invoice_number,
        )
    active.status = PohodaInvoice.Status.SUPERSEDED
    active.save(update_fields=['status', 'updated_at'])


def _apply_issued(invoice, result):
    invoice.status = PohodaInvoice.Status.ISSUED
    invoice.pohoda_invoice_number = result.invoice_number
    invoice.pohoda_internal_id = result.internal_id
    invoice.last_error = ''
    invoice.save(update_fields=['status', 'pohoda_invoice_number', 'pohoda_internal_id', 'last_error', 'updated_at'])


def _attempt_issuance(invoice):
    """One synchronous attempt to issue `invoice` via mServer - mutates and
    saves it in place. Caller holds the row lock for the duration of the
    call (see `export_invoice`).
    """
    invoice.attempts += 1
    invoice.last_attempted_at = timezone.now()

    try:
        if invoice.status == PohodaInvoice.Status.REQUESTED:
            # Ambiguous outcome from a previous attempt (timeout) - check
            # whether POHODA already created the invoice before resending.
            found = pohoda_client.find_issued_invoice(invoice.order_number)
            if found is not None:
                _apply_issued(invoice, found)
                return

        result = pohoda_client.submit_invoice(invoice)
    except pohoda_client.PohodaConnectionError as exc:
        invoice.status = PohodaInvoice.Status.REQUESTED
        invoice.last_error = str(exc)
        invoice.save(update_fields=['status', 'attempts', 'last_attempted_at', 'last_error', 'updated_at'])
        return
    except pohoda_client.PohodaProtocolError as exc:
        invoice.status = PohodaInvoice.Status.REQUESTED
        invoice.last_error = str(exc)
        invoice.save(update_fields=['status', 'attempts', 'last_attempted_at', 'last_error', 'updated_at'])
        logger.error('Unexpected POHODA response shape for invoice request %s: %s', invoice.id, exc)
        return

    if result.outcome == 'issued':
        invoice.save(update_fields=['attempts', 'last_attempted_at'])
        _apply_issued(invoice, result)
    elif result.outcome == 'duplicate':
        # Already imported by an earlier attempt we lost track of (e.g.
        # a timeout) - find the real invoice number via a list query.
        found = pohoda_client.find_issued_invoice(invoice.order_number)
        invoice.save(update_fields=['attempts', 'last_attempted_at'])
        if found is not None:
            _apply_issued(invoice, found)
        else:
            invoice.status = PohodaInvoice.Status.REQUESTED
            invoice.last_error = 'POHODA reported a duplicate but the invoice could not be located by order number.'
            invoice.save(update_fields=['status', 'last_error', 'updated_at'])
    else:  # rejected
        invoice.status = PohodaInvoice.Status.FAILED
        invoice.last_error = result.error_message
        invoice.save(update_fields=['status', 'attempts', 'last_attempted_at', 'last_error', 'updated_at'])


def _attempt_pdf_fetch(invoice):
    """One synchronous attempt to download the PDF for an already-ISSUED
    `invoice` and store it on `pdf_file`. Never touches `invoice.status` -
    issuance and PDF download are independent outcomes.
    """
    invoice.pdf_fetch_attempts += 1
    try:
        pdf_bytes = pohoda_client.fetch_invoice_pdf(invoice.pohoda_internal_id)
    except (pohoda_client.PohodaConnectionError, pohoda_client.PohodaProtocolError) as exc:
        invoice.pdf_fetch_last_error = str(exc)
        invoice.save(update_fields=['pdf_fetch_attempts', 'pdf_fetch_last_error', 'updated_at'])
        return

    invoice.pdf_fetch_last_error = ''
    invoice.pdf_file.save(f'{invoice.order_number}.pdf', ContentFile(pdf_bytes), save=False)
    invoice.save(update_fields=['pdf_fetch_attempts', 'pdf_fetch_last_error', 'pdf_file', 'updated_at'])


def export_invoice(order):
    """Admin-triggered (`POST /admin/orders/{id}/pohoda-invoice/export`),
    fully synchronous: get-or-create the invoice request, (re)try issuing it
    if it isn't ISSUED yet, then fetch its PDF if that hasn't succeeded yet.
    Resumes from wherever a previous call left off, under the same
    request_id, so repeated clicks (including after a POHODA outage) never
    create a second invoice. Raises on failure; the admin re-triggers this
    same action once the underlying problem is fixed.
    """
    if not settings.POHODA_ENABLED:
        raise BusinessError(_('POHODA integration is not enabled.'), code='POHODA_DISABLED')
    if order.total is None:
        raise BusinessError(_('The order does not have a total price set.'), code='ORDER_NOT_PRICED')

    with transaction.atomic():
        invoice = create_invoice_request(order)
        invoice = PohodaInvoice.objects.select_for_update().get(pk=invoice.pk)
        if invoice.status in (PohodaInvoice.Status.PENDING, PohodaInvoice.Status.REQUESTED, PohodaInvoice.Status.FAILED):
            _attempt_issuance(invoice)
    invoice.refresh_from_db()

    if invoice.status == PohodaInvoice.Status.FAILED:
        raise PohodaInvoiceRejectedError(invoice.last_error or None)
    if invoice.status == PohodaInvoice.Status.REQUESTED:
        raise PohodaApiError(invoice.last_error or None)

    if not invoice.pdf_file:
        with transaction.atomic():
            invoice = PohodaInvoice.objects.select_for_update().get(pk=invoice.pk)
            if not invoice.pdf_file:
                _attempt_pdf_fetch(invoice)
        invoice.refresh_from_db()
        if not invoice.pdf_file:
            raise PohodaApiError(invoice.pdf_fetch_last_error or None)

    return invoice


def send_invoice_email_to_customer(order):
    """Admin-triggered (`POST /admin/orders/{id}/pohoda-invoice/send-email`).
    Always re-sends when called - there is no automatic e-mail anywhere in
    this flow, so a repeat click (wrong address fixed, customer says they
    never got it, ...) must never look like an error by itself.
    """
    from .emails import send_invoice_email

    invoice = PohodaInvoice.objects.filter(order=order).exclude(status=PohodaInvoice.Status.SUPERSEDED).first()
    if invoice is None or invoice.status != PohodaInvoice.Status.ISSUED or not invoice.pdf_file:
        raise BusinessError(
            _('The invoice has not been issued yet, or its PDF has not been downloaded yet.'),
            code='POHODA_INVOICE_NOT_READY',
        )

    invoice.pdf_delivery_attempts += 1
    with invoice.pdf_file.open('rb') as fh:
        pdf_bytes = fh.read()

    try:
        send_invoice_email(order, pdf_bytes, invoice.pohoda_invoice_number, raise_on_failure=True)
    except Exception as exc:
        invoice.pdf_delivery_last_error = str(exc)
        invoice.save(update_fields=['pdf_delivery_attempts', 'pdf_delivery_last_error', 'updated_at'])
        raise InvoiceEmailError(str(exc)) from exc

    invoice.pdf_delivery_last_error = ''
    invoice.pdf_delivered_at = timezone.now()
    invoice.save(update_fields=['pdf_delivery_attempts', 'pdf_delivery_last_error', 'pdf_delivered_at', 'updated_at'])
    return invoice
