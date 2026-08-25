import os
import time

from celery import shared_task


@shared_task(ignore_result=True)
def sync_active_users_gauge():
    pass
