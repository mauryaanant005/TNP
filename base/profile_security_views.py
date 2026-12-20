"""API Views for OTP-verified Change Email and Change Password flows."""

from django.conf import settings
from django.contrib.auth import logout as django_logout
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from base.models import AccountSecurityChallenge, User
from base.security_service import (
    AUTH_TOKEN_TTL_SECONDS,
    OTP_RESEND_COOLDOWN_SECONDS,
    OTP_TTL_SECONDS,
    SecurityFlowError,
    consume_verified_challenge,
    create_and_send_otp_challenge,
    invalidate_all_user_sessions,
    mark_recent_password_verified,
    mask_email,
    record_audit,
    require_recent_password_verified,
    send_security_notification_email,
    validate_new_email,
    validate_new_password_strength,
    verify_otp_challenge,
)


def _error_response(exc: SecurityFlowError) -> Response:
    payload = {"error": exc.message, "code": exc.code}
    payload.update(exc.extra)
    return Response(payload, status=exc.status_code)


def _clear_auth_cookies(response: Response) -> Response:
    domain = getattr(settings, "SESSION_COOKIE_DOMAIN", None)
    samesite = getattr(settings, "SESSION_COOKIE_SAMESITE", "Lax")
    response.delete_cookie("is_logged_in", domain=domain, samesite=samesite)
    response.delete_cookie(settings.SESSION_COOKIE_NAME, domain=domain, samesite=samesite)
    return response


