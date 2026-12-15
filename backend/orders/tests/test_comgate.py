from unittest.mock import patch
from urllib.parse import urlencode

import pytest
import requests
from rest_framework.test import APIClient

from core.tokens import sign_file_token
from orders.models import ComgatePayment, Order
from .test_order_create_view import _order_body


pytestmark = pytest.mark.django_db
TX = 'AB12-CD34-EF56'
REDIRECT = f'https://pay1.comgate.cz/{TX}'
PUSH = '/api/v1/payments/comgate/push'


@pytest.fixture
def card_body(settings, motif, product_type, cut, color):
    settings.COMGATE_TEST_ENABLED = True
    settings.COMGATE_MERCHANT = '123456'
    settings.COMGATE_SECRET = 'test-only'
    body = _order_body(motif, product_type, cut, color, delivery={'deliveryType': 'PERSONAL_PICKUP'}, unit_price=1)
    body.update(paymentMethod='CARD_ONLINE', expectedTotal=motif.price + product_type.price)
    return body


def create_order(client, card_body):
    response = client.post('/api/v1/orders', card_body, format='json')
    assert response.status_code == 201, response.data
    return f"/api/v1/orders/access/{response.data['access_token']}/card-payment", Order.objects.get()


def test_disabled_card_not_advertised_or_accepted(card_body, settings):
    settings.COMGATE_SECRET = ''
    client = APIClient()
    assert 'CARD_ONLINE' not in {entry['value'] for entry in client.get('/api/v1/config').data['payment_methods']}
    assert client.post('/api/v1/orders', card_body, format='json').status_code == 400
    assert not Order.objects.exists()


def test_card_only_for_catalog_and_confirmed_price(card_body, print_area):
    client = APIClient()
    card_body['expectedTotal'] += 1
    assert client.post('/api/v1/orders', card_body, format='json').status_code == 422
    card_body['items'][0].update(isCustom=True, placements=[{
        'printAreaId': str(print_area.pk), 'fileToken': sign_file_token({'url': '/media/design.png'}),
        'x': 0, 'y': 0, 'width': 10, 'height': 10,
    }])
    card_body['items'][0].pop('motifId')
    assert client.post('/api/v1/orders', card_body, format='json').status_code == 400
    assert not Order.objects.exists()


def test_create_is_idempotent_and_push_only_updates_the_test_payment(card_body):
    client = APIClient()
    assert 'CARD_ONLINE' in {entry['value'] for entry in client.get('/api/v1/config').data['payment_methods']}
    url, order = create_order(client, card_body)
    assert client.get(url).data == {'state': 'NOT_STARTED'}
    assert client.post('/api/v1/orders/access/invalid/card-payment').status_code == 404
    notification = {'transId': TX, 'merchant': '123456', 'test': 'true', 'status': 'PAID', 'secret': 'test-only'}

    def push(**overrides):
        return client.post(PUSH, urlencode({**notification, **overrides}), content_type='application/x-www-form-urlencoded')

    with patch('orders.comgate.requests.post') as post:
        post.return_value.status_code = 201
        post.return_value.content = f'code=0&transId={TX}&redirect={REDIRECT}'.encode()
        assert client.post(url).data == {'state': 'PENDING', 'redirect_url': REDIRECT}
        assert client.post(url).data['redirect_url'] == REDIRECT
        post.assert_called_once()
        assert post.call_args.kwargs['data']['test'] == 'true'
        assert post.call_args.kwargs['data']['price'] == order.total == card_body['expectedTotal']
        assert push(secret='wrong').status_code == 403
        post.assert_called_once()

        post.return_value.status_code = 200
        post.return_value.content = (
            f'code=0&merchant=123456&test=true&curr=CZK&refId={order.order_number}&transId={TX}&status=PAID'
        ).encode()
        assert push().status_code == 503  # Missing price: push alone proves nothing.
        assert ComgatePayment.objects.get().state == 'PENDING'
        post.return_value.content += f'&price={order.total}'.encode()
        assert push().status_code == 204
        assert push().status_code == 204
        assert post.call_count == 3
        assert client.get(url).data == {'state': 'PAID'}
    order.refresh_from_db()
    assert order.payment_status == 'PENDING'
    assert order.status == 'NEW'


def test_create_timeout_does_not_create_another_payment(card_body):
    client = APIClient()
    url, _ = create_order(client, card_body)
    with patch('orders.comgate.requests.post', side_effect=requests.Timeout) as post:
        assert client.post(url).status_code == 503
        assert client.post(url).data == {'state': 'UNKNOWN'}
        post.assert_called_once()


@pytest.mark.parametrize('url', ['http://pay1.comgate.cz/x', 'https://comgate.cz.evil.example/x', 'https://comgate.cz@evil.example/x'])
def test_untrusted_redirect(url):
    from orders.comgate import valid_redirect

    assert not valid_redirect(url)


CONFIG = '/api/v1/admin/comgate/config'


