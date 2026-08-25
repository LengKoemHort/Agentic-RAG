import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from celery import Celery
from celery.signals import task_postrun

from .env import load_environment

load_environment()
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'app.core.settings')

celery_app = Celery('app.core')
celery_app.config_from_object('django.conf:settings', namespace='CELERY')
celery_app.autodiscover_tasks()

# Enable GPU support for Celery workers
celery_app.conf.update(
    worker_prefetch_multiplier=1,
    task_acks_late=True,
    worker_enable_remote_control=True,
    worker_pool='threads',
    beat_schedule_filename=os.environ.get("CELERY_BEAT_SCHEDULE_FILENAME", "celerybeat-schedule.db"),
)

# Route RAG queries to the dedicated 'rag' queue
celery_app.conf.task_routes = {
    'chat.tasks.process_rag_query': {'queue': 'rag'},
    'document.tasks.*': {'queue': 'rag'},
}

# Default queue for all other tasks
celery_app.conf.task_default_queue = 'celery'

# Define queues explicitly for clarity
celery_app.conf.task_queues = {
    'celery': {},
    'rag': {},
}



