"""WebSocket routes for Notice Data Management."""

from django.urls import re_path

from placements import consumers

websocket_urlpatterns = [
    re_path(r"^ws/notice-data/$", consumers.NoticeDataConsumer.as_asgi()),
]
