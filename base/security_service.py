"""Shared account security services for OTP-verified email and password changes."""

import hashlib
import hmac
import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import EmailMultiAlternatives
from django.core.validators import validate_email
from django.db import transaction
from django.template.loader import render_to_string
from django.utils import timezone

from base.audit import log_security_event
from base.models import AccountSecurityChallenge, SecurityAuditLog, User
from base.ratelimit import client_ip

logger = logging.getLogger("security.audit")

OTP_LENGTH = 6
OTP_TTL_SECONDS = getattr(settings, "ACCOUNT_OTP_TTL_SECONDS", 300)
OTP_RESEND_COOLDOWN_SECONDS = getattr(
    settings, "ACCOUNT_OTP_RESEND_COOLDOWN_SECONDS", 60
)
OTP_MAX_ATTEMPTS = getattr(settings, "ACCOUNT_OTP_MAX_ATTEMPTS", 5)
OTP_MAX_REQUESTS_PER_WINDOW = getattr(
    settings, "ACCOUNT_OTP_MAX_REQUESTS_PER_WINDOW", 5
)
OTP_IP_MAX_REQUESTS_PER_WINDOW = getattr(
    settings, "ACCOUNT_OTP_IP_MAX_REQUESTS_PER_WINDOW", 15
)
OTP_RATE_WINDOW_SECONDS = getattr(
    settings, "ACCOUNT_OTP_RATE_WINDOW_SECONDS", 900
)
AUTH_TOKEN_TTL_SECONDS = getattr(settings, "ACCOUNT_AUTH_TOKEN_TTL_SECONDS", 300)
RECENT_PASSWORD_AUTH_TTL_SECONDS = getattr(
    settings, "ACCOUNT_RECENT_PASSWORD_AUTH_TTL_SECONDS", 600
)
MIN_PASSWORD_LENGTH = 15

PURPOSE_LABELS = {
    AccountSecurityChallenge.PURPOSE_CHANGE_EMAIL_CURRENT: "verify your current email address for an email change",
    AccountSecurityChallenge.PURPOSE_CHANGE_EMAIL_NEW: "verify your new email address",
    AccountSecurityChallenge.PURPOSE_CHANGE_PASSWORD: "verify your identity to change your password",
}

RECENT_AUTH_SESSION_KEY = "_acct_sec_recent_pwd_auth"


class SecurityFlowError(Exception):
    def __init__(self, message: str, status_code: int = 400, code: str = "error", extra: dict | None = None):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code
        self.extra = extra or {}


def _otp_secret_bytes() -> bytes:
    secret = getattr(settings, "OTP_HMAC_SECRET", None) or settings.SECRET_KEY
    return str(secret).encode("utf-8")


def mask_email(email: str) -> str:
    email = (email or "").strip()
    if "@" not in email:
        return "***"
    local, domain = email.split("@", 1)
    if len(local) <= 2:
        masked_local = local[0] + "*" * max(1, len(local) - 1) if local else "*"
    else:
        masked_local = local[:2] + "*" * min(5, len(local) - 3) + local[-1]
    return f"{masked_local}@{domain}"


def ensure_session_key(request) -> str:
    if not request.session.session_key:
        request.session.save()
    return request.session.session_key or ""


