"""One JSON record per append. Gunicorn workers never rename each other's files."""
import json
import logging
import re
import sys
import traceback
from contextvars import ContextVar
from http import HTTPStatus
from uuid import uuid4
from datetime import datetime, timedelta, timezone
from pathlib import Path
from time import perf_counter


request_id = ContextVar('log_request_id', default=None)


def request_details(request, response, start):
    status = response.status_code
    route = getattr(request.resolver_match, 'route', None) or 'unresolved'
    method = request.method[:16]
    try:
        reason = HTTPStatus(status).phrase
    except ValueError:
        reason = 'Unknown status'
    details = {
        'method': method, 'route': route, 'status': status,
        'duration_ms': round((perf_counter() - start) * 1000, 1),
    }
    if status >= 400:
        data = getattr(response, 'data', None)
        error = data.get('error') if isinstance(data, dict) else None
        code = error.get('code') if isinstance(error, dict) else None
        if isinstance(code, str) and re.fullmatch(r'[A-Z][A-Z0-9_]{1,63}', code):
            details['error_code'] = code
            reason = getattr(response, 'log_reason', None) or code.replace('_', ' ').capitalize()
    details['message'] = f'{method} {route} – {status} {reason}'
    return details


class DailyLog(logging.Handler):
    def __init__(self, directory):
        super().__init__()
        self.directory = Path(directory)
        self.cleaned = None

    def cleanup(self, today):
        cutoff = (today - timedelta(days=6)).isoformat()
        for path in self.directory.glob('backend-*.log'):
            match = re.fullmatch(r'backend-(\d{4}-\d{2}-\d{2})\.log', path.name)
            if match and match[1] < cutoff:
                path.unlink(missing_ok=True)
        self.cleaned = today

    def emit(self, record):
        # The middleware already recorded the status. Keep Django's extra
        # record only when it adds an exception traceback.
        if record.name == 'django.request' and not record.exc_info:
            return
        try:
            now = datetime.now(timezone.utc)
            today = now.date()
            if self.cleaned != today:
                self.directory.mkdir(parents=True, exist_ok=True)
                self.cleanup(today)
            event = {'time': now.isoformat(), 'level': record.levelname, 'source': record.name}
            if request_id.get():
                event['request_id'] = request_id.get()
            if record.name == 'http.access':
                event.update(record.request_details)
            else:
                # Only application-owned templates, never interpolated values, request
                # URLs, exception messages, local variables or source lines.
                event['location'] = f'{record.module}:{record.lineno}'
                event['message'] = ('Unhandled Django request error' if record.name == 'django.request'
                                    else str(record.msg).replace('%s', '[redacted]')[:500])
                if record.exc_info and record.exc_info[0]:
                    event['exception'] = record.exc_info[0].__name__
                    event['message'] += f" ({event['exception']})"
                    event['frames'] = [
                        f'{Path(f.f_code.co_filename).name}:{line} {f.f_code.co_name}'
                        for f, line in traceback.walk_tb(record.exc_info[2])
                    ][-10:]
            with (self.directory / f'backend-{today}.log').open('a', encoding='utf-8') as output:
                output.write(json.dumps(event, ensure_ascii=False) + '\n')
        except OSError as error:
            print(f'Backend log unavailable: {error.strerror}', file=sys.stderr)


def access_log(get_response):
    logger = logging.getLogger('http.access')

    def middleware(request):
        start = perf_counter()
        token = request_id.set(uuid4().hex)
        try:
            response = get_response(request)
            status = response.status_code
            level = logging.ERROR if status >= 500 else logging.WARNING if status >= 400 else logging.INFO
            logger.log(level, 'request', extra={'request_details': request_details(request, response, start)})
            response['X-Request-ID'] = request_id.get()
            return response
        finally:
            request_id.reset(token)

    return middleware
