"""URL routes for Authentication & Session Management (Doc 07 §5, Doc 08 §4)."""

from django.urls import path

from apps.accounts.views_auth import (
    LoginView,
    LogoutView,
    PasswordChangeView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    ProfileSelfView,
    RefreshView,
    RevokeAllSessionsView,
    SessionDetailView,
    SessionListView,
    StaffPasswordRequestView,
    TenantContextView,
    TotpDisableView,
    TotpEnrollConfirmView,
    TotpEnrollView,
    TotpVerifyView,
)
from apps.accounts.views_enrollment import (
    EnrollmentCompleteView,
    EnrollmentRedeemCodeView,
    EnrollmentRedeemLinkView,
    EnrollmentRequestNewView,
    EnrollmentSetPasswordView,
    EnrollmentTotpConfirmView,
    EnrollmentTotpEnrollView,
)

urlpatterns = [
    # Login & Token endpoints
    path("tenant", TenantContextView.as_view(), name="auth-tenant"),
    path("tenant/", TenantContextView.as_view(), name="auth-tenant-slash"),
    path("login", LoginView.as_view(), name="auth-login"),
    path("login/", LoginView.as_view(), name="auth-login-slash"),
    path("refresh", RefreshView.as_view(), name="auth-refresh"),
    path("refresh/", RefreshView.as_view(), name="auth-refresh-slash"),
    path("logout", LogoutView.as_view(), name="auth-logout"),
    path("logout/", LogoutView.as_view(), name="auth-logout-slash"),
    # TOTP MFA (Doc 08 §4.4, §17 A-25)
    path("totp/enroll", TotpEnrollView.as_view(), name="auth-totp-enroll"),
    path("totp/enroll/", TotpEnrollView.as_view(), name="auth-totp-enroll-slash"),
    path(
        "totp/enroll/confirm",
        TotpEnrollConfirmView.as_view(),
        name="auth-totp-enroll-confirm",
    ),
    path(
        "totp/enroll/confirm/",
        TotpEnrollConfirmView.as_view(),
        name="auth-totp-enroll-confirm-slash",
    ),
    path("totp/disable", TotpDisableView.as_view(), name="auth-totp-disable"),
    path(
        "totp/disable/",
        TotpDisableView.as_view(),
        name="auth-totp-disable-slash",
    ),
    path("totp/verify", TotpVerifyView.as_view(), name="auth-totp-verify"),
    path("totp/verify/", TotpVerifyView.as_view(), name="auth-totp-verify-slash"),
    # Session management
    path("sessions", SessionListView.as_view(), name="auth-sessions-list"),
    path("sessions/", SessionListView.as_view(), name="auth-sessions-list-slash"),
    path(
        "sessions/revoke-all",
        RevokeAllSessionsView.as_view(),
        name="auth-sessions-revoke-all",
    ),
    path(
        "sessions/revoke-all/",
        RevokeAllSessionsView.as_view(),
        name="auth-sessions-revoke-all-slash",
    ),
    path(
        "sessions/<uuid:session_id>",
        SessionDetailView.as_view(),
        name="auth-session-detail",
    ),
    path(
        "sessions/<uuid:session_id>/",
        SessionDetailView.as_view(),
        name="auth-session-detail-slash",
    ),
    # Password change
    path(
        "password/change",
        PasswordChangeView.as_view(),
        name="auth-password-change",
    ),
    path(
        "password/change/",
        PasswordChangeView.as_view(),
        name="auth-password-change-slash",
    ),
    # Password reset (Doc 08 §4.5, §17 A-26)
    path(
        "password-reset/request",
        PasswordResetRequestView.as_view(),
        name="auth-password-reset-request",
    ),
    path(
        "password-reset/request/",
        PasswordResetRequestView.as_view(),
        name="auth-password-reset-request-slash",
    ),
    # Staff "forgot password" -> Lab Owner notification (no email, no lookup).
    path(
        "password-reset/staff-request",
        StaffPasswordRequestView.as_view(),
        name="auth-password-reset-staff-request",
    ),
    path(
        "password-reset/staff-request/",
        StaffPasswordRequestView.as_view(),
        name="auth-password-reset-staff-request-slash",
    ),
    path(
        "password-reset/confirm",
        PasswordResetConfirmView.as_view(),
        name="auth-password-reset-confirm",
    ),
    path(
        "password-reset/confirm/",
        PasswordResetConfirmView.as_view(),
        name="auth-password-reset-confirm-slash",
    ),
    path("me", ProfileSelfView.as_view(), name="auth-me"),
    path("me/", ProfileSelfView.as_view(), name="auth-me-slash"),
    # Enrollment (replaces temporary-password onboarding). Public redemption +
    # request-new; the remaining steps are gated by the enrollment session.
    path(
        "enroll/redeem-code",
        EnrollmentRedeemCodeView.as_view(),
        name="auth-enroll-redeem-code",
    ),
    path(
        "enroll/redeem-code/",
        EnrollmentRedeemCodeView.as_view(),
        name="auth-enroll-redeem-code-slash",
    ),
    path(
        "enroll/redeem-link",
        EnrollmentRedeemLinkView.as_view(),
        name="auth-enroll-redeem-link",
    ),
    path(
        "enroll/redeem-link/",
        EnrollmentRedeemLinkView.as_view(),
        name="auth-enroll-redeem-link-slash",
    ),
    path(
        "enroll/request-new",
        EnrollmentRequestNewView.as_view(),
        name="auth-enroll-request-new",
    ),
    path(
        "enroll/request-new/",
        EnrollmentRequestNewView.as_view(),
        name="auth-enroll-request-new-slash",
    ),
    path(
        "enroll/set-password",
        EnrollmentSetPasswordView.as_view(),
        name="auth-enroll-set-password",
    ),
    path(
        "enroll/set-password/",
        EnrollmentSetPasswordView.as_view(),
        name="auth-enroll-set-password-slash",
    ),
    path(
        "enroll/totp",
        EnrollmentTotpEnrollView.as_view(),
        name="auth-enroll-totp",
    ),
    path(
        "enroll/totp/",
        EnrollmentTotpEnrollView.as_view(),
        name="auth-enroll-totp-slash",
    ),
    path(
        "enroll/totp/confirm",
        EnrollmentTotpConfirmView.as_view(),
        name="auth-enroll-totp-confirm",
    ),
    path(
        "enroll/totp/confirm/",
        EnrollmentTotpConfirmView.as_view(),
        name="auth-enroll-totp-confirm-slash",
    ),
    path(
        "enroll/complete",
        EnrollmentCompleteView.as_view(),
        name="auth-enroll-complete",
    ),
    path(
        "enroll/complete/",
        EnrollmentCompleteView.as_view(),
        name="auth-enroll-complete-slash",
    ),
]
