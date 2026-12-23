"""Post-commit real-time broadcaster for Notice Data Management (Sprint 2)."""

import logging
import uuid
from typing import Any, Dict, Optional

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from placements.registry_permissions import category_slug, channel_group_for_category
from placements.registry_sync import register_post_sync_listener, sync_notice_to_register

logger = logging.getLogger(__name__)


def broadcast_notice_sync_event(payload: Dict[str, Any]) -> bool:
    """Broadcast a lightweight register-update event to the category's channel group.

    Returns True on dispatch success, False on failure. Never raises so the
    database commit (source of truth) is never disrupted by Redis outages.
    """
    category = payload.get("category")
    if not category:
        return False

    channel_layer = get_channel_layer()
    if channel_layer is None:
        logger.debug("Channel layer unavailable; skipping broadcast for notice %s", payload.get("notice_id"))
        return False

    event_payload = {
        "type": "notice_data_updated",
        "event_id": payload.get("event_id") or str(uuid.uuid4()),
        "action": payload.get("action", "UPDATED"),
        "category": category,
        "category_slug": category_slug(category),
        "notice_id": payload.get("notice_id"),
        "record_id": payload.get("record_id"),
        "status": payload.get("status"),
        "version": payload.get("version"),
        "timestamp": payload.get("timestamp"),
    }

    group = channel_group_for_category(category)
    try:
        async_to_sync(channel_layer.group_send)(
            group,
            {
                "type": "notice_data_event",
                "payload": event_payload,
            },
        )
        return True
    except Exception:
        logger.warning(
            "Failed to broadcast Notice Data sync event to %s (notice_id=%s)",
            group,
            payload.get("notice_id"),
            exc_info=True,
        )
        return False


_registered = False


def install_realtime_broadcaster() -> None:
    """Idempotently attach the Channels broadcaster to registry_sync's post-commit hook."""
    global _registered
    if not _registered:
        register_post_sync_listener(broadcast_notice_sync_event)
        _registered = True


def resync_all_published_notices(user=None, category: Optional[str] = None) -> Dict[str, int]:
    """Idempotent recovery helper: re-sync all non-draft notices into their registers."""
    from placements.models import Notice

    qs = Notice.objects.exclude(status="DRAFT").order_by("id")
    if category:
        qs = qs.filter(notice_type__iexact=category)

    stats = {"success": 0, "failed": 0, "skipped": 0}
    for notice in qs.iterator(chunk_size=100):
        log = sync_notice_to_register(notice, event_type="MANUAL_RESYNC", user=user)
        key = (log.status or "skipped").lower()
        stats[key] = stats.get(key, 0) + 1
    return stats
