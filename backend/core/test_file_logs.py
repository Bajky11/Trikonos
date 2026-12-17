import json
import logging
import sys
from datetime import date
from types import SimpleNamespace

from django.http import HttpResponse

from core.file_logs import DailyLog, access_log


def test_cleanup_keeps_seven_dates_and_unrelated_files(tmp_path):
    for name in ('backend-2025-12-31.log', 'backend-2026-01-01.log', 'frontend-2025-12-31.log', 'backend-notes.log'):
        (tmp_path / name).touch()
    DailyLog(tmp_path).cleanup(date(2026, 1, 7))
    assert sorted(p.name for p in tmp_path.iterdir()) == [
        'backend-2026-01-01.log', 'backend-notes.log', 'frontend-2025-12-31.log',
    ]


def test_request_and_exception_logs_exclude_secrets(tmp_path, rf, monkeypatch):
    handler = DailyLog(tmp_path)
    logger = logging.getLogger('http.access')
    monkeypatch.setattr(logger, 'handlers', [handler])
    request = rf.post('/orders/SECRET/?token=SECRET', {'password': 'SECRET'}, HTTP_COOKIE='session=SECRET')
    request.resolver_match = SimpleNamespace(route='orders/<token>/')
    response = access_log(lambda req: HttpResponse(status=500))(request)
    assert response.status_code == 500
    handler.handle(logging.LogRecord('django.request', logging.ERROR, __file__, 10, 'SECRET', (), None))
    try:
        raise ValueError('SECRET')
    except ValueError:
        handler.handle(logging.LogRecord('core.emails', logging.ERROR, __file__, 20,
                                         'Failed to send to %s', ('SECRET',), sys.exc_info()))
    text = next(tmp_path.glob('backend-*.log')).read_text()
    assert 'SECRET' not in text
    event, failure = map(json.loads, text.splitlines())
    assert event['route'] == 'orders/<token>/'
    assert event['status'] == 500 and event['level'] == 'ERROR'
    assert failure['exception'] == 'ValueError'
    assert 'test_file_logs.py' in failure['frames'][-1]


def test_business_error_has_safe_message_and_shared_request_id(tmp_path, rf, monkeypatch):
    from core.exceptions import PacketaApiError, custom_exception_handler

    handler = DailyLog(tmp_path)
    for name in ('http.access', 'shipping'):
        monkeypatch.setattr(logging.getLogger(name), 'handlers', [handler])

    def shipment(request):
        logging.getLogger('shipping').warning('Shipment failed')
        return custom_exception_handler(PacketaApiError('SECRET'), {})

    request = rf.post('/ship')
    request.resolver_match = SimpleNamespace(route='ship')
    response = access_log(shipment)(request)
    text = next(tmp_path.glob('backend-*.log')).read_text()
    assert 'SECRET' not in text
    warning, event = map(json.loads, text.splitlines())
    assert warning['request_id'] == event['request_id'] == response['X-Request-ID']
    assert event['error_code'] == 'CARRIER_API_ERROR'
    assert event['message'] == f'POST ship – 502 {PacketaApiError.default_detail}'