def hash_session_key(session_key: str) -> str:
    return hmac.new(
        _otp_secret_bytes(),
        f"session:{session_key}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def hash_otp(raw_otp: str, challenge_id: str, purpose: str, target_email: str) -> str:
    msg = f"otp:{challenge_id}:{purpose}:{target_email.lower()}:{raw_otp}".encode("utf-8")
    return hmac.new(_otp_secret_bytes(), msg, hashlib.sha256).hexdigest()


def hash_auth_token(raw_token: str, challenge_id: str, purpose: str) -> str:
    msg = f"auth:{challenge_id}:{purpose}:{raw_token}".encode("utf-8")
    return hmac.new(_otp_secret_bytes(), msg, hashlib.sha256).hexdigest()


def record_audit(
    event_type: str,
    *,
    request=None,
    user=None,
    status: str = "SUCCESS",
    details: dict | None = None,
):
    safe_details = dict(details or {})
    for forbidden in ("otp", "password", "current_password", "new_password", "token", "auth_token", "secret"):
        safe_details.pop(forbidden, None)

    ip = client_ip(request) if request else None
    SecurityAuditLog.objects.create(
        user=user if getattr(user, "pk", None) else None,
        actor_email=getattr(user, "email", "") if user else "",
        event_type=event_type,
        status=status,
        ip_address=ip,
        details=safe_details,
    )
    log_security_event(
        event_type,
        request=request,
        user=user,
        status=status,
        details=safe_details,
    )


def mark_recent_password_verified(request, user: User):
    ensure_session_key(request)
    request.session[RECENT_AUTH_SESSION_KEY] = {
        "user_id": str(user.id),
        "verified_at": timezone.now().timestamp(),
    }
    request.session.modified = True


def require_recent_password_verified(request, user: User):
    data = request.session.get(RECENT_AUTH_SESSION_KEY)
    if not isinstance(data, dict):
        raise SecurityFlowError(
            "Current password verification is required before continuing.",
            status_code=403,
            code="password_reauth_required",
        )
    if data.get("user_id") != str(user.id):
        raise SecurityFlowError(
            "Session identity mismatch. Please re-verify your password.",
            status_code=403,
            code="password_reauth_required",
        )
    verified_at = float(data.get("verified_at") or 0)
    if timezone.now().timestamp() - verified_at > RECENT_PASSWORD_AUTH_TTL_SECONDS:
        raise SecurityFlowError(
            "Password verification has expired. Please verify your current password again.",
            status_code=403,
            code="password_reauth_expired",
        )


def _check_rate_limits(request, user: User, purpose: str):
    now = timezone.now()
    window_start = now - timedelta(seconds=OTP_RATE_WINDOW_SECONDS)
    ip = client_ip(request) if request else "0.0.0.0"

    recent_account_requests = AccountSecurityChallenge.objects.filter(
        user=user,
        created_at__gte=window_start,
    ).count()
    if recent_account_requests >= OTP_MAX_REQUESTS_PER_WINDOW:
        record_audit(
            "OTP_RATE_LIMIT_ACCOUNT",
            request=request,
            user=user,
            status="FAILURE",
            details={"purpose": purpose},
        )
        raise SecurityFlowError(
            "Too many OTP requests for this account. Please wait 15 minutes before trying again.",
            status_code=429,
            code="rate_limited",
        )

    ip_key = f"acct_sec_ip_rl:{ip}"
    ip_count = cache.get(ip_key, 0)
    if ip_count >= OTP_IP_MAX_REQUESTS_PER_WINDOW:
        record_audit(
            "OTP_RATE_LIMIT_IP",
            request=request,
            user=user,
            status="FAILURE",
            details={"purpose": purpose},
        )
        raise SecurityFlowError(
            "Too many verification requests from this network. Please try again later.",
            status_code=429,
            code="ip_rate_limited",
        )
    cache.set(ip_key, ip_count + 1, timeout=OTP_RATE_WINDOW_SECONDS)


def _assert_email_ready():
    backend = getattr(settings, "EMAIL_BACKEND", "")
    if backend == "django.core.mail.backends.smtp.EmailBackend":
        if not getattr(settings, "EMAIL_HOST_USER", None) or not getattr(
            settings, "EMAIL_HOST_PASSWORD", None
        ):
            raise RuntimeError("SMTP credentials (EMAIL_USERNAME / EMAIL_PASSWORD) are not configured.")


def _send_otp_email(user: User, target_email: str, purpose: str, raw_otp: str):
    _assert_email_ready()
    purpose_label = PURPOSE_LABELS.get(purpose, "verify your account action")
    validity_minutes = max(1, OTP_TTL_SECONDS // 60)
    context = {
        "full_name": user.full_name,
        "purpose_label": purpose_label,
        "otp": raw_otp,
        "validity_minutes": validity_minutes,
    }
    html_body = render_to_string("emails/security_otp.html", context)
    text_body = render_to_string("emails/security_otp.txt", context)
    subject = "TCET T&P Portal — Account Security Verification Code"
    from_email = getattr(settings, "DEFAULT_FROM_EMAIL", None) or getattr(
        settings, "EMAIL_HOST_USER", "TNP Portal <noreply@tcettnp.in>"
    )
    msg = EmailMultiAlternatives(
        subject=subject,
        body=text_body,
        from_email=from_email,
        to=[target_email],
    )
    msg.attach_alternative(html_body, "text/html")
    msg.send(fail_silently=False)


def send_security_notification_email(user: User, recipients: list[str], subject: str, message_body: str):
    _assert_email_ready()
    context = {
        "full_name": user.full_name,
        "message_body": message_body,
    }
    html_body = render_to_string("emails/security_notice.html", context)
    text_body = render_to_string("emails/security_notice.txt", context)
    from_email = getattr(settings, "DEFAULT_FROM_EMAIL", None) or getattr(
        settings, "EMAIL_HOST_USER", "TNP Portal <noreply@tcettnp.in>"
    )
    for recipient in recipients:
        if not recipient:
            continue
        msg = EmailMultiAlternatives(
            subject=subject,
            body=text_body,
            from_email=from_email,
            to=[recipient],
        )
        msg.attach_alternative(html_body, "text/html")
        msg.send(fail_silently=False)


def create_and_send_otp_challenge(
    request,
    user: User,
    purpose: str,
    target_email: str,
    *,
    is_resend: bool = False,
) -> AccountSecurityChallenge:
    target_email = (target_email or "").strip().lower()
    session_key = ensure_session_key(request)
    sess_hash = hash_session_key(session_key)
    ip = client_ip(request) if request else None
    now = timezone.now()

    _check_rate_limits(request, user, purpose)

    with transaction.atomic():
        prior_qs = AccountSecurityChallenge.objects.select_for_update().filter(
            user=user,
            purpose=purpose,
            is_consumed=False,
            is_cancelled=False,
        ).order_by("-created_at")
        latest_prior = prior_qs.first()

        carry_attempts = 0
        next_resend_count = 0

        if latest_prior and latest_prior.target_email.lower() == target_email:
            elapsed = (now - latest_prior.last_sent_at).total_seconds()
            if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
                wait_sec = int(OTP_RESEND_COOLDOWN_SECONDS - elapsed) + 1
                raise SecurityFlowError(
                    f"Please wait {wait_sec} seconds before requesting another OTP.",
                    status_code=429,
                    code="resend_cooldown",
                    extra={"retry_after_seconds": wait_sec},
                )
            if not latest_prior.is_verified:
                carry_attempts = latest_prior.attempts_count
                next_resend_count = latest_prior.resend_count + 1
                if carry_attempts >= OTP_MAX_ATTEMPTS:
                    latest_prior.is_consumed = True
                    latest_prior.save(update_fields=["is_consumed"])
                    raise SecurityFlowError(
                        "Maximum verification attempts exceeded for this challenge. Please restart the verification flow.",
                        status_code=429,
                        code="max_attempts_exceeded",
                    )

        # Invalidate previous unconsumed challenges for the same user & purpose
        prior_qs.update(is_consumed=True)

        challenge = AccountSecurityChallenge(
            user=user,
            session_key_hash=sess_hash,
            purpose=purpose,
            target_email=target_email,
            otp_hmac="",
            attempts_count=carry_attempts,
            resend_count=next_resend_count,
            last_sent_at=now,
            expires_at=now + timedelta(seconds=OTP_TTL_SECONDS),
            ip_address=ip,
        )
        raw_otp = f"{secrets.randbelow(10 ** OTP_LENGTH):0{OTP_LENGTH}d}"
        challenge.otp_hmac = hash_otp(raw_otp, str(challenge.id), purpose, target_email)
        challenge.save()

        try:
            _send_otp_email(user, target_email, purpose, raw_otp)
        except Exception as exc:
            # Roll back transaction so no active challenge exists when email fails
            logger.error("Failed to dispatch security OTP email: %s", type(exc).__name__)
            raise SecurityFlowError(
                "Unable to send verification email at this time. Please check email configuration and try again.",
                status_code=503,
                code="email_delivery_failed",
            ) from exc

    record_audit(
        f"{purpose}_OTP_{'RESENT' if is_resend else 'SENT'}",
        request=request,
        user=user,
        status="SUCCESS",
        details={"challenge_id": str(challenge.id), "masked_email": mask_email(target_email)},
    )
    return challenge


def verify_otp_challenge(
    request,
    user: User,
    challenge_id: str,
    purpose: str,
    raw_otp: str,
) -> tuple[AccountSecurityChallenge, str]:
    raw_otp = (raw_otp or "").strip()
    if not raw_otp.isdigit() or len(raw_otp) != OTP_LENGTH:
        raise SecurityFlowError(
            "Please enter a valid 6-digit OTP.",
            status_code=400,
            code="invalid_otp_format",
        )

    session_key = ensure_session_key(request)
    sess_hash = hash_session_key(session_key)
    now = timezone.now()
    error_to_raise: SecurityFlowError | None = None
    audit_args: tuple | None = None

    with transaction.atomic():
        try:
            challenge = (
                AccountSecurityChallenge.objects.select_for_update()
                .get(id=challenge_id, user=user)
            )
        except (AccountSecurityChallenge.DoesNotExist, ValueError):
            error_to_raise = SecurityFlowError(
                "Verification challenge not found.",
                status_code=404,
                code="challenge_not_found",
            )
            audit_args = (
                "OTP_VERIFICATION_FAILED",
                {"purpose": purpose, "reason": "not_found"},
            )
        else:
            if not hmac.compare_digest(challenge.session_key_hash, sess_hash):
                error_to_raise = SecurityFlowError(
                    "Verification challenge does not belong to this session.",
                    status_code=403,
                    code="session_mismatch",
                )
                audit_args = (
                    "OTP_VERIFICATION_FAILED",
                    {"challenge_id": str(challenge.id), "reason": "session_mismatch"},
                )
            elif challenge.purpose != purpose:
                error_to_raise = SecurityFlowError(
                    "OTP cannot be used for a different operation.",
                    status_code=403,
                    code="purpose_mismatch",
                )
                audit_args = (
                    "OTP_VERIFICATION_FAILED",
                    {"challenge_id": str(challenge.id), "reason": "purpose_mismatch"},
                )
            elif challenge.is_cancelled or challenge.is_consumed or challenge.is_verified:
                error_to_raise = SecurityFlowError(
                    "This verification challenge has already been used or cancelled.",
                    status_code=400,
                    code="challenge_consumed",
                )
            elif now >= challenge.expires_at:
                challenge.is_consumed = True
                challenge.save(update_fields=["is_consumed"])
                error_to_raise = SecurityFlowError(
                    "This OTP has expired. Please request a new verification code.",
                    status_code=400,
                    code="otp_expired",
                )
                audit_args = (
                    "OTP_CHALLENGE_EXPIRED",
                    {"challenge_id": str(challenge.id), "purpose": purpose},
                )
            elif challenge.attempts_count >= OTP_MAX_ATTEMPTS:
                challenge.is_consumed = True
                challenge.save(update_fields=["is_consumed"])
                error_to_raise = SecurityFlowError(
                    "Maximum verification attempts exceeded. Please request a new OTP.",
                    status_code=429,
                    code="max_attempts_exceeded",
                )
            else:
                challenge.attempts_count += 1
                expected_hmac = hash_otp(raw_otp, str(challenge.id), purpose, challenge.target_email)

                if not hmac.compare_digest(expected_hmac, challenge.otp_hmac):
                    update_fields = ["attempts_count"]
                    if challenge.attempts_count >= OTP_MAX_ATTEMPTS:
                        challenge.is_consumed = True
                        update_fields.append("is_consumed")
                    challenge.save(update_fields=update_fields)
                    remaining = max(0, OTP_MAX_ATTEMPTS - challenge.attempts_count)
                    error_to_raise = SecurityFlowError(
                        f"Invalid OTP. {remaining} attempt(s) remaining."
                        if remaining > 0
                        else "Maximum verification attempts exceeded. Please request a new OTP.",
                        status_code=400 if remaining > 0 else 429,
                        code="invalid_otp" if remaining > 0 else "max_attempts_exceeded",
                    )
                    audit_args = (
                        "OTP_VERIFICATION_FAILED",
                        {
                            "challenge_id": str(challenge.id),
                            "purpose": purpose,
                            "attempts_count": challenge.attempts_count,
                        },
                    )
                else:
                    raw_auth_token = secrets.token_urlsafe(32)
                    challenge.is_verified = True
                    challenge.verified_at = now
                    challenge.auth_token_hmac = hash_auth_token(
                        raw_auth_token, str(challenge.id), purpose
                    )
                    challenge.auth_token_expires_at = now + timedelta(seconds=AUTH_TOKEN_TTL_SECONDS)
                    challenge.save(
                        update_fields=[
                            "attempts_count",
                            "is_verified",
                            "verified_at",
                            "auth_token_hmac",
                            "auth_token_expires_at",
                        ]
                    )

    if error_to_raise is not None:
        if audit_args is not None:
            record_audit(
                audit_args[0],
                request=request,
                user=user,
                status="FAILURE",
                details=audit_args[1],
            )
        raise error_to_raise

    record_audit(
        "OTP_VERIFICATION_SUCCESS",
        request=request,
        user=user,
        status="SUCCESS",
        details={"challenge_id": str(challenge.id), "purpose": purpose},
    )
    return challenge, raw_auth_token


def consume_verified_challenge(
    request,
    user: User,
    challenge_id: str,
    purpose: str,
    raw_auth_token: str,
    *,
    expected_email: str | None = None,
) -> AccountSecurityChallenge:
    """Validate and atomically consume a verified challenge inside an open transaction."""
    session_key = ensure_session_key(request)
    sess_hash = hash_session_key(session_key)
    now = timezone.now()

    if not challenge_id or not raw_auth_token:
        raise SecurityFlowError(
            "Verification authorisation token is required.",
            status_code=403,
            code="verification_required",
        )

    try:
        challenge = (
            AccountSecurityChallenge.objects.select_for_update()
            .get(id=challenge_id, user=user)
        )
    except (AccountSecurityChallenge.DoesNotExist, ValueError):
        raise SecurityFlowError(
            "Verification challenge not found.",
            status_code=403,
            code="verification_invalid",
        )

    if (
        not hmac.compare_digest(challenge.session_key_hash, sess_hash)
        or challenge.purpose != purpose
        or not challenge.is_verified
        or challenge.is_consumed
        or challenge.is_cancelled
    ):
        raise SecurityFlowError(
            "Verification step is invalid, incomplete, or already consumed.",
            status_code=403,
            code="verification_invalid",
        )

    if not challenge.auth_token_expires_at or now >= challenge.auth_token_expires_at:
        challenge.is_consumed = True
        challenge.save(update_fields=["is_consumed"])
        raise SecurityFlowError(
            "Verification authorisation has expired. Please verify again.",
            status_code=403,
            code="verification_expired",
        )

    expected_token_hmac = hash_auth_token(raw_auth_token, str(challenge.id), purpose)
    if not challenge.auth_token_hmac or not hmac.compare_digest(
        expected_token_hmac, challenge.auth_token_hmac
    ):
        raise SecurityFlowError(
            "Invalid verification authorisation token.",
            status_code=403,
            code="verification_invalid",
        )

    if expected_email is not None and challenge.target_email.lower() != expected_email.strip().lower():
        raise SecurityFlowError(
            "Email address does not match the verified OTP challenge.",
            status_code=403,
            code="email_mismatch",
        )

    challenge.is_consumed = True
    challenge.save(update_fields=["is_consumed"])
    return challenge


def validate_new_email(user: User, raw_email: str) -> str:
    email = (raw_email or "").strip().lower()
    if not email:
        raise SecurityFlowError("New email address is required.", status_code=400)
    try:
        validate_email(email)
    except DjangoValidationError:
        raise SecurityFlowError("Please enter a valid email address.", status_code=400)

    if email == (user.email or "").strip().lower():
        raise SecurityFlowError(
            "New email address must be different from your current registered email.",
            status_code=400,
        )

    if user.role == "student" and not email.endswith("@tcetmumbai.in"):
        raise SecurityFlowError(
            "Student accounts must use an institutional @tcetmumbai.in email address.",
            status_code=400,
        )

    if User.objects.filter(email__iexact=email).exclude(pk=user.pk).exists():
        raise SecurityFlowError(
            "This email address is already registered to another account.",
            status_code=409,
        )
    return email


def validate_new_password_strength(user: User, new_password: str, confirm_password: str):
    if not new_password or not confirm_password:
        raise SecurityFlowError(
            "Both New Password and Confirm Password are required.", status_code=400
        )
    if new_password != confirm_password:
        raise SecurityFlowError("Passwords do not match.", status_code=400)
    if len(new_password) < MIN_PASSWORD_LENGTH:
        raise SecurityFlowError(
            f"Password must be at least {MIN_PASSWORD_LENGTH} characters long.",
            status_code=400,
        )
    if user.check_password(new_password):
        raise SecurityFlowError(
            "New password cannot be the same as your current password.",
            status_code=400,
        )
    try:
        validate_password(new_password, user=user)
    except DjangoValidationError as exc:
        raise SecurityFlowError(" ".join(exc.messages), status_code=400)


def invalidate_all_user_sessions(user: User) -> int:
    """Revoke every active Django session belonging to `user`."""
    target_uid = str(user.id)
    revoked = 0
    for session in Session.objects.filter(expire_date__gte=timezone.now()):
        try:
            data = session.get_decoded()
        except Exception:
            continue
        if str(data.get("_auth_user_id", "")) == target_uid:
            session.delete()
            revoked += 1
    return revoked
