"""Sprint 2 tests for permission-aware Notice Data Management WebSocket real-time sync."""

import pytest
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser

from placements.registry_permissions import (
    allowed_categories_for_user,
    channel_group_for_category,
)
from placements.registry_realtime import broadcast_notice_sync_event
from placements.routing import websocket_urlpatterns

User = get_user_model()


def _make_app():
    return URLRouter(websocket_urlpatterns)


@pytest.fixture
def staff_user(db):
    return User.objects.create_user(
        email="ws_staff@tcetmumbai.in",
        full_name="WS Staff",
        role="staff",
        password="TestPassword123!",
    )


@pytest.fixture
def internship_officer(db):
    return User.objects.create_user(
        email="ws_int@tcetmumbai.in",
        full_name="WS Internship Officer",
        role="internship_officer",
        password="TestPassword123!",
    )


@pytest.fixture
def student_user(db):
    return User.objects.create_user(
        email="ws_student@tcetmumbai.in",
        full_name="WS Student",
        role="student",
        password="TestPassword123!",
    )


@pytest.mark.django_db(transaction=True)
class TestNoticeDataWebSocket:
    def test_anonymous_and_student_are_rejected(self, student_user):
        async def run():
            anon_comm = WebsocketCommunicator(_make_app(), "/ws/notice-data/")
            anon_comm.scope["user"] = AnonymousUser()
            connected, code = await anon_comm.connect()
            assert connected is False
            assert code == 4401

            stud_comm = WebsocketCommunicator(_make_app(), "/ws/notice-data/")
            stud_comm.scope["user"] = student_user
            connected2, code2 = await stud_comm.connect()
            assert connected2 is False
            assert code2 == 4403

        async_to_sync(run)()

    def test_permission_aware_isolation_and_dual_client_delivery(self, staff_user, internship_officer):
        assert allowed_categories_for_user(internship_officer) == {"Internship"}
        assert "Placement" in allowed_categories_for_user(staff_user)

        async def run():
            staff_comm = WebsocketCommunicator(_make_app(), "/ws/notice-data/")
            staff_comm.scope["user"] = staff_user
            ok1, _ = await staff_comm.connect()
            assert ok1 is True
            hello1 = await staff_comm.receive_json_from()
            assert hello1["type"] == "sync_connected"
            assert "placement" in hello1["categories"]

            staff_comm2 = WebsocketCommunicator(_make_app(), "/ws/notice-data/")
            staff_comm2.scope["user"] = staff_user
            ok2, _ = await staff_comm2.connect()
            assert ok2 is True
            await staff_comm2.receive_json_from()

            int_comm = WebsocketCommunicator(_make_app(), "/ws/notice-data/")
            int_comm.scope["user"] = internship_officer
            ok3, _ = await int_comm.connect()
            assert ok3 is True
            hello3 = await int_comm.receive_json_from()
            assert hello3["categories"] == ["internship"]

            # Ping / pong keep-alive
            await staff_comm.send_json_to({"type": "ping"})
            pong = await staff_comm.receive_json_from()
            assert pong["type"] == "pong"

            # Broadcast a Placement event -> BOTH staff sessions receive, internship_officer does NOT
            channel_layer = get_channel_layer()
            placement_event = {
                "type": "notice_data_updated",
                "event_id": "evt-pl-1",
                "action": "PUBLISHED",
                "category": "Placement",
                "category_slug": "placement",
                "notice_id": 101,
                "record_id": 501,
                "status": "PUBLISHED",
                "version": 1,
                "timestamp": "2026-12-23T15:30:00+00:00",
            }
            await channel_layer.group_send(
                channel_group_for_category("Placement"),
                {"type": "notice_data_event", "payload": placement_event},
            )

            ev1 = await staff_comm.receive_json_from()
            ev2 = await staff_comm2.receive_json_from()
            assert ev1 == placement_event
            assert ev2 == placement_event
            assert await int_comm.receive_nothing(timeout=0.3) is True

            # Broadcast an Internship event -> internship_officer AND staff both receive
            int_event = {
                **placement_event,
                "event_id": "evt-int-1",
                "category": "Internship",
                "category_slug": "internship",
                "notice_id": 202,
            }
            await channel_layer.group_send(
                channel_group_for_category("Internship"),
                {"type": "notice_data_event", "payload": int_event},
            )
            assert (await int_comm.receive_json_from())["event_id"] == "evt-int-1"
            assert (await staff_comm.receive_json_from())["event_id"] == "evt-int-1"
            assert (await staff_comm2.receive_json_from())["event_id"] == "evt-int-1"

            await staff_comm.disconnect()
            await staff_comm2.disconnect()
            await int_comm.disconnect()

        async_to_sync(run)()

    def test_broadcast_survives_channel_layer_failure(self, monkeypatch):
        class BrokenLayer:
            async def group_send(self, *args, **kwargs):
                raise ConnectionError("redis down")

        monkeypatch.setattr("placements.registry_realtime.get_channel_layer", lambda: BrokenLayer())
        ok = broadcast_notice_sync_event({"category": "Placement", "notice_id": 1, "record_id": 2})
        assert ok is False

    def test_publish_fires_post_commit_broadcaster(self, staff_user, monkeypatch):
        from datetime import date
        from placements.notice_service import publish_notice_service, save_notice_draft

        sent = []
        monkeypatch.setattr(
            "placements.registry_realtime.broadcast_notice_sync_event",
            lambda payload: sent.append(payload) or True,
        )
        # Re-register the monkeypatched listener cleanly for this test
        import placements.registry_sync as rs
        orig = list(rs._POST_SYNC_LISTENERS)
        rs._POST_SYNC_LISTENERS.clear()
        rs.register_post_sync_listener(lambda p: sent.append(p))
        try:
            draft = save_notice_draft(
                user=staff_user,
                draft_id=None,
                data={
                    "notice_type": "Training",
                    "subject": "Realtime Training Notice",
                    "date": date(2026, 12, 1),
                    "topic": "Docker Basics",
                },
            )
            publish_notice_service(user=staff_user, notice_id=draft.id, data={})
            assert len(sent) == 1
            assert sent[0]["category"] == "Training"
            assert sent[0]["notice_id"] == draft.id
            assert sent[0]["status"] == "PUBLISHED"
        finally:
            rs._POST_SYNC_LISTENERS[:] = orig