@pytest.mark.parametrize('result', ['PAID', 'CANCELLED'])
def test_local_demo(card_body, settings, result, print_area, product_type):
    from orders.models import CustomPrintPrice

    if result == 'CANCELLED':
        CustomPrintPrice.objects.create(price=29900)
        card_body['expectedTotal'] = 29900 + product_type.price
        item = card_body['items'][0]
        item.pop('motifId')
        item.update(isCustom=True, placements=[{
            'printAreaId': str(print_area.pk), 'fileToken': sign_file_token({'url': '/media/design.png'}),
            'width': 100, 'height': 100,
        }])
    settings.DEBUG = True
    settings.COMGATE_TEST_ENABLED = False
    settings.COMGATE_SECRET = settings.COMGATE_MERCHANT = ''
    client = APIClient()
    assert client.get('/api/v1/config').json()['cardDemo']
    url, order = create_order(client, card_body)
    with patch('orders.comgate.requests.post') as post:
        assert client.get(url).data == {'state': 'NOT_STARTED', 'demo': True}
        assert client.post(url).data == {'state': 'PENDING', 'demo': True}
        assert client.post(url + '/demo', {'result': result}, format='json').data['state'] == result
        assert client.post(url + '/demo', {'result': 'CANCELLED'}, format='json').data['state'] == result
        assert client.get(url).data['state'] == result
        assert client.post(PUSH).status_code == 404
        settings.DEBUG = False
        assert client.get(url).status_code == 404
        post.assert_not_called()
    order.refresh_from_db()
    assert order.payment_status == 'PENDING'


def test_comgate_settings(card_body, settings, tmp_path):
    from accounts.models import User
    from orders.models import ComgateConfig

    settings.BASE_DIR = tmp_path
    settings.DEBUG = False
    client = APIClient()
    assert client.get(CONFIG).status_code in (401, 403)
    client.force_authenticate(user=User.objects.create_user(email='admin@example.cz', name='Admin', password='x'))
    assert client.put(CONFIG, {'mode': 'DEMO', 'merchant': ''}, format='json').status_code == 400
    data = {'mode': 'TEST', 'merchant': '555'}
    assert client.put(CONFIG, data, format='json').status_code == 400
    response = client.put(CONFIG, {**data, 'secret': 'private-example'}, format='json')
    assert response.json() == {**data, 'secretSet': True, 'demoAvailable': False}
    assert 'private-example' not in ComgateConfig.objects.get().encrypted_secret
    assert client.put(CONFIG, data, format='json').json()['secretSet']
    public = APIClient()
    url, order = create_order(public, card_body)
    with patch('orders.comgate.requests.post') as post:
        post.return_value.status_code = 201
        post.return_value.content = f'code=0&transId={TX}&redirect={REDIRECT}'.encode()
        assert public.post(url).status_code == 200
        assert post.call_args.kwargs['data']['secret'] == 'private-example'
        assert public.post(url + '/demo', {'result': 'PAID'}, format='json').status_code == 404
        assert ComgatePayment.objects.get().state == 'PENDING'
    assert client.put(CONFIG, {**data, 'mode': 'OFF'}, format='json').status_code == 200
    assert public.get(url).status_code == 404


def enable_live():
    from accounts.models import User

    admin = APIClient()
    admin.force_authenticate(user=User.objects.create_user(email='live@example.cz', name='Admin', password='x'))
    data = {'mode': 'LIVE', 'merchant': '555'}
    assert admin.put(CONFIG, data, format='json').status_code == 400
    result = admin.put(CONFIG, {**data, 'secret': 'mock-live'}, format='json')
    assert result.status_code == 200 and result.data['mode'] == 'LIVE'
    return admin


def test_switch_to_live_cannot_charge_old_test_order(card_body):
    client = APIClient()
    url, order = create_order(client, card_body)
    enable_live()
    with patch('orders.comgate.requests.post') as post:
        assert client.post(url).status_code == 404
        post.assert_not_called()
    assert not order.card_live


@pytest.mark.parametrize('state,changed', [('PAID', False), ('CANCELLED', False), ('PAID', True)])
def test_live_settlement_after_disabling_checkout(card_body, state, changed):
    admin = enable_live()
    client = APIClient()
    assert client.get('/api/v1/config').json()['cardLive']
    assert client.post('/api/v1/orders', card_body, format='json').status_code == 400
    url, order = create_order(client, {**card_body, 'cardLive': True})
    assert order.card_live and client.get(url).json()['live']
    assert client.post(url + '/demo', {'result': 'PAID'}, format='json').status_code == 404

    def push(test='false'):
        body = urlencode({'transId': TX, 'merchant': '555', 'test': test, 'secret': 'mock-live', 'status': 'PAID'})
        return client.post(PUSH, body, content_type='application/x-www-form-urlencoded')

    with patch('orders.comgate.requests.post') as post:
        post.return_value.status_code = 201
        post.return_value.content = f'code=0&transId={TX}&redirect={REDIRECT}'.encode()
        assert client.post(url).json()['redirectUrl'] == REDIRECT
        assert post.call_args.kwargs['data']['test'] == 'false'
        assert ComgatePayment.objects.get().live
        assert push('true').status_code == 403
        post.return_value.status_code = 200
        post.return_value.content = (
            f'code=0&merchant=555&test=true&curr=CZK&refId={order.order_number}&transId={TX}'
            f'&status={state}&price={order.total}'
        ).encode()
        assert push().status_code == 503
        order.refresh_from_db()
        assert order.payment_status == 'PENDING'
        if changed:
            Order.objects.filter(pk=order.pk).update(total=order.total + 100)
        assert admin.put(CONFIG, {'mode': 'OFF', 'merchant': '555'}, format='json').status_code == 200
        post.return_value.content = post.return_value.content.replace(b'test=true', b'test=false')
        assert push().status_code == 204
        assert push().status_code == 204
        assert post.call_count == 3
    order.refresh_from_db()
    assert ComgatePayment.objects.get().state == state
    if changed:
        assert (order.status, order.payment_status) == ('NEW', 'PENDING')
    elif state == 'PAID':
        assert (order.status, order.payment_status) == ('PAID', 'PAID')
    else:
        assert (order.status, order.payment_status) == ('NEW', 'FAILED')
