"""Background task dispatch for heavy Master Database upload processing."""

from __future__ import annotations

import logging
import threading
from celery import shared_task
from django.conf import settings
from django.db import close_old_connections, connections, transaction

from .master_parser import process_master_database_job

logger = logging.getLogger(__name__)


def _run_job_in_thread(job_id: str, file_path_str: str) -> None:
    """Execute master upload parsing in a clean DB-connection thread."""
    close_old_connections()
    try:
        process_master_database_job(job_id, file_path_str)
    except Exception:
        logger.exception("Threaded master upload job %s failed", job_id)
    finally:
        connections.close_all()


@shared_task(name="reports.process_master_database_task")
def process_master_database_task(job_id: str, file_path_str: str):
    """Celery task wrapper for processing a <=500 MB uploaded master database."""
    return process_master_database_job(job_id, file_path_str)


def enqueue_master_database_job(job_id: str, file_path_str: str) -> None:
    """Dispatch processing synchronously (eager/tests), via Celery, or via background thread."""
    if getattr(settings, "CELERY_TASK_ALWAYS_EAGER", False):
        process_master_database_job(job_id, file_path_str)
        return

    def _dispatch():
        if getattr(settings, "USE_REDIS", False):
            try:
                process_master_database_task.delay(job_id, file_path_str)
                return
            except Exception as exc:
                logger.warning(
                    "Celery enqueue failed for %s (%s); falling back to background thread.",
                    job_id,
                    exc,
                )
        worker = threading.Thread(
            target=_run_job_in_thread,
            args=(job_id, file_path_str),
            daemon=True,
            name=f"master-upload-{job_id[:8]}",
        )
        worker.start()

    transaction.on_commit(_dispatch)
