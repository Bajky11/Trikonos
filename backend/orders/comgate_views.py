from dataclasses import replace

from django.core import signing
from django.utils.crypto import constant_time_compare
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.parsers import FormParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from core.tokens import resolve_order_access_token

from . import comgate
from .comgate_config import DEMO_MERCHANT, Mode, configuration
from .models import ComgatePayment, Order, PaymentMethod


class CardPaymentResponseSerializer(serializers.Serializer):
    state = serializers.ChoiceField(choices=['NOT_STARTED', *ComgatePayment.State.values])
    live = serializers.BooleanField(required=False)
    demo = serializers.BooleanField(required=False)
    redirect_url = serializers.URLField(required=False)


def _card_order(token):
    gateway = configuration()
    if not gateway.enabled:
        raise NotFound()
    try:
        order_id = resolve_order_access_token(token)
    except signing.BadSignature:
        raise NotFound() from None
    order = Order.objects.filter(pk=order_id, payment_method=PaymentMethod.CARD_ONLINE).first()
    if order is None or order.card_live != gateway.live:
        raise NotFound()
    return order, gateway


def _result(order, payment, gateway):
    data = {'state': payment.state if payment else 'NOT_STARTED'}
    if gateway.live:
        data['live'] = True
    if gateway.demo:
        data['demo'] = True
    elif (payment and comgate.payable(order) and payment.state == ComgatePayment.State.PENDING and payment.amount == order.total
            and payment.merchant == gateway.merchant and comgate.valid_redirect(payment.redirect_url)):
        data['redirect_url'] = payment.redirect_url
    return Response(data)


@method_decorator(never_cache, name='dispatch')
class CardPaymentView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = 'public-write'

    @extend_schema(tags=['Checkout'], summary='Ověřit stav platby kartou', responses=CardPaymentResponseSerializer)
    def get(self, request, access_token):
        order, gateway = _card_order(access_token)
        payment = ComgatePayment.objects.filter(order=order).first()
        if payment:
            payment = comgate.verify(payment, gateway)
        return _result(order, payment, gateway)

    @extend_schema(tags=['Checkout'], summary='Založit platbu kartou', request=None, responses=CardPaymentResponseSerializer)
    def post(self, request, access_token):
        order, gateway = _card_order(access_token)
        payment = comgate.start(order, gateway)
        order.refresh_from_db()
        return _result(order, payment, gateway)


class DemoResultSerializer(serializers.Serializer):
    result = serializers.ChoiceField(choices=['PAID', 'CANCELLED'])


@method_decorator(never_cache, name='dispatch')
class DemoPaymentView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = 'public-write'

    @extend_schema(tags=['Checkout'], request=DemoResultSerializer, responses=CardPaymentResponseSerializer)
    def post(self, request, access_token):
        order, gateway = _card_order(access_token)
        if not gateway.demo or not comgate.payable(order):
            raise NotFound()
        serializer = DemoResultSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payments = ComgatePayment.objects.filter(order=order, merchant=DEMO_MERCHANT,
                                                 transaction_id__isnull=True, amount=order.total)
        payments.filter(state=ComgatePayment.State.PENDING).update(state=serializer.validated_data['result'])
        payment = payments.first()
        if payment is None:
            raise NotFound()
        return _result(order, payment, gateway)


class ComgatePushView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    parser_classes = [FormParser]

    @extend_schema(exclude=True)
    def post(self, request):
        gateway = configuration()
        if not gateway.secret or not gateway.merchant:
            raise NotFound()
        fields = request.data
        if (not constant_time_compare(fields.get('secret', ''), gateway.secret)
                or fields.get('merchant') != gateway.merchant):
            raise PermissionDenied()
        transaction_id = fields.get('transId')
        if not transaction_id or len(transaction_id) > 128:
            raise NotFound()
        payment = ComgatePayment.objects.filter(transaction_id=transaction_id, merchant=gateway.merchant).first()
        if payment is None:
            raise NotFound()
        if fields.get('test') != ('false' if payment.live else 'true'):
            raise PermissionDenied()
        # Switching off new sales must not lose a pending live settlement.
        gateway = replace(gateway, mode=Mode.LIVE if payment.live else Mode.TEST)
        if comgate.verify(payment, gateway).state == ComgatePayment.State.PENDING:
            # Status can lag behind the notification; ask Comgate to retry.
            raise comgate.GatewayUnavailable()
        return Response(status=204)
