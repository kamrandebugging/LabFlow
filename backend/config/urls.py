"""
URL configuration for LabFlow project.
OpenAPI docs endpoints wired via drf-spectacular.
"""

from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)

from apps.accounts.views_staff import (
    StaffBranchesView,
    StaffCollectionView,
    StaffDeactivateView,
    StaffDetailView,
    StaffPasswordRequestListView,
    StaffPasswordRequestResolveView,
    StaffPendingEnrollmentsView,
    StaffReactivateView,
    StaffResetPasswordView,
    StaffResetTotpView,
    StaffRevokeEnrollmentView,
    StaffRoleMatrixView,
    StaffTodayStatsView,
)
from apps.platform.tls import tls_check_view

urlpatterns = [
    path("admin/", admin.site.urls),
    path("internal/tls-check", tls_check_view, name="internal-tls-check"),
    path("internal/tls-check/", tls_check_view, name="internal-tls-check-slash"),
    # Authentication & Sessions (Doc 07 §5, Doc 08 §4)
    path("api/v1/auth/", include("apps.accounts.urls")),
    # Patients (Doc 03 §5.1, §6.2, Doc 04 §8.5)
    path("api/v1/patients", include("apps.patients.urls")),
    path("api/v1/patients/", include("apps.patients.urls")),
    # Diagnostic Catalog: Tests, Panels, Prices (Doc 03 §5.2, §6.3, KAN-118)
    path("api/v1/", include("apps.catalog.urls")),
    path("api/v1/catalog/", include("apps.catalog.urls")),
    # Billing: Invoices (Doc 03 §5.3, §6.4, KAN-124 / LAB-18)
    path("api/v1/", include("apps.billing.urls")),
    path("api/v1/billing/", include("apps.billing.urls")),
    # Samples: accessioning + labels (Doc 03 §5.4, KAN-137 / LAB-21)
    path("api/v1/", include("apps.samples.urls")),
    # Results: batch result entry (Doc 03 §5.5, KAN-150 / LAB-25)
    path("api/v1/", include("apps.results.urls")),
    # Branches: CRUD + close/reopen (Doc 04 §8.2, §8.3, §11.3, KAN-158 / LAB-33)
    path("api/v1/branches", include("apps.branches.urls")),
    path("api/v1/branches/", include("apps.branches.urls")),
    # Support: staff tickets + changelog (Admin Foundation, Screen 2)
    path("api/v1/", include("apps.support.urls")),
    # Connected Services (Admin Foundation, Screen 5)
    path("api/v1/", include("apps.integrations.urls")),
    # Reports: async PDF pipeline (Doc 03 §5.6, KAN-155 / LAB-30)
    path("api/v1/", include("apps.reports.urls")),
    # Referral Partners: registry + revenue-share rules + settlement
    # exceptions/callback/statement (Doc 05 §5, KAN-164 / LAB-39). Included
    # BEFORE urls_settlements so its literal `settlements/exceptions`,
    # `settlements/delivery-callback` and `settlements/<uuid>/statement.pdf`
    # routes are matched ahead of the `settlements/<str:id>` detail catch-all
    # (which would otherwise read them as settlement references and 404).
    path("api/v1/", include("apps.partners.urls")),
    # Settlements: approve / cancel / mark-paid / send (Doc 05 §7, KAN-261 / LAB-42)
    path("api/v1/", include("apps.partners.urls_settlements")),
    # Tenant Settings: registry + accessors (Doc 04 §10, KAN-160 / LAB-35)
    path("api/v1/", include("apps.platform.urls_settings")),
    # Tenant data exports (Doc 04 §4.3; KAN-163 / LAB-38)
    path("api/v1/exports", include("apps.accounts.urls_exports")),
    path("api/v1/exports/", include("apps.accounts.urls_exports")),
    path("api/v1/partners/", include("apps.partners.urls")),
    # Staff CRUD (D4, FR-2; Owner-only, tenant schema is the boundary)
    path("api/v1/staff", StaffCollectionView.as_view(), name="staff-collection"),
    path(
        "api/v1/staff/",
        StaffCollectionView.as_view(),
        name="staff-collection-slash",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>",
        StaffDetailView.as_view(),
        name="staff-detail",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/",
        StaffDetailView.as_view(),
        name="staff-detail-slash",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/deactivate",
        StaffDeactivateView.as_view(),
        name="staff-deactivate",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/deactivate/",
        StaffDeactivateView.as_view(),
        name="staff-deactivate-slash",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/reactivate",
        StaffReactivateView.as_view(),
        name="staff-reactivate",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/reactivate/",
        StaffReactivateView.as_view(),
        name="staff-reactivate-slash",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/reset-password",
        StaffResetPasswordView.as_view(),
        name="staff-reset-password",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/reset-password/",
        StaffResetPasswordView.as_view(),
        name="staff-reset-password-slash",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/reset-totp",
        StaffResetTotpView.as_view(),
        name="staff-totp-reset",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/reset-totp/",
        StaffResetTotpView.as_view(),
        name="staff-totp-reset-slash",
    ),
    path(
        "api/v1/staff/password-requests",
        StaffPasswordRequestListView.as_view(),
        name="staff-password-requests",
    ),
    path(
        "api/v1/staff/password-requests/",
        StaffPasswordRequestListView.as_view(),
        name="staff-password-requests-slash",
    ),
    path(
        "api/v1/staff/password-requests/<uuid:request_id>/resolve",
        StaffPasswordRequestResolveView.as_view(),
        name="staff-password-request-resolve",
    ),
    path(
        "api/v1/staff/password-requests/<uuid:request_id>/resolve/",
        StaffPasswordRequestResolveView.as_view(),
        name="staff-password-request-resolve-slash",
    ),
    # Staff branch assignments (Doc 04 §8.4, §15, KAN-159 / LAB-34)
    path(
        "api/v1/staff/<uuid:staff_id>/branches",
        StaffBranchesView.as_view(),
        name="staff-branches",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/branches/",
        StaffBranchesView.as_view(),
        name="staff-branches-slash",
    ),
    # Team stats + permission matrix (Admin Foundation, Screen 3)
    path("api/v1/staff/stats", StaffTodayStatsView.as_view(), name="staff-stats"),
    path(
        "api/v1/staff/stats/",
        StaffTodayStatsView.as_view(),
        name="staff-stats-slash",
    ),
    path(
        "api/v1/staff/role-matrix",
        StaffRoleMatrixView.as_view(),
        name="staff-role-matrix",
    ),
    path(
        "api/v1/staff/role-matrix/",
        StaffRoleMatrixView.as_view(),
        name="staff-role-matrix-slash",
    ),
    # Enrollment credential issuer surface (Owner/Manager per staff rules).
    path(
        "api/v1/staff/enrollment/pending",
        StaffPendingEnrollmentsView.as_view(),
        name="staff-enrollment-pending",
    ),
    path(
        "api/v1/staff/enrollment/pending/",
        StaffPendingEnrollmentsView.as_view(),
        name="staff-enrollment-pending-slash",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/enrollment/revoke",
        StaffRevokeEnrollmentView.as_view(),
        name="staff-enrollment-revoke",
    ),
    path(
        "api/v1/staff/<uuid:staff_id>/enrollment/revoke/",
        StaffRevokeEnrollmentView.as_view(),
        name="staff-enrollment-revoke-slash",
    ),
    # Webhook callbacks from n8n (Doc 06 §10, KAN-264 / LAB-45) — the only
    # endpoints an external service calls. No JWT/session; the callback key
    # is the credential.
    path("api/v1/webhooks/n8n/", include("apps.automation.urls_callbacks")),
    # OpenAPI Schema & API Documentation
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path(
        "api/docs/",
        SpectacularSwaggerView.as_view(url_name="schema"),
        name="swagger-ui",
    ),
    path(
        "api/redoc/",
        SpectacularRedocView.as_view(url_name="schema"),
        name="redoc",
    ),
]
