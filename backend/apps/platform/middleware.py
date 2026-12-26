"""Tenant status and read-only mode gates (Doc 04 §6.3, §11.2).

``TenantStatusMiddleware`` runs first: a suspended lab is closed to every one
of its accounts, the Owner included, for reads as well as writes.

``SubscriptionReadOnlyMiddleware`` is the separate billing gate. Placed after
AuthenticationMiddleware. For tenant-scoped requests, computes
`tenant_access_mode(tenant)`; when "read_only", every write (POST/PUT/PATCH/
DELETE) returns 403 subscription_read_only with three exemptions:

1. Patient report-access (TP-8) — public report portal links keep working.
2. The Owner's data export — a tenant that cannot pay must still leave
   with its data.
3. Platform actions — platform endpoints are not tenant writes.

The same gate, with its own message, closes every lab's writes while the
operator has maintenance mode on. ``FeatureSwitchMiddleware`` refuses the API of
a feature the operator has switched off for the lab.
"""

import re
from collections.abc import Callable
from typing import Any

from django.http import HttpRequest, JsonResponse

from apps.core.models import Tenant
from apps.platform.access import tenant_access_mode
from apps.platform.features import (
    feature_enabled,
    feature_for_path,
    switched_off_message,
)
from apps.platform.platform_settings import maintenance_mode

# Paths exempt from the read-only write gate (Doc 04 §11.2).
_EXEMPT_PATH_PATTERNS: tuple[re.Pattern[str], ...] = (
    # Auth endpoints: authenticating is not a tenant business write
    re.compile(r"^/api/v1/auth/"),
    # 1. Patient report-access (TP-8): public portal, signed links.
    re.compile(r"^/api/v1/reports/access/"),
    re.compile(r"^/api/v1/public/reports/"),
    # 2. Owner data export: leaving with your data is not a tenant write.
    re.compile(r"^/api/v1/exports"),
    # 3. Platform actions: apex-host platform API, not tenant writes.
    re.compile(r"^/api/v1/platform/"),
    re.compile(r"^/platform/"),
    # Delivery receipts for messages already sent (callback key, no person).
    # Refusing them would make the retry sweep send patients the report twice.
    re.compile(r"^/api/v1/webhooks/n8n/"),
    re.compile(r"^/api/v1/(partners/)?settlements/delivery-callback/?$"),
)

_WRITE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})

_PROBLEM_JSON = "application/problem+json"


def _is_exempt(path: str) -> bool:
    return any(p.match(path) for p in _EXEMPT_PATH_PATTERNS)


# What a suspended lab still answers. None of these is a staff session: each
# carries its own credential, or returns only what the host already reveals.
_SUSPENDED_ALLOWED: tuple[re.Pattern[str], ...] = (
    # Lab name for the sign-in page.
    re.compile(r"^/api/v1/auth/tenant/?$"),
    # TP-8: a patient's issued report link and its short-lived signed file.
    re.compile(r"^/api/v1/report-access/"),
    re.compile(r"^/api/v1/report-files/"),
    # §4.3: the Owner's signed export link; offboarding suspends the lab first.
    re.compile(r"^/api/v1/exports/[0-9a-f-]{36}/download/?$"),
    # Delivery receipts for messages already sent (callback key). Refusing them
    # would make the retry sweep send patients the same report twice.
    re.compile(r"^/api/v1/webhooks/n8n/"),
    re.compile(r"^/api/v1/settlements/delivery-callback/?$"),
)

TENANT_SUSPENDED_MESSAGE = (
    "This lab is suspended. Nobody can sign in until LabFlow reactivates it. "
    "Please contact LabFlow support."
)


MAINTENANCE_MESSAGE = (
    "LabFlow is under maintenance. You can read everything, but nothing can be "
    "saved right now. Please try again shortly."
)


def _refusal(code: str, title: str, message: str) -> JsonResponse:
    return JsonResponse(
        {
            "type": f"https://labflow.example/problems/{code.replace('_', '-')}",
            "title": title,
            "status": 403,
            "detail": message,
            "code": code,
            "error": {"code": code, "message": message},
        },
        status=403,
        content_type=_PROBLEM_JSON,
    )


class TenantStatusMiddleware:
    """Refuse a suspended lab's accounts before any authentication (§6.3).

    ``request.tenant`` is loaded from the database on every request, so a
    suspension takes effect on the very next one.
    """

    def __init__(self, get_response: Callable[[HttpRequest], Any]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> Any:
        tenant = getattr(request, "tenant", None)
        if getattr(tenant, "status", None) not in (
            Tenant.Status.SUSPENDED,
            Tenant.Status.DELETED,
        ) or any(p.match(request.path) for p in _SUSPENDED_ALLOWED):
            return self.get_response(request)
        return _refusal("tenant_suspended", "Lab suspended", TENANT_SUSPENDED_MESSAGE)


class SubscriptionReadOnlyMiddleware:
    """Block tenant writes in maintenance mode and on an unpaid subscription."""

    def __init__(self, get_response: Callable[[HttpRequest], Any]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> Any:
        tenant = getattr(request, "tenant", None)
        if (
            tenant is not None
            and getattr(tenant, "schema_name", "") != "public"
            and request.method in _WRITE_METHODS
            and not _is_exempt(request.path)
        ):
            if maintenance_mode():
                return _refusal(
                    "maintenance_mode", "Under maintenance", MAINTENANCE_MESSAGE
                )
            try:
                mode = tenant_access_mode(tenant)
            except Exception:
                mode = "read_only"
            if mode == "read_only":
                return JsonResponse(
                    {
                        "type": "https://labflow.example/problems/subscription-read-only",
                        "title": "Subscription read-only",
                        "status": 403,
                        "detail": (
                            "This tenant's subscription is past due. "
                            "Writes are disabled until the subscription "
                            "is reactivated."
                        ),
                        "code": "subscription_read_only",
                        "errors": {},
                    },
                    status=403,
                    content_type=_PROBLEM_JSON,
                )
        return self.get_response(request)


class FeatureSwitchMiddleware:
    """Refuse the API of a feature that is switched off for this lab."""

    def __init__(self, get_response: Callable[[HttpRequest], Any]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> Any:
        key = feature_for_path(request.path)
        tenant = getattr(request, "tenant", None)
        if (
            key is None
            or getattr(tenant, "schema_name", "public") == "public"
            or feature_enabled(tenant, key)
        ):
            return self.get_response(request)
        return _refusal(
            "feature_disabled", "Feature switched off", switched_off_message(key)
        )