class ProfileVerifyPasswordAndSendOTPView(APIView):
    """
    Step 1 (+ Step 2 OTP dispatch):
    Verify the authenticated user's current password, record recent auth in
    the server session, and send the initial 6-digit OTP to the current email.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user
        current_password = request.data.get("current_password") or ""
        flow = (request.data.get("flow") or "").strip().upper()

        if flow not in ("CHANGE_EMAIL", "CHANGE_PASSWORD"):
            return Response(
                {"error": "Invalid verification flow."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not current_password or not user.check_password(current_password):
            record_audit(
                f"{flow}_PASSWORD_VERIFY_FAILED",
                request=request,
                user=user,
                status="FAILURE",
            )
            return Response(
                {"error": "Current password is incorrect."},
                status=status.HTTP_403_FORBIDDEN,
            )

        mark_recent_password_verified(request, user)
        record_audit(
            f"{flow}_REQUESTED",
            request=request,
            user=user,
            status="SUCCESS",
        )

        purpose = (
            AccountSecurityChallenge.PURPOSE_CHANGE_EMAIL_CURRENT
            if flow == "CHANGE_EMAIL"
            else AccountSecurityChallenge.PURPOSE_CHANGE_PASSWORD
        )

        try:
            challenge = create_and_send_otp_challenge(
                request, user, purpose, user.email
            )
        except SecurityFlowError as exc:
            return _error_response(exc)

        return Response(
            {
                "challenge_id": str(challenge.id),
                "purpose": purpose,
                "masked_email": mask_email(user.email),
                "expires_in_seconds": OTP_TTL_SECONDS,
                "cooldown_seconds": OTP_RESEND_COOLDOWN_SECONDS,
            },
            status=status.HTTP_200_OK,
        )


class ProfileVerifyOTPView(APIView):
    """Verify a 6-digit OTP for CHANGE_EMAIL_CURRENT, CHANGE_EMAIL_NEW, or CHANGE_PASSWORD."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        challenge_id = str(request.data.get("challenge_id") or "").strip()
        purpose = str(request.data.get("purpose") or "").strip()
        otp = str(request.data.get("otp") or "").strip()

        if purpose not in (
            AccountSecurityChallenge.PURPOSE_CHANGE_EMAIL_CURRENT,
            AccountSecurityChallenge.PURPOSE_CHANGE_EMAIL_NEW,
            AccountSecurityChallenge.PURPOSE_CHANGE_PASSWORD,
        ):
            return Response(
                {"error": "Invalid verification purpose."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            require_recent_password_verified(request, request.user)
            challenge, auth_token = verify_otp_challenge(
                request, request.user, challenge_id, purpose, otp
            )
        except SecurityFlowError as exc:
            return _error_response(exc)

        return Response(
            {
                "verified": True,
                "challenge_id": str(challenge.id),
                "purpose": purpose,
                "auth_token": auth_token,
                "expires_in_seconds": AUTH_TOKEN_TTL_SECONDS,
            },
            status=status.HTTP_200_OK,
        )


class ProfileResendOTPView(APIView):
    """Resend an OTP for an active unconsumed challenge (enforces 60s cooldown & cumulative attempts)."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        challenge_id = str(request.data.get("challenge_id") or "").strip()
        purpose = str(request.data.get("purpose") or "").strip()

        try:
            require_recent_password_verified(request, request.user)
            existing = AccountSecurityChallenge.objects.get(
                id=challenge_id,
                user=request.user,
                purpose=purpose,
            )
        except (AccountSecurityChallenge.DoesNotExist, ValueError):
            return Response(
                {"error": "Verification challenge not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        except SecurityFlowError as exc:
            return _error_response(exc)

        if existing.is_cancelled or existing.is_consumed or existing.is_verified:
            return Response(
                {"error": "This verification challenge can no longer be resent."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            new_challenge = create_and_send_otp_challenge(
                request,
                request.user,
                purpose,
                existing.target_email,
                is_resend=True,
            )
        except SecurityFlowError as exc:
            return _error_response(exc)

        return Response(
            {
                "challenge_id": str(new_challenge.id),
                "purpose": purpose,
                "masked_email": mask_email(new_challenge.target_email),
                "expires_in_seconds": OTP_TTL_SECONDS,
                "cooldown_seconds": OTP_RESEND_COOLDOWN_SECONDS,
            },
            status=status.HTTP_200_OK,
        )


class ProfileCancelChallengeView(APIView):
    """Cancel an in-progress verification challenge."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        challenge_id = str(request.data.get("challenge_id") or "").strip()
        if challenge_id:
            AccountSecurityChallenge.objects.filter(
                id=challenge_id,
                user=request.user,
                is_consumed=False,
            ).update(is_cancelled=True, is_consumed=True)
            record_audit(
                "SECURITY_CHALLENGE_CANCELLED",
                request=request,
                user=request.user,
                status="SUCCESS",
                details={"challenge_id": challenge_id},
            )
        return Response({"cancelled": True}, status=status.HTTP_200_OK)


class ProfileChangeEmailRequestNewView(APIView):
    """
    Step 3 & 4 of Change Email:
    Validate the verified current-email challenge (without consuming it yet),
    validate the proposed new email, and send a separate OTP to the new email.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user
        current_challenge_id = str(request.data.get("current_challenge_id") or "").strip()
        current_auth_token = str(request.data.get("current_auth_token") or "").strip()
        raw_new_email = request.data.get("new_email") or ""

        try:
            require_recent_password_verified(request, user)
            # Validate current-email authorization is still valid (do not consume until Step 5)
            current_ch = AccountSecurityChallenge.objects.filter(
                id=current_challenge_id,
                user=user,
                purpose=AccountSecurityChallenge.PURPOSE_CHANGE_EMAIL_CURRENT,
                is_verified=True,
                is_consumed=False,
                is_cancelled=False,
            ).first()
            if (
                not current_ch
                or not current_ch.auth_token_expires_at
                or timezone.now() >= current_ch.auth_token_expires_at
            ):
                raise SecurityFlowError(
                    "Current email verification has expired or is invalid. Please restart.",
                    status_code=403,
                    code="verification_required",
                )
            from base.security_service import hash_auth_token
            import hmac

            expected = hash_auth_token(
                current_auth_token,
                str(current_ch.id),
                AccountSecurityChallenge.PURPOSE_CHANGE_EMAIL_CURRENT,
            )
            if not current_ch.auth_token_hmac or not hmac.compare_digest(
                expected, current_ch.auth_token_hmac
            ):
                raise SecurityFlowError(
                    "Invalid current email verification token.",
                    status_code=403,
                    code="verification_invalid",
                )

            new_email = validate_new_email(user, raw_new_email)
            new_challenge = create_and_send_otp_challenge(
                request,
                user,
                AccountSecurityChallenge.PURPOSE_CHANGE_EMAIL_NEW,
                new_email,
            )
        except SecurityFlowError as exc:
            return _error_response(exc)

        return Response(
            {
                "challenge_id": str(new_challenge.id),
                "purpose": AccountSecurityChallenge.PURPOSE_CHANGE_EMAIL_NEW,
                "masked_email": mask_email(new_email),
                "expires_in_seconds": OTP_TTL_SECONDS,
                "cooldown_seconds": OTP_RESEND_COOLDOWN_SECONDS,
            },
            status=status.HTTP_200_OK,
        )


class ProfileChangeEmailConfirmView(APIView):
    """
    Step 5 of Change Email:
    Atomically verify & consume BOTH challenges, update email, notify both old
    and new addresses, revoke all sessions, and clear auth cookies.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        current_challenge_id = str(request.data.get("current_challenge_id") or "").strip()
        current_auth_token = str(request.data.get("current_auth_token") or "").strip()
        new_challenge_id = str(request.data.get("new_challenge_id") or "").strip()
        new_auth_token = str(request.data.get("new_auth_token") or "").strip()
        raw_new_email = request.data.get("new_email") or ""

        try:
            require_recent_password_verified(request, request.user)
            with transaction.atomic():
                user = User.objects.select_for_update().get(pk=request.user.pk)
                old_email = user.email
                new_email = validate_new_email(user, raw_new_email)

                consume_verified_challenge(
                    request,
                    user,
                    current_challenge_id,
                    AccountSecurityChallenge.PURPOSE_CHANGE_EMAIL_CURRENT,
                    current_auth_token,
                    expected_email=old_email,
                )
                consume_verified_challenge(
                    request,
                    user,
                    new_challenge_id,
                    AccountSecurityChallenge.PURPOSE_CHANGE_EMAIL_NEW,
                    new_auth_token,
                    expected_email=new_email,
                )

                user.email = new_email
                user.save(update_fields=["email"])

                # Consume any remaining open email challenges for this user
                AccountSecurityChallenge.objects.filter(
                    user=user, is_consumed=False
                ).update(is_consumed=True)

            revoked_count = invalidate_all_user_sessions(user)
            django_logout(request)
            notification_sent = True
            try:
                send_security_notification_email(
                    user,
                    [old_email, new_email],
                    "TCET T&P Portal — Registered Email Address Changed",
                    f"Your registered email address was changed from {old_email} to {new_email}.",
                )
            except Exception as exc:
                notification_sent = False
                record_audit(
                    "EMAIL_CHANGE_NOTIFICATION_FAILED",
                    request=request,
                    user=user,
                    status="FAILURE",
                    details={"error_type": type(exc).__name__},
                )

            record_audit(
                "EMAIL_CHANGE_SUCCESS",
                request=request,
                user=user,
                status="SUCCESS",
                details={
                    "old_email_masked": mask_email(old_email),
                    "new_email_masked": mask_email(new_email),
                    "sessions_revoked": revoked_count,
                },
            )
            record_audit(
                "SESSION_REVOCATION",
                request=request,
                user=user,
                status="SUCCESS",
                details={"reason": "email_change", "sessions_revoked": revoked_count},
            )
        except SecurityFlowError as exc:
            return _error_response(exc)

        resp = Response(
            {
                "success": True,
                "message": "Email address updated successfully. Please log in with your new email.",
                "requires_relogin": True,
                "notification_sent": notification_sent,
            },
            status=status.HTTP_200_OK,
        )
        return _clear_auth_cookies(resp)


class ProfileChangePasswordConfirmView(APIView):
    """
    Final step of Change Password:
    Atomically verify & consume CHANGE_PASSWORD challenge, validate strong
    password (>= 15 chars, Argon2id), update password, revoke all sessions,
    send confirmation email, and clear auth cookies.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        challenge_id = str(request.data.get("challenge_id") or "").strip()
        auth_token = str(request.data.get("auth_token") or "").strip()
        new_password = request.data.get("new_password") or ""
        confirm_password = request.data.get("confirm_password") or ""

        try:
            require_recent_password_verified(request, request.user)
            with transaction.atomic():
                user = User.objects.select_for_update().get(pk=request.user.pk)
                validate_new_password_strength(user, new_password, confirm_password)
                consume_verified_challenge(
                    request,
                    user,
                    challenge_id,
                    AccountSecurityChallenge.PURPOSE_CHANGE_PASSWORD,
                    auth_token,
                    expected_email=user.email,
                )
                user.set_password(new_password)
                user.save(update_fields=["password"])

                AccountSecurityChallenge.objects.filter(
                    user=user, is_consumed=False
                ).update(is_consumed=True)

            revoked_count = invalidate_all_user_sessions(user)
            django_logout(request)
            notification_sent = True
            try:
                send_security_notification_email(
                    user,
                    [user.email],
                    "TCET T&P Portal — Password Changed",
                    "Your TCET T&P account password was changed successfully.",
                )
            except Exception as exc:
                notification_sent = False
                record_audit(
                    "PASSWORD_CHANGE_NOTIFICATION_FAILED",
                    request=request,
                    user=user,
                    status="FAILURE",
                    details={"error_type": type(exc).__name__},
                )

            record_audit(
                "PASSWORD_CHANGE_SUCCESS",
                request=request,
                user=user,
                status="SUCCESS",
                details={"sessions_revoked": revoked_count},
            )
            record_audit(
                "SESSION_REVOCATION",
                request=request,
                user=user,
                status="SUCCESS",
                details={"reason": "password_change", "sessions_revoked": revoked_count},
            )
        except SecurityFlowError as exc:
            return _error_response(exc)

        resp = Response(
            {
                "success": True,
                "message": "Password changed successfully. Please log in with your new password.",
                "requires_relogin": True,
                "notification_sent": notification_sent,
            },
            status=status.HTTP_200_OK,
        )
        return _clear_auth_cookies(resp)
