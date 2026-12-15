import os
from base64 import urlsafe_b64encode
from dataclasses import dataclass, field

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.utils.crypto import salted_hmac

from .models import ComgateConfig

Mode = ComgateConfig.Mode
DEMO_MERCHANT = '__DEMO__'


def cipher():
    if settings.DEBUG:
        path = settings.BASE_DIR / '.env.comgate-key'
        try:
            with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'wb') as stream:
                stream.write(Fernet.generate_key())
        except FileExistsError:
            pass
        return Fernet(path.read_bytes())
    key = salted_hmac('orders.comgate', 'credentials', algorithm='sha256').digest()
    return Fernet(urlsafe_b64encode(key))


@dataclass(frozen=True)
class Gateway:
    mode: str
    merchant: str
    secret: str = field(repr=False)

    @property
    def demo(self):
        return settings.DEBUG and self.mode == Mode.DEMO

    @property
    def live(self):
        return self.mode == Mode.LIVE

    @property
    def enabled(self):
        return self.demo or (self.mode in (Mode.TEST, Mode.LIVE) and bool(self.merchant and self.secret)
                             and self.merchant != DEMO_MERCHANT)

    @property
    def payment_merchant(self):
        return DEMO_MERCHANT if self.demo else self.merchant


def configuration():
    config = ComgateConfig.objects.filter(pk=1).first()
    if config is None:
        mode = Mode.OFF
        if settings.COMGATE_TEST_ENABLED:
            mode = Mode.TEST
        elif settings.DEBUG and not (settings.COMGATE_MERCHANT or settings.COMGATE_SECRET):
            mode = Mode.DEMO
        return Gateway(mode, settings.COMGATE_MERCHANT, settings.COMGATE_SECRET)
    try:
        secret = cipher().decrypt(config.encrypted_secret.encode()).decode() if config.encrypted_secret else ''
    except (InvalidToken, OSError, ValueError):
        secret = ''
    mode = Mode.OFF if config.mode == Mode.DEMO and not settings.DEBUG else config.mode
    return Gateway(mode, config.merchant, secret)
