#!/bin/sh
set -e

APP_ROOT="${APP_ROOT:-/usr/src/app}"
export PYTHONPATH="$APP_ROOT:$PYTHONPATH"

QDRANT_HOST="${QDRANT_HOST:-qdrant}"
QDRANT_PORT="${QDRANT_PORT:-6333}"

# Wait for PostgreSQL
if [ "$DATABASE" = "postgres" ]; then
    echo "[INFO] Waiting for PostgreSQL..."
    while ! nc -z "$DB_HOST" "$DB_PORT"; do
        sleep 0.1
    done
    echo "[INFO] PostgreSQL started"
fi

# Wait for Qdrant
echo "[INFO] Waiting for Qdrant..."
while ! nc -z "$QDRANT_HOST" "$QDRANT_PORT"; do
    sleep 0.5
done
echo "[INFO] Qdrant started"

# If a command was passed (e.g. "celery worker"), exec it directly after waiting for deps
if [ $# -gt 0 ]; then
    exec "$@"
fi

# Collect static files
echo "[INFO] Collecting static files..."
python manage.py collectstatic --noinput

# Run migrations
echo "[INFO] Running migrations..."
python manage.py migrate

# Start Gunicorn
GUNICORN_BIND="${GUNICORN_BIND:-0.0.0.0:${DJANGO_RUNSERVER_PORT:-8001}}"
GUNICORN_WORKERS="${GUNICORN_WORKERS:-2}"
GUNICORN_THREADS="${GUNICORN_THREADS:-16}"
GUNICORN_TIMEOUT="${GUNICORN_TIMEOUT:-300}"
GUNICORN_MAX_REQUESTS="${GUNICORN_MAX_REQUESTS:-10000}"
GUNICORN_MAX_REQUESTS_JITTER="${GUNICORN_MAX_REQUESTS_JITTER:-1000}"

echo "[INFO] Starting Gunicorn: bind=${GUNICORN_BIND}, workers=${GUNICORN_WORKERS}, threads=${GUNICORN_THREADS}"
echo "[INFO]   RTX 5090 optimization: 2 workers x 16 threads saves GPU memory while handling 10-20 concurrent users"
exec gunicorn \
    app.core.wsgi:application \
    --bind "${GUNICORN_BIND}" \
    --worker-class gthread \
    --workers "${GUNICORN_WORKERS}" \
    --threads "${GUNICORN_THREADS}" \
    --timeout "${GUNICORN_TIMEOUT}" \
    --max-requests "${GUNICORN_MAX_REQUESTS}" \
    --max-requests-jitter "${GUNICORN_MAX_REQUESTS_JITTER}" \
    --access-logfile - \
    --access-logformat '%(h)s %(l)s %(u)s %(t)s "%(r)s" %(s)s %(b)s "%(f)s" "%(a)s"' \
    --error-logfile -
