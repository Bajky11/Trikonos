import pytest
from rest_framework.test import APIClient

from accounts.models import User
from core.tokens import sign_file_token
from orders.models import CustomPrintPrice, Order, QuantityDiscount
from orders.services import update_item_pricing
from .test_order_create_view import _order_body

pytestmark = pytest.mark.django_db


def test_mixed_cart_and_order_use_highest_active_tier(motif, product_type, cut, color, print_area):
    CustomPrintPrice.objects.create(price=29901)
    QuantityDiscount.objects.create(min_quantity=2, discount_percent=5)
    QuantityDiscount.objects.create(min_quantity=3, discount_percent=15)
    QuantityDiscount.objects.create(min_quantity=4, discount_percent=50, is_active=False)
    body = _order_body(motif, product_type, cut, color, delivery={'deliveryType': 'PERSONAL_PICKUP'}, unit_price=1)
    catalog = body['items'][0]
    catalog['quantity'] = 2
    custom = dict(catalog, isCustom=True, placements=[{
        'printAreaId': str(print_area.id), 'fileToken': sign_file_token({'url': '/media/print.png'}),
        'width': 100, 'height': 100,
    }])
    custom.pop('motifId')
    body['items'].append(custom)
    client = APIClient()
    preview = client.post('/api/v1/cart/validate', {'items': body['items'], 'deliveryType': 'PERSONAL_PICKUP'}, format='json').json()
    prices = [motif.price + product_type.price, 29901 + product_type.price]
    expected = sum((price * 85 + 50) // 100 * 2 for price in prices)
    assert preview['total'] == expected
    assert preview['discountPercent'] == 15
    assert preview['discountAmount'] == sum(prices) * 2 - expected
    assert [item['baseUnitPrice'] for item in preview['items']] == prices
    body['expectedTotal'] = expected
    assert client.post('/api/v1/orders', body, format='json').status_code == 201
    order = Order.objects.get()
    assert order.total == expected
    for item in order.items.all():
        update_item_pricing(order, item, quantity=1)
    assert order.total == sum((price * 95 + 50) // 100 for price in prices)
    item = order.items.get(is_custom=True)
    update_item_pricing(order, item, unit_price=1000)
    update_item_pricing(order, item, quantity=3)
    assert order.total == 3000 + (prices[0] * 85 + 50) // 100


def test_admin_tiers():
    url = '/api/v1/admin/quantity-discounts'
    client = APIClient()
    assert client.get(url).status_code in (401, 403)
    client.force_authenticate(user=User.objects.create_user(email='prices@example.cz', name='Admin', password='x'))
    data = {'minQuantity': 5, 'discountPercent': 10}
    for invalid in [{'minQuantity': 0}, {'discountPercent': 101}, {'discountPercent': 0}]:
        assert client.post(url, {**data, **invalid}, format='json').status_code == 400
    created = client.post(url, data, format='json')
    assert created.status_code == 201
    assert client.post(url, data, format='json').status_code == 400
    detail = url + '/' + created.json()['id']
    assert client.patch(detail, {'isActive': False}, format='json').json()['isActive'] is False
    assert client.delete(detail).status_code == 204
