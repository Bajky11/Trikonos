from unittest.mock import patch

import pytest
from django.core.files.base import ContentFile

from core.exceptions import BusinessError, InvoiceEmailError, PohodaApiError, PohodaInvoiceRejectedError
from customers.models import Customer
from orders import pohoda, pohoda_client
from orders.models import Order, OrderStatus, PaymentMethod, PohodaInvoice
from orders.pohoda_client import InvoiceResult, PohodaConnectionError
from orders.services import build_order_item

pytestmark = pytest.mark.django_db


def _order(motif, product_type, cut, color, carrier, **extra):
    customer = Customer.objects.create(email='jana@example.cz', first_name='Jana', last_name='Nováková')
    fields = {
        'order_number': 'TRK-2026-0001', 'customer': customer, 'status': OrderStatus.NEW,
        'subtotal': 59900, 'shipping_cost': 5000, 'total': 64900,
        'carrier': carrier, 'payment_method': PaymentMethod.BANK_TRANSFER,
        'billing_full_name': 'Jana Nováková', 'billing_street': 'Horní 12', 'billing_city': 'Vrchlabí', 'billing_zip': '54301',
        'shipping_full_name': 'Jana Nováková', 'shipping_street': 'Horní 12', 'shipping_city': 'Vrchlabí', 'shipping_zip': '54301',
    }
    fields.update(extra)
    order = Order.objects.create(**fields)
    build_order_item(order, {
        'is_custom': False, 'motif': motif, 'custom_text': '', 'product_type': product_type,
        'cut': cut, 'color': color, 'size': 'M', 'quantity': 1, 'placements': [],
    })
    return order


@pytest.fixture
def order(motif, product_type, cut, color, carrier):
    return _order(motif, product_type, cut, color, carrier)


@pytest.fixture(autouse=True)
def _pohoda_enabled(settings):
    settings.POHODA_ENABLED = True


def test_create_invoice_request_is_idempotent(order):
    first = pohoda.create_invoice_request(order)
    second = pohoda.create_invoice_request(order)

    assert first.pk == second.pk
    assert PohodaInvoice.objects.filter(order=order).count() == 1
    assert first.total_amount == order.total


def test_supersede_then_create_gives_a_new_request_id(order):
    first = pohoda.create_invoice_request(order)

    pohoda.supersede_active_invoice(order)
    first.refresh_from_db()
    assert first.status == PohodaInvoice.Status.SUPERSEDED

    second = pohoda.create_invoice_request(order)

    assert second.pk != first.pk
    assert second.request_id != first.request_id
    assert PohodaInvoice.objects.filter(order=order).exclude(status=PohodaInvoice.Status.SUPERSEDED).count() == 1


def test_supersede_without_active_invoice_is_a_no_op(order):
    pohoda.supersede_active_invoice(order)  # nothing to supersede - must not raise


# ---------------------------------------------------------------------------
# export_invoice - the synchronous admin-triggered entry point
# ---------------------------------------------------------------------------

def test_export_invoice_requires_pohoda_enabled(order, settings):
    settings.POHODA_ENABLED = False

    with pytest.raises(BusinessError) as exc_info:
        pohoda.export_invoice(order)

    assert exc_info.value.code == 'POHODA_DISABLED'
    assert PohodaInvoice.objects.filter(order=order).count() == 0


def test_export_invoice_requires_order_priced(motif, product_type, cut, color, carrier):
    unpriced = _order(motif, product_type, cut, color, carrier, total=None)

    with pytest.raises(BusinessError) as exc_info:
        pohoda.export_invoice(unpriced)

    assert exc_info.value.code == 'ORDER_NOT_PRICED'


def test_export_invoice_issues_and_fetches_pdf_in_one_call(order):
    issued = InvoiceResult('issued', '2026001', '42', '', '')

    with patch('orders.pohoda_client.submit_invoice', return_value=issued), \
         patch('orders.pohoda_client.fetch_invoice_pdf', return_value=b'%PDF-fake') as fetch:
        invoice = pohoda.export_invoice(order)

    fetch.assert_called_once_with('42')
    assert invoice.status == PohodaInvoice.Status.ISSUED
    assert invoice.pohoda_invoice_number == '2026001'
    assert invoice.pdf_file
    assert invoice.pdf_file.read() == b'%PDF-fake'


def test_export_invoice_connection_error_sets_requested_and_raises(order):
    with patch('orders.pohoda_client.submit_invoice', side_effect=PohodaConnectionError('timeout')):
        with pytest.raises(PohodaApiError):
            pohoda.export_invoice(order)

    invoice = PohodaInvoice.objects.get(order=order)
    assert invoice.status == PohodaInvoice.Status.REQUESTED
    assert invoice.attempts == 1


def test_export_invoice_resolves_requested_via_list_query_without_resending(order):
    invoice = pohoda.create_invoice_request(order)
    invoice.status = PohodaInvoice.Status.REQUESTED
    invoice.save(update_fields=['status'])
    found = InvoiceResult('issued', '2026001', '42', '', '')

    with patch('orders.pohoda_client.find_issued_invoice', return_value=found) as find, \
         patch('orders.pohoda_client.submit_invoice') as submit, \
         patch('orders.pohoda_client.fetch_invoice_pdf', return_value=b'%PDF-fake'):
        result = pohoda.export_invoice(order)

    find.assert_called_once_with(invoice.order_number)
    submit.assert_not_called()
    assert result.status == PohodaInvoice.Status.ISSUED
    assert result.pohoda_invoice_number == '2026001'


