from django.urls import path
from . import views
from . import profile_security_views

urlpatterns = [
    # Legacy server-rendered views
    path("login/", views.login, name="login"),
    path("password_reset/", views.password_reset_request, name="password_reset_request"),
    path("password_reset/verify_otp/", views.password_reset_verify_otp, name="password_reset_verify_otp"),
    path("password_reset/confirm/", views.password_reset_confirm, name="password_reset_confirm"),
    path("logout/", views.logout_view, name="logout"),

    # Modern REST API Endpoints (React SPA)
    path("api/password_reset/request/", views.api_password_reset_request, name="api_password_reset_request"),
    path("api/password_reset/resend_otp/", views.api_password_reset_resend_otp, name="api_password_reset_resend_otp"),
    path("api/password_reset/verify_otp/", views.api_password_reset_verify_otp, name="api_password_reset_verify_otp"),
    path("api/password_reset/confirm/", views.api_password_reset_confirm, name="api_password_reset_confirm"),

    # Passkey (WebAuthn / FIDO2) API Endpoints
    path("api/passkey/register/begin/", views.passkey_register_begin, name="passkey_register_begin"),
    path("api/passkey/register/finish/", views.passkey_register_finish, name="passkey_register_finish"),
    path("api/passkey/login/begin/", views.passkey_login_begin, name="passkey_login_begin"),
    path("api/passkey/login/finish/", views.passkey_login_finish, name="passkey_login_finish"),
    path("api/passkey/credentials/", views.passkey_credentials_api, name="passkey_credentials_list"),
    path("api/passkey/credentials/<uuid:pk>/", views.passkey_credentials_api, name="passkey_credentials_detail"),

    # Account Security (Profile OTP-verified Change Email & Change Password)
    path("api/profile/verify-password/", profile_security_views.ProfileVerifyPasswordAndSendOTPView.as_view(), name="api_profile_verify_password"),
    path("api/profile/otp/verify/", profile_security_views.ProfileVerifyOTPView.as_view(), name="api_profile_otp_verify"),
    path("api/profile/otp/resend/", profile_security_views.ProfileResendOTPView.as_view(), name="api_profile_otp_resend"),
    path("api/profile/otp/cancel/", profile_security_views.ProfileCancelChallengeView.as_view(), name="api_profile_otp_cancel"),
    path("api/profile/change-email/request-new/", profile_security_views.ProfileChangeEmailRequestNewView.as_view(), name="api_profile_change_email_request_new"),
    path("api/profile/change-email/confirm/", profile_security_views.ProfileChangeEmailConfirmView.as_view(), name="api_profile_change_email_confirm"),
    path("api/profile/change-password/confirm/", profile_security_views.ProfileChangePasswordConfirmView.as_view(), name="api_profile_change_password_confirm"),
]
