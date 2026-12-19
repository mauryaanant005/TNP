import re
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from base.models import AccountSecurityChallenge, SecurityAuditLog, User


def _extract_otp_from_email(message) -> str:
    match = re.search(r"\b(\d{6})\b", message.body)
    assert match, f"No 6-digit OTP found in email body: {message.body}"
    return match.group(1)


@pytest.fixture(autouse=True)
def _clear_cache_and_outbox(settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    cache.clear()
    mail.outbox.clear()
    yield
    cache.clear()
    mail.outbox.clear()


@pytest.mark.django_db
class TestProfileSecurityOTP:
    def _create_user(self, email, password, role="student", full_name="Test User"):
        user = User.objects.create_user(
            email=email,
            password=password,
            role=role,
            full_name=full_name,
        )
        mail.outbox.clear()
        return user

    def test_successful_email_change_and_session_revocation(self):
        old_email = "sec.student1@tcetmumbai.in"
        new_email = "sec.student1.new@tcetmumbai.in"
        pwd = "Current-Strong-Password-12345!"
        user = self._create_user(old_email, pwd, role="student")

        client = APIClient()
        assert client.login(email=old_email, password=pwd)

        # Step 1 & 2: Verify password and send current-email OTP
        r1 = client.post(
            reverse("api_profile_verify_password"),
            {"flow": "CHANGE_EMAIL", "current_password": pwd},
            format="json",
        )
        assert r1.status_code == 200
        d1 = r1.json()
        assert "otp" not in str(d1).lower() or "masked_email" in d1
        assert len(mail.outbox) == 1
        otp1 = _extract_otp_from_email(mail.outbox[0])

        # Verify DB stores HMAC, never plaintext OTP
        ch1 = AccountSecurityChallenge.objects.get(id=d1["challenge_id"])
        assert ch1.otp_hmac != otp1
        assert len(ch1.otp_hmac) == 64

        # Verify current email OTP
        r2 = client.post(
            reverse("api_profile_otp_verify"),
            {
                "challenge_id": d1["challenge_id"],
                "purpose": "CHANGE_EMAIL_CURRENT",
                "otp": otp1,
            },
            format="json",
        )
        assert r2.status_code == 200
        current_auth_token = r2.json()["auth_token"]

        # Step 3 & 4: Request OTP for new email
        r3 = client.post(
            reverse("api_profile_change_email_request_new"),
            {
                "current_challenge_id": d1["challenge_id"],
                "current_auth_token": current_auth_token,
                "new_email": new_email,
            },
            format="json",
        )
        assert r3.status_code == 200
        d3 = r3.json()
        assert len(mail.outbox) == 2
        otp2 = _extract_otp_from_email(mail.outbox[1])

        # Verify new email OTP
        r4 = client.post(
            reverse("api_profile_otp_verify"),
            {
                "challenge_id": d3["challenge_id"],
                "purpose": "CHANGE_EMAIL_NEW",
                "otp": otp2,
            },
            format="json",
        )
        assert r4.status_code == 200
        new_auth_token = r4.json()["auth_token"]

        # Step 5: Confirm email change
        r5 = client.post(
            reverse("api_profile_change_email_confirm"),
            {
                "current_challenge_id": d1["challenge_id"],
                "current_auth_token": current_auth_token,
                "new_challenge_id": d3["challenge_id"],
                "new_auth_token": new_auth_token,
                "new_email": new_email,
            },
            format="json",
        )
        assert r5.status_code == 200
        user.refresh_from_db()
        assert user.email == new_email
        assert user.role == "student"

        # Notifications sent to BOTH old and new emails
        recipients = [m.to[0] for m in mail.outbox[2:]]
        assert old_email in recipients
        assert new_email in recipients

        # Session was invalidated -> protected API rejects old session
        r_after = client.post(
            reverse("api_profile_verify_password"),
            {"flow": "CHANGE_EMAIL", "current_password": pwd},
            format="json",
        )
        assert r_after.status_code in (401, 403)

        # Old email rejected, new email logs in
        fresh = APIClient()
        assert not fresh.login(email=old_email, password=pwd)
        assert fresh.login(email=new_email, password=pwd)

        # Audit logs exist and contain no secrets
        logs = SecurityAuditLog.objects.filter(user=user)
        assert logs.filter(event_type="EMAIL_CHANGE_SUCCESS").exists()
        for entry in logs:
            serialized = str(entry.details)
            assert otp1 not in serialized
            assert otp2 not in serialized
            assert pwd not in serialized

    def test_successful_password_change_argon2_and_session_revocation(self, settings):
        settings.PASSWORD_HASHERS = [
            "django.contrib.auth.hashers.Argon2PasswordHasher",
            "django.contrib.auth.hashers.PBKDF2PasswordHasher",
        ]
        email = "sec.staff1@tcetmumbai.in"
        old_pwd = "Old-Secure-Passphrase-9876!"
        new_pwd = "New-Very-Strong-Passphrase-2026!"
        user = self._create_user(email, old_pwd, role="staff")

        client = APIClient()
        assert client.login(email=email, password=old_pwd)

        r1 = client.post(
            reverse("api_profile_verify_password"),
            {"flow": "CHANGE_PASSWORD", "current_password": old_pwd},
            format="json",
        )
        assert r1.status_code == 200
        cid = r1.json()["challenge_id"]
        otp = _extract_otp_from_email(mail.outbox[0])

        r2 = client.post(
            reverse("api_profile_otp_verify"),
            {"challenge_id": cid, "purpose": "CHANGE_PASSWORD", "otp": otp},
            format="json",
        )
        assert r2.status_code == 200
        token = r2.json()["auth_token"]

        # Weak / short / reused passwords must fail
        r_short = client.post(
            reverse("api_profile_change_password_confirm"),
            {
                "challenge_id": cid,
                "auth_token": token,
                "new_password": "Short1!",
                "confirm_password": "Short1!",
            },
            format="json",
        )
        assert r_short.status_code == 400

        # Valid 15+ char password succeeds
        r3 = client.post(
            reverse("api_profile_change_password_confirm"),
            {
                "challenge_id": cid,
                "auth_token": token,
                "new_password": new_pwd,
                "confirm_password": new_pwd,
            },
            format="json",
        )
        assert r3.status_code == 200
        user.refresh_from_db()
        assert user.password.startswith("argon2$")
        assert len(mail.outbox) == 2

        # Replay of consumed challenge must fail
        r_replay = client.post(
            reverse("api_profile_change_password_confirm"),
            {
                "challenge_id": cid,
                "auth_token": token,
                "new_password": new_pwd + "x",
                "confirm_password": new_pwd + "x",
            },
            format="json",
        )
        assert r_replay.status_code in (401, 403)

        # Old password rejected, new password works
        fresh = APIClient()
        assert not fresh.login(email=email, password=old_pwd)
        assert fresh.login(email=email, password=new_pwd)

    def test_invalid_password_wrong_otp_attempts_and_expiry(self):
        email = "sec.clerk@tcetmumbai.in"
        pwd = "Clerk-Strong-Password-12345!"
        user = self._create_user(email, pwd, role="staff")
        client = APIClient()
        assert client.login(email=email, password=pwd)

        # Wrong current password
        r_bad_pwd = client.post(
            reverse("api_profile_verify_password"),
            {"flow": "CHANGE_PASSWORD", "current_password": "wrong-password"},
            format="json",
        )
        assert r_bad_pwd.status_code == 403

        r1 = client.post(
            reverse("api_profile_verify_password"),
            {"flow": "CHANGE_PASSWORD", "current_password": pwd},
            format="json",
        )
        assert r1.status_code == 200
        cid = r1.json()["challenge_id"]
        real_otp = _extract_otp_from_email(mail.outbox[0])
        wrong_otp = "000000" if real_otp != "000000" else "111111"

        # 5 wrong attempts lock the challenge
        for idx in range(5):
            r_try = client.post(
                reverse("api_profile_otp_verify"),
                {"challenge_id": cid, "purpose": "CHANGE_PASSWORD", "otp": wrong_otp},
                format="json",
            )
            assert r_try.status_code == (429 if idx == 4 else 400)

        # Even real OTP now fails because challenge was consumed after 5 attempts
        r_after = client.post(
            reverse("api_profile_otp_verify"),
            {"challenge_id": cid, "purpose": "CHANGE_PASSWORD", "otp": real_otp},
            format="json",
        )
        assert r_after.status_code == 400

        # Expired challenge test
        r2 = client.post(
            reverse("api_profile_verify_password"),
            {"flow": "CHANGE_EMAIL", "current_password": pwd},
            format="json",
        )
        cid2 = r2.json()["challenge_id"]
        real_otp2 = _extract_otp_from_email(mail.outbox[1])
        AccountSecurityChallenge.objects.filter(id=cid2).update(
            expires_at=timezone.now() - timedelta(seconds=10)
        )
        r_exp = client.post(
            reverse("api_profile_otp_verify"),
            {"challenge_id": cid2, "purpose": "CHANGE_EMAIL_CURRENT", "otp": real_otp2},
            format="json",
        )
        assert r_exp.status_code == 400
        assert "expired" in r_exp.json()["error"].lower()

    def test_resend_cooldown_and_previous_otp_invalidation(self):
        email = "sec.resend@tcetmumbai.in"
        pwd = "Resend-Strong-Password-12345!"
        self._create_user(email, pwd, role="staff")
        client = APIClient()
        assert client.login(email=email, password=pwd)

        r1 = client.post(
            reverse("api_profile_verify_password"),
            {"flow": "CHANGE_PASSWORD", "current_password": pwd},
            format="json",
        )
        cid1 = r1.json()["challenge_id"]
        otp1 = _extract_otp_from_email(mail.outbox[0])

        # Immediate resend blocked by 60s cooldown
        r_cool = client.post(
            reverse("api_profile_otp_resend"),
            {"challenge_id": cid1, "purpose": "CHANGE_PASSWORD"},
            format="json",
        )
        assert r_cool.status_code == 429

        # Advance last_sent_at past cooldown
        AccountSecurityChallenge.objects.filter(id=cid1).update(
            last_sent_at=timezone.now() - timedelta(seconds=65)
        )
        r_resend = client.post(
            reverse("api_profile_otp_resend"),
            {"challenge_id": cid1, "purpose": "CHANGE_PASSWORD"},
            format="json",
        )
        assert r_resend.status_code == 200
        cid2 = r_resend.json()["challenge_id"]
        otp2 = _extract_otp_from_email(mail.outbox[1])

        # Old challenge & OTP1 are invalidated
        r_old = client.post(
            reverse("api_profile_otp_verify"),
            {"challenge_id": cid1, "purpose": "CHANGE_PASSWORD", "otp": otp1},
            format="json",
        )
        assert r_old.status_code == 400

        # New OTP2 works
        r_new = client.post(
            reverse("api_profile_otp_verify"),
            {"challenge_id": cid2, "purpose": "CHANGE_PASSWORD", "otp": otp2},
            format="json",
        )
        assert r_new.status_code == 200

    def test_cross_account_purpose_separation_cancellation_and_domain_rules(self):
        email_a = "user.a@tcetmumbai.in"
        email_b = "user.b@tcetmumbai.in"
        pwd = "Shared-Test-Password-12345!"
        self._create_user(email_a, pwd, role="student")
        self._create_user(email_b, pwd, role="student")

        client_a = APIClient()
        client_b = APIClient()
        assert client_a.login(email=email_a, password=pwd)
        assert client_b.login(email=email_b, password=pwd)

        r1 = client_a.post(
            reverse("api_profile_verify_password"),
            {"flow": "CHANGE_EMAIL", "current_password": pwd},
            format="json",
        )
        cid_a = r1.json()["challenge_id"]
        otp_a = _extract_otp_from_email(mail.outbox[0])

        # Cross-account isolation: User B cannot verify User A's challenge
        r_cross = client_b.post(
            reverse("api_profile_otp_verify"),
            {"challenge_id": cid_a, "purpose": "CHANGE_EMAIL_CURRENT", "otp": otp_a},
            format="json",
        )
        assert r_cross.status_code in (403, 404)

        # Purpose separation: CHANGE_EMAIL_CURRENT OTP cannot verify CHANGE_PASSWORD
        r_purpose = client_a.post(
            reverse("api_profile_otp_verify"),
            {"challenge_id": cid_a, "purpose": "CHANGE_PASSWORD", "otp": otp_a},
            format="json",
        )
        assert r_purpose.status_code == 403

        # Verify current email legitimately, then test domain & duplicate rules
        r2 = client_a.post(
            reverse("api_profile_otp_verify"),
            {"challenge_id": cid_a, "purpose": "CHANGE_EMAIL_CURRENT", "otp": otp_a},
            format="json",
        )
        token_a = r2.json()["auth_token"]

        # Student non-@tcetmumbai.in rejected
        r_domain = client_a.post(
            reverse("api_profile_change_email_request_new"),
            {
                "current_challenge_id": cid_a,
                "current_auth_token": token_a,
                "new_email": "personal@gmail.com",
            },
            format="json",
        )
        assert r_domain.status_code == 400

        # Duplicate email rejected
        r_dup = client_a.post(
            reverse("api_profile_change_email_request_new"),
            {
                "current_challenge_id": cid_a,
                "current_auth_token": token_a,
                "new_email": email_b,
            },
            format="json",
        )
        assert r_dup.status_code == 409

        # Cancellation prevents subsequent use
        client_a.post(
            reverse("api_profile_otp_cancel"),
            {"challenge_id": cid_a},
            format="json",
        )
        r_after_cancel = client_a.post(
            reverse("api_profile_change_email_request_new"),
            {
                "current_challenge_id": cid_a,
                "current_auth_token": token_a,
                "new_email": "fresh.a@tcetmumbai.in",
            },
            format="json",
        )
        assert r_after_cancel.status_code == 403

    def test_email_delivery_failure_rolls_back_challenge(self):
        email = "sec.mailfail@tcetmumbai.in"
        pwd = "MailFail-Strong-Password-12345!"
        user = self._create_user(email, pwd, role="system_admin")
        client = APIClient()
        assert client.login(email=email, password=pwd)

        with patch("base.security_service.EmailMultiAlternatives.send", side_effect=RuntimeError("SMTP down")):
            r = client.post(
                reverse("api_profile_verify_password"),
                {"flow": "CHANGE_PASSWORD", "current_password": pwd},
                format="json",
            )
        assert r.status_code == 503
        assert AccountSecurityChallenge.objects.filter(user=user).count() == 0
