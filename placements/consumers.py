"""Permission-aware WebSocket consumer for Notice Data Management real-time sync."""

import json
import logging
from datetime import datetime, timezone

from channels.generic.websocket import AsyncWebsocketConsumer

from placements.registry_permissions import (
    allowed_categories_for_user,
    category_slug,
    channel_group_for_category,
)

logger = logging.getLogger(__name__)


class NoticeDataConsumer(AsyncWebsocketConsumer):
    """Streams lightweight register-sync events to authorized dashboard sessions.

    Security:
    - Rejects anonymous sockets with close code 4401.
    - Rejects students and unauthorized roles with close code 4403.
    - Subscribes each socket strictly to its role-permitted category groups.
    """

    async def connect(self):
        user = self.scope.get("user")
        if not user or not getattr(user, "is_authenticated", False):
            await self.close(code=4401)
            return

        allowed = allowed_categories_for_user(user)
        if not allowed:
            await self.close(code=4403)
            return

        self.allowed_categories = allowed
        self.group_names = [channel_group_for_category(cat) for cat in sorted(allowed)]

        for group in self.group_names:
            await self.channel_layer.group_add(group, self.channel_name)

        await self.accept()
        await self.send(
            text_data=json.dumps(
                {
                    "type": "sync_connected",
                    "categories": [category_slug(c) for c in sorted(allowed)],
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                }
            )
        )

    async def disconnect(self, close_code):
        for group in getattr(self, "group_names", []):
            try:
                await self.channel_layer.group_discard(group, self.channel_name)
            except Exception:
                logger.debug("Failed discarding group %s on disconnect", group)

    async def receive(self, text_data=None, bytes_data=None):
        if not text_data:
            return
        try:
            msg = json.loads(text_data)
        except (ValueError, TypeError):
            return
        if isinstance(msg, dict) and msg.get("type") == "ping":
            await self.send(
                text_data=json.dumps(
                    {
                        "type": "pong",
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                    }
                )
            )

    async def notice_data_event(self, event):
        payload = event.get("payload") or {}
        cat = payload.get("category")
        if cat and cat not in getattr(self, "allowed_categories", set()):
            return
        await self.send(text_data=json.dumps(payload))
