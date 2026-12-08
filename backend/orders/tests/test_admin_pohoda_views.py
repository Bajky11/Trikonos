import pytest
from rest_framework.test import APIClient

from accounts.models import User
from customers.models import Customer
from orders.models import Order, OrderStatus, PohodaInvoice

pytestmark = pytest.mark.django_db


@pytest.fixture
def admin_client():
    user = User.objects.create_user(email='admin@trikonos.cz', password='x', name='Admin')
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _order(email='jana@example.cz', order_number='TRK-2026-9001'):
    customer = Customer.objects.create(email=email, first_name='Jana', last_name='Nováková')
    return Order.objects.create(
        order_number=order_number, customer=customer, status=OrderStatus.NEW,
        subtotal=10000, shipping_cost=0, total=10000,
        billing_full_name='Jana', billing_street='Horní 12', billing_city='Vrchlabí', billing_zip='54301',
        shipping_full_name='Jana', shipping_street='Horní 12', shipping_city='Vrchlabí', shipping_zip='54301',
    )


def _invoice(order, **overrides):
    fields = dict(
        order=order, order_number=order.order_number, currency='CZK',
        subtotal_amount=10000, shipping_cost_amount=0, total_amount=10000,
        billing_snapshot={}, items_snapshot=[],
    )
    fields.update(overrides)
    return PohodaInvoice.objects.create(**fields)


def test_pohoda_invoices_list_is_empty_without_invoices(admin_client):
    response = admin_client.get('/api/v1/admin/pohoda-invoices')

    assert response.status_code == 200
    assert response.data['count'] == 0


def test_pohoda_invoices_list_includes_order_and_customer(admin_client):
    order = _order()
    _invoice(order, status=PohodaInvoice.Status.ISSUED, pohoda_invoice_number='2026001')

    response = admin_client.get('/api/v1/admin/pohoda-invoices')

    assert response.status_code == 200
    assert response.data['count'] == 1
    row = response.data['results'][0]
    assert row['order_id'] == str(order.id)
    assert row['order_number'] == order.order_number
    assert row['customer_email'] == 'jana@example.cz'
    assert row['status'] == 'ISSUED'
    assert row['pohoda_invoice_number'] == '2026001'
    assert row['has_pdf'] is False


def test_pohoda_invoices_list_excludes_superseded(admin_client):
    order = _order()
    _invoice(order, status=PohodaInvoice.Status.SUPERSEDED)

    response = admin_client.get('/api/v1/admin/pohoda-invoices')

    assert response.data['count'] == 0


def test_pohoda_invoices_list_filters_by_status(admin_client):
    order = _order()
    _invoice(order, status=PohodaInvoice.Status.FAILED, last_error='boom')
    other_order = _order(email='petr@example.cz', order_number='TRK-2026-9002')
    _invoice(other_order, status=PohodaInvoice.Status.ISSUED, pohoda_invoice_number='2026002')

    response = admin_client.get('/api/v1/admin/pohoda-invoices', {'status': 'ISSUED'})

    assert response.data['count'] == 1
    assert response.data['results'][0]['pohoda_invoice_number'] == '2026002'


def test_pohoda_invoices_list_search_matches_order_number(admin_client):
    order = _order(order_number='TRK-2026-SEARCHME')
    _invoice(order, status=PohodaInvoice.Status.PENDING)
    other_order = _order(email='jiny@example.cz', order_number='TRK-2026-OTHER')
    _invoice(other_order, status=PohodaInvoice.Status.PENDING)

    response = admin_client.get('/api/v1/admin/pohoda-invoices', {'q': 'SEARCHME'})

    assert response.data['count'] == 1
    assert response.data['results'][0]['order_number'] == 'TRK-2026-SEARCHME'
