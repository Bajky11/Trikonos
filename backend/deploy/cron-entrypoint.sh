#!/bin/sh
set -eu

# cron resets each job to a minimal environment by default - it does NOT
# forward the env vars this container was started with (DB credentials,
# DJANGO_SECRET_KEY, POHODA_*, ...), so manage.py would fail under cron
# even though the exact same command works fine run by hand. Dump this
# container's actual startup environment to a file now, while we're still
# a normal process start (not yet cron's PID 1) - each crontab line
# sources it (". /app/.cron_env") before running manage.py. shlex.quote
# makes every value round-trip safely through /bin/sh regardless of
# spaces/quotes it might contain (e.g. a generated password).
python3 -c "
import os
import shlex

with open('/app/.cron_env', 'w') as f:
    for key, value in os.environ.items():
        f.write(f'export {key}={shlex.quote(value)}\n')
"
chown app:app /app/.cron_env
chmod 0600 /app/.cron_env

exec cron -f