def test_export_invoice_rejected_marks_failed_and_raises(order):
    rejected = InvoiceResult('rejected', '', '', '603', 'bad data')

    with patch('orders.pohoda_client.submit_invoice', return_value=rejected):
        with pytest.raises(PohodaInvoiceRejectedError):
            pohoda.export_invoice(order)

    invoice = PohodaInvoice.objects.get(order=order)
    assert invoice.status == PohodaInvoice.Status.FAILED
    assert invoice.last_error == 'bad data'


def test_export_invoice_retries_a_failed_invoice_under_the_same_request_id(order):
    first = pohoda.create_invoice_request(order)
    first.status = PohodaInvoice.Status.FAILED
    first.last_error = 'boom'
    first.save()

    issued = InvoiceResult('issued', '2026001', '42', '', '')
    with patch('orders.pohoda_client.submit_invoice', return_value=issued), \
         patch('orders.pohoda_client.fetch_invoice_pdf', return_value=b'%PDF-fake'):
        result = pohoda.export_invoice(order)

    assert result.pk == first.pk
    assert result.request_id == first.request_id
    assert result.status == PohodaInvoice.Status.ISSUED
    assert PohodaInvoice.objects.filter(order=order).count() == 1


def test_export_invoice_is_a_no_op_when_already_issued_with_pdf(order, tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path
    invoice = pohoda.create_invoice_request(order)
    invoice.status = PohodaInvoice.Status.ISSUED
    invoice.pohoda_internal_id = '42'
    invoice.pohoda_invoice_number = '2026001'
    invoice.pdf_file.save('2026001.pdf', ContentFile(b'%PDF-fake'), save=True)

    with patch('orders.pohoda_client.submit_invoice') as submit, \
         patch('orders.pohoda_client.fetch_invoice_pdf') as fetch:
        result = pohoda.export_invoice(order)

    submit.assert_not_called()
    fetch.assert_not_called()
    assert result.pk == invoice.pk


def test_export_invoice_retries_only_the_pdf_fetch_when_issued_but_missing_pdf(order):
    invoice = pohoda.create_invoice_request(order)
    invoice.status = PohodaInvoice.Status.ISSUED
    invoice.pohoda_internal_id = '42'
    invoice.pohoda_invoice_number = '2026001'
    invoice.save()

    with patch('orders.pohoda_client.submit_invoice') as submit, \
         patch('orders.pohoda_client.fetch_invoice_pdf', return_value=b'%PDF-fake') as fetch:
        result = pohoda.export_invoice(order)

    submit.assert_not_called()
    fetch.assert_called_once_with('42')
    assert result.pdf_file


def test_export_invoice_raises_when_pdf_fetch_fails(order):
    invoice = pohoda.create_invoice_request(order)
    invoice.status = PohodaInvoice.Status.ISSUED
    invoice.pohoda_internal_id = '42'
    invoice.save()

    with patch('orders.pohoda_client.fetch_invoice_pdf', side_effect=pohoda_client.PohodaConnectionError('down')):
        with pytest.raises(PohodaApiError):
            pohoda.export_invoice(order)

    invoice.refresh_from_db()
    assert invoice.status == PohodaInvoice.Status.ISSUED  # never touched
    assert not invoice.pdf_file
    assert invoice.pdf_fetch_attempts == 1
    assert invoice.pdf_fetch_last_error


# ---------------------------------------------------------------------------
# send_invoice_email_to_customer - the separate, always-manual action
# ---------------------------------------------------------------------------

def test_send_invoice_email_requires_an_issued_invoice_with_a_pdf(order):
    with pytest.raises(BusinessError) as exc_info:
        pohoda.send_invoice_email_to_customer(order)

    assert exc_info.value.code == 'POHODA_INVOICE_NOT_READY'


def test_send_invoice_email_success(order, tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path
    invoice = pohoda.create_invoice_request(order)
    invoice.status = PohodaInvoice.Status.ISSUED
    invoice.pohoda_invoice_number = '2026001'
    invoice.pdf_file.save('2026001.pdf', ContentFile(b'%PDF-fake'), save=True)

    with patch('orders.emails.send_invoice_email') as send:
        pohoda.send_invoice_email_to_customer(order)

    send.assert_called_once_with(order, b'%PDF-fake', '2026001', raise_on_failure=True)
    invoice.refresh_from_db()
    assert invoice.pdf_delivered_at is not None
    assert invoice.pdf_delivery_attempts == 1
    assert invoice.pdf_delivery_last_error == ''


def test_send_invoice_email_can_be_repeated(order, tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path
    invoice = pohoda.create_invoice_request(order)
    invoice.status = PohodaInvoice.Status.ISSUED
    invoice.pohoda_invoice_number = '2026001'
    invoice.pdf_file.save('2026001.pdf', ContentFile(b'%PDF-fake'), save=True)

    with patch('orders.emails.send_invoice_email') as send:
        pohoda.send_invoice_email_to_customer(order)
        pohoda.send_invoice_email_to_customer(order)

    assert send.call_count == 2
    invoice.refresh_from_db()
    assert invoice.pdf_delivery_attempts == 2


def test_send_invoice_email_failure_raises_and_records_error(order, tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path
    invoice = pohoda.create_invoice_request(order)
    invoice.status = PohodaInvoice.Status.ISSUED
    invoice.pohoda_invoice_number = '2026001'
    invoice.pdf_file.save('2026001.pdf', ContentFile(b'%PDF-fake'), save=True)

    with patch('orders.emails.send_invoice_email', side_effect=RuntimeError('smtp down')):
        with pytest.raises(InvoiceEmailError):
            pohoda.send_invoice_email_to_customer(order)

    invoice.refresh_from_db()
    assert invoice.pdf_delivered_at is None
    assert invoice.pdf_delivery_last_error == 'smtp down'
