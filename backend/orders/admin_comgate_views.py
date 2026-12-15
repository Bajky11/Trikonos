from django.conf import settings
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdmin
from .comgate_config import Mode, cipher, configuration
from .models import ComgateConfig


class ComgateInputSerializer(serializers.Serializer):
    mode = serializers.ChoiceField(choices=Mode.choices)
    merchant = serializers.RegexField(r'^[0-9]+$', allow_blank=True, max_length=64)
    secret = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=512, trim_whitespace=False)


class ComgateSettingsSerializer(serializers.Serializer):
    mode = serializers.ChoiceField(choices=Mode.choices)
    merchant = serializers.CharField(allow_blank=True)
    secret_set = serializers.BooleanField(read_only=True)
    demo_available = serializers.BooleanField(read_only=True)


@method_decorator(never_cache, name='dispatch')
class AdminComgateView(APIView):
    permission_classes = [IsAdmin]

    @extend_schema(responses=ComgateSettingsSerializer)
    def get(self, request):
        gateway = configuration()
        return Response({'mode': gateway.mode, 'merchant': gateway.merchant,
                         'secret_set': bool(gateway.secret), 'demo_available': settings.DEBUG})

    @extend_schema(request=ComgateInputSerializer, responses=ComgateSettingsSerializer)
    def put(self, request):
        serializer = ComgateInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        mode, merchant = data['mode'], data['merchant']
        current = configuration()
        secret = data.get('secret') or (current.secret if merchant == current.merchant else '')
        if mode == Mode.DEMO and not settings.DEBUG:
            raise serializers.ValidationError('Simulace je dostupná jen při vývoji.')
        if (mode in (Mode.TEST, Mode.LIVE) or secret) and not (merchant and secret.strip()):
            raise serializers.ValidationError('Vyplňte ID obchodu a heslo.')
        ComgateConfig.objects.update_or_create(pk=1, defaults={
            'mode': mode, 'merchant': merchant,
            'encrypted_secret': cipher().encrypt(secret.encode()).decode() if secret else '',
        })
        return self.get(request)
