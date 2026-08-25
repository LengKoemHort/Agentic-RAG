from celery.schedules import crontab
CELERY_BEAT_SCHEDULE = {
    "process_unprocessed_documents_task": {
        "task": "document.tasks.process_unprocessed_documents",
        "schedule": crontab(minute=0, hour=0),
    },
    "sync_active_users_gauge": {
        "task": "base.tasks.sync_active_users_gauge",
        "schedule": 60.0,  # every 60 seconds, matches WINDOW_SECONDS
    },
}
