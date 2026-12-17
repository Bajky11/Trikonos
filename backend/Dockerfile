FROM python:3.12-slim AS development

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    gettext \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
RUN chmod +x docker-entrypoint.sh && mkdir -p media

EXPOSE 8000

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["python", "manage.py", "runserver", "0.0.0.0:8000"]

FROM development AS production
RUN groupadd --system app && useradd --system --gid app --home-dir /app app \
    && mkdir -p /app/staticfiles /app/media /var/log/trikonos \
    && chown -R app:app /app/staticfiles /app/media /var/log/trikonos

# cron for the backend-cron service (docker-compose.yaml) - the periodic
# management command (cleanup_orphan_designs) has no scheduler of its own
# (no Celery/RQ in this project). The crontab is baked into the image at
# build time, /etc/cron.d style (each
# line names its own user), so no separate host-level cron setup is needed -
# `docker compose up` alone is enough. Stays root-owned/root-run (standard
# for /etc/cron.d - cron itself must start as root to drop privileges per
# line); the gunicorn service below still drops to the unprivileged `app`
# user via USER app, unaffected by this.
RUN apt-get update && apt-get install -y --no-install-recommends cron \
    && rm -rf /var/lib/apt/lists/*
COPY deploy/crontab /etc/cron.d/trikonos
RUN chmod 0644 /etc/cron.d/trikonos
RUN chmod +x deploy/cron-entrypoint.sh

USER app
ENTRYPOINT ["sh", "/app/docker-entrypoint.prod.sh"]
CMD ["gunicorn", "settings.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "3", "--access-logfile", "-", "--error-logfile", "-"]
