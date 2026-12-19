"""Tests ensuring all outbound SMTP emails use 'TNP Portal <email>' as sender display name."""

import pytest
from django.conf import settings
from django.core import mail
from django.test import override_settings

from base.models import User
from base.views import send_otp_email
from notifications.models import Notification
from notifications.tasks import send_notification_email
from tests import factories

pytestmark = pytest.mark.django_db


def test_default_from_email_uses_tnp_portal_display_name():
    assert settings.DEFAULT_FROM_EMAIL.startswith("TNP Portal <")


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    EMAIL_HOST_USER="tnptcet44@gmail.com",
    DEFAULT_FROM_EMAIL="TNP Portal <tnptcet44@gmail.com>",
)
def test_all_smtp_mailers_use_tnp_portal_from_header():
    mail.outbox.clear()

    # 1. Account creation mail in CustomUserManager._create_user
    user = User.objects.create_user(email="student1@tcet.test", password="Password@123")
    assert len(mail.outbox) == 1
    assert mail.outbox[0].from_email == "TNP Portal <tnptcet44@gmail.com>"

    # 2. OTP email in base.views.send_otp_email
    mail.outbox.clear()
    ok, _ = send_otp_email(user, "123456")
    assert ok is True
    assert len(mail.outbox) == 1
    assert mail.outbox[0].from_email == "TNP Portal <tnptcet44@gmail.com>"

    # 3. Notification Celery task in notifications.tasks.send_notification_email
    mail.outbox.clear()
    creator = factories.UserFactory(role="staff")
    notif = Notification.objects.create(
        title="Drive Update",
        message="Check portal",
        creator=creator,
        target_audience="all_students",
    )
    notif.recipients.add(user)
    res = send_notification_email(notif.id)
    assert res["status"] == "completed"
    assert len(mail.outbox) >= 1
    assert all(m.from_email == "TNP Portal <tnptcet44@gmail.com>" for m in mail.outbox)
