"""Every path that records or throttles by client IP ignores forged headers.

``tests/test_client_ip.py`` covers the resolver itself. These tests send real
HTTP requests to each view module, shaped the way Caddy delivers a request from
an attacker who set both forwarding headers: Caddy appends the real peer as the
last ``X-Forwarded-For`` hop and passes ``CF-Connecting-IP`` through unchanged.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Iterator
from decimal import Decimal
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.test import Client, RequestFactory, override_settings
from django_tenants.utils import tenant_context
from rest_framework.test import APIClient

from apps.accounts.auth_service import AuthService
from apps.accounts.models import AuditLog, Role
from apps.core.ip import client_ip_or_blank
from apps.core.models import (
    DemoRequest,
    Plan,
    PlatformAudit,
    Subscription,
    Tenant,
)
from apps.platform.auth_service import (
    MAX_LOGIN_ATTEMPTS_PER_IP,
    MAX_RESET_ATTEMPTS_PER_IP,
)
from apps.platform.platform_jwt import platform_mint_access_token
from tests.factories.branch import BranchFactory
from tests.factories.catalog import ReferenceRangeFactory, TestPriceFactory
from tests.factories.catalog import TestFactory as CatalogTestFactory
from tests.factories.core import (
    PlatformUserFactory,
    SubscriptionFactory,
    TenantFactory,
)
from tests.factories.partners import ReferralPartnerFactory, SettlementFactory
from tests.factories.patients import PatientFactory
from tests.factories.staff_user import StaffUserFactory

CADDY = "172.18.0.5"
VISITOR = "198.51.100.66"
FORGED_XFF = "203.0.113.10"
FORGED_CF = "203.0.113.20"
FORGED: dict[str, Any] = {
    "REMOTE_ADDR": CADDY,
    "HTTP_X_FORWARDED_FOR": f"{FORGED_XFF}, {VISITOR}",
    "HTTP_CF_CONNECTING_IP": FORGED_CF,
}
OTHER_VISITOR: dict[str, Any] = {
    "REMOTE_ADDR": CADDY,
    "HTTP_X_FORWARDED_FOR": "198.51.100.67",
}

APPS_DIR = Path(__file__).resolve().parent.parent / "apps"


@pytest.fixture(autouse=True)
def _clear_cache() -> Iterator[None]:
    cache.clear()
    yield
    cache.clear()


def test_only_the_shared_helper_reads_client_address_headers() -> None:
    """A new view that parses these headers itself reopens the forging hole."""
    header = re.compile(
        r"""["'](HTTP_)?(REMOTE_ADDR|X[-_]FORWARDED[-_]FOR|CF[-_]CONNECTING[-_]IP"""
        r"""|X[-_]REAL[-_]IP|TRUE[-_]CLIENT[-_]IP|FORWARDED)["']""",
        re.IGNORECASE,
    )
    offenders = [
        path.relative_to(APPS_DIR).as_posix()
        for path in APPS_DIR.rglob("*.py")
        if header.search(path.read_text(encoding="utf-8"))
    ]
    assert offenders == ["core/ip.py"]

    # DRF's own IP throttles key on the whole X-Forwarded-For string.
    drf_throttle = re.compile(r"\b(Anon|User|Scoped)RateThrottle\b")
    assert not [
        path.relative_to(APPS_DIR).as_posix()
        for path in APPS_DIR.rglob("*.py")
        if drf_throttle.search(path.read_text(encoding="utf-8"))
    ]


@pytest.mark.parametrize(
    ("meta", "expected"),
    [(FORGED, VISITOR), ({"REMOTE_ADDR": ""}, ""), ({"REMOTE_ADDR": "junk"}, "")],
)
def test_client_ip_or_blank(meta: dict[str, Any], expected: str) -> None:
    assert client_ip_or_blank(RequestFactory().get("/", **meta)) == expected


# ---------------------------------------------------------------------------
# Tenant API
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.tenancy
def test_tenant_audit_rows_record_the_real_visitor(tenant_a: Tenant) -> None:
    """One audited write through each tenant view module."""
    tenant_a.enabled_roles = ["owner", "technician"]
    tenant_a.save(update_fields=["enabled_roles", "updated_at"])
    with tenant_context(tenant_a):
        branch = BranchFactory(code="MN1")
        owner: Any = StaffUserFactory(role=Role.OWNER, branch=None)
        test = CatalogTestFactory(code="GLU001")
        TestPriceFactory(test=test, panel=None, price=Decimal("500.00"))
        ReferenceRangeFactory(
            test=test, sex="B", low=Decimal("70.000"), high=Decimal("110.000")
        )
        patient = PatientFactory(branch=branch)
        settlement = SettlementFactory(referral_partner=ReferralPartnerFactory())
        token = AuthService.create_session(user=owner, tenant_id="tenant_a")["access"]

    client = APIClient(
        HTTP_HOST="tenant-a.localhost", HTTP_AUTHORIZATION=f"Bearer {token}"
    )
    seen: set[Any] = set()

    def audited(module: str, method: str, url: str, body: Any, **extra: Any) -> Any:
        """Send one forged request; its audit rows must hold the real IP."""
        response = getattr(client, method)(
            url, data=body, format="json", **FORGED, **extra
        )
        assert response.status_code < 300, (module, response.content[:300])
        with tenant_context(tenant_a):
            rows = [row for row in AuditLog.objects.all() if row.pk not in seen]
            seen.update(row.pk for row in rows)
        assert rows, f"{module}: nothing audited"
        assert {str(row.ip) for row in rows} == {VISITOR}, module
        return response.json()

    with tenant_context(tenant_a):
        seen.update(AuditLog.objects.values_list("pk", flat=True))

    audited(
        "branches",
        "post",
        "/api/v1/branches",
        {"name": "Second", "code": "BR2"},
    )
    audited(
        "staff",
        "post",
        "/api/v1/staff",
        {
            "display_name": "Usman",
            "email": "usman@forge.test",
            "role": "technician",
            "branch_id": str(branch.id),
        },
    )
    audited("catalog", "post", "/api/v1/tests", {"code": "ALT", "name": "ALT"})
    audited(
        "settings",
        "patch",
        "/api/v1/settings",
        {"settings": {"report_link_validity_days": "14"}},
    )
    audited(
        "partners",
        "post",
        "/api/v1/referral-partners",
        {"name": "Dr Forge"},
        HTTP_IDEMPOTENCY_KEY=uuid.uuid4().hex,
    )
    audited(
        "settlements",
        "post",
        f"/api/v1/settlements/{settlement.id}/cancel",
        {"reason": "Wrong period"},
        HTTP_IF_MATCH=settlement.updated_at.isoformat(),
    )
    audited("patients", "patch", f"/api/v1/patients/{patient.id}", {"name": "Ali"})
    invoice = audited(
        "billing",
        "post",
        "/api/v1/invoices",
        {
            "patient_id": str(patient.id),
            "branch_id": str(branch.id),
            "items": [{"test_id": str(test.id), "qty": 1}],
        },
        HTTP_IDEMPOTENCY_KEY=uuid.uuid4().hex,
    )
    sample = audited(
        "samples", "post", "/api/v1/samples", {"invoice_id": invoice["id"]}
    )
    audited("samples", "post", f"/api/v1/samples/{sample['id']}/receive", {})
    audited(
        "results",
        "post",
        f"/api/v1/samples/{sample['id']}/results",
        {"results": [{"test_id": str(test.id), "value": "85"}]},
    )


# ---------------------------------------------------------------------------
# Platform console
# ---------------------------------------------------------------------------


def _platform_client() -> APIClient:
    user: Any = PlatformUserFactory(totp_enabled=True)
    token, _jti, _exp = platform_mint_access_token(user.id, "super_admin")
    return APIClient(HTTP_HOST="localhost", HTTP_AUTHORIZATION=f"Bearer {token}")


def _provision() -> tuple[str, str, Any]:
    plan = Plan.objects.create(name="Forge", price=Decimal("1.00"), max_branches=3)
    slug = f"forge{uuid.uuid4().hex[:6]}"
    return (
        "post",
        "/api/v1/platform/tenants",
        {
            "name": "Forge Lab",
            "slug": slug,
            "plan_id": str(plan.id),
            "owner_name": "Owner",
            "owner_email": f"{slug}@forge.test",
            "city": "Lahore",
            "province": "Punjab",
            "phone": "+92 300 1234567",
            "branch_count": 1,
            "enabled_roles": ["manager"],
        },
    )


def _suspend() -> tuple[str, str, Any]:
    tenant: Any = TenantFactory(status=Tenant.Status.ACTIVE)
    return (
        "post",
        f"/api/v1/platform/tenants/{tenant.id}/suspend",
        {"reason": "Payment overdue"},
    )


def _access() -> tuple[str, str, Any]:
    tenant: Any = TenantFactory(status=Tenant.Status.ACTIVE)
    SubscriptionFactory(tenant=tenant, status=Subscription.Status.ACTIVE)
    return (
        "put",
        f"/api/v1/platform/access/{tenant.id}",
        {
            "enabled_roles": ["owner", "manager"],
            "staff_limit": 10,
            "branch_limit": 2,
            "feature_flags": {"referral_partners": True},
        },
    )


def _demo_request() -> tuple[str, str, Any]:
    demo = DemoRequest.objects.create(
        lab_name="Forge", contact_person="A", whatsapp="03001234567"
    )
    return (
        "patch",
        f"/api/v1/platform/demo-requests/{demo.id}",
        {"status": "demo_done", "notes": "Done"},
    )


def _platform_settings() -> tuple[str, str, Any]:
    return (
        "put",
        "/api/v1/platform/settings",
        {"section": "platform_toggles", "data": {"maintenance_mode": False}},
    )


def _mark_paid() -> tuple[str, str, Any]:
    tenant: Any = TenantFactory(status=Tenant.Status.ACTIVE)
    subscription: Any = SubscriptionFactory(
        tenant=tenant, status=Subscription.Status.PAST_DUE
    )
    return (
        "post",
        f"/api/v1/platform/subscriptions/{subscription.id}/mark-paid",
        {
            "method": "Bank Transfer",
            "reference": "TXN-1",
            "amount": "2999.00",
            "notes": "Agreed discount",
        },
    )


def _invite() -> tuple[str, str, Any]:
    return (
        "post",
        "/api/v1/platform/users/invite",
        {"email": "op@forge.test", "role": "support"},
    )


@pytest.mark.django_db
@pytest.mark.parametrize(
    "build",
    [
        _provision,
        _suspend,
        _access,
        _demo_request,
        _platform_settings,
        _mark_paid,
        _invite,
    ],
)
def test_platform_audit_rows_record_the_real_visitor(build: Any) -> None:
    client = _platform_client()
    method, url, body = build()
    before = set(PlatformAudit.objects.values_list("pk", flat=True))

    response = getattr(client, method)(url, data=body, format="json", **FORGED)

    assert response.status_code < 300, response.content[:300]
    rows = [row for row in PlatformAudit.objects.all() if row.pk not in before]
    assert rows
    assert {str(row.ip) for row in rows} == {VISITOR}


def _rotating(index: int) -> dict[str, Any]:
    """A fresh forged address in both headers for every attempt."""
    return {
        "REMOTE_ADDR": CADDY,
        "HTTP_X_FORWARDED_FOR": f"203.0.113.{index + 1}, {VISITOR}",
        "HTTP_CF_CONNECTING_IP": f"192.0.2.{index + 1}",
    }


def _attempt(path: str, email: str, **headers: Any) -> int:
    body = {"email": email}
    if path == "login":
        body["password"] = "wrong-password"
    response = Client(HTTP_HOST="localhost").post(
        f"/api/v1/platform/auth/{path}",
        data=body,
        content_type="application/json",
        **headers,
    )
    return int(response.status_code)


@pytest.mark.django_db
def test_rotating_forged_headers_cannot_escape_the_platform_login_throttle() -> None:
    # A new email each time, so only the per-IP budget can stop it.
    statuses = [
        _attempt("login", f"user{index}@forge.test", **_rotating(index))
        for index in range(MAX_LOGIN_ATTEMPTS_PER_IP)
    ]
    assert 429 not in statuses
    assert _attempt("login", "last@forge.test", **_rotating(99)) == 429
    # A different real visitor still has their own budget.
    other: dict[str, Any] = {
        "REMOTE_ADDR": CADDY,
        "HTTP_X_FORWARDED_FOR": "198.51.100.67",
    }
    assert _attempt("login", "other@forge.test", **other) == 401


@pytest.mark.django_db
def test_rotating_forged_headers_cannot_escape_the_platform_reset_throttle() -> None:
    """The endpoint always answers 202; the audit row says if mail was sent."""
    PlatformUserFactory(email="op@forge.test")
    for index in range(MAX_RESET_ATTEMPTS_PER_IP):
        _attempt("password-reset/request", f"u{index}@forge.test", **_rotating(index))

    with patch("apps.platform.auth_views.send_platform_password_reset_email_task"):
        _attempt("password-reset/request", "op@forge.test", **_rotating(99))
        throttled = PlatformAudit.objects.latest("at")
        _attempt("password-reset/request", "op@forge.test", **OTHER_VISITOR)
        allowed = PlatformAudit.objects.latest("at")

    assert throttled.after_jsonb is not None
    assert throttled.after_jsonb["dispatched"] is False
    assert str(throttled.ip) == VISITOR
    assert allowed.after_jsonb is not None
    assert allowed.after_jsonb["dispatched"] is True


@pytest.mark.django_db
def test_platform_login_audit_records_the_real_visitor() -> None:
    PlatformUserFactory(email="op@forge.test")
    Client(HTTP_HOST="localhost").post(
        "/api/v1/platform/auth/login",
        data={"email": "op@forge.test", "password": "wrong-password"},
        content_type="application/json",
        **FORGED,
    )
    row = PlatformAudit.objects.latest("at")
    assert str(row.ip) == VISITOR


# ---------------------------------------------------------------------------
# Middleware
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@override_settings(PLATFORM_BASE_DOMAIN="localhost")
def test_internal_paths_refuse_a_proxied_public_visitor() -> None:
    """Forging a private address does not make a public visitor internal."""
    # Not VISITOR: Python counts the documentation ranges as private.
    public = "8.8.8.8"
    client = Client(HTTP_HOST="localhost")
    url = "/internal/tls-check?domain=localhost"

    assert client.get(url, REMOTE_ADDR=CADDY).status_code != 404
    forged = client.get(
        url,
        REMOTE_ADDR=CADDY,
        HTTP_X_FORWARDED_FOR=f"10.0.0.9, {public}",
        HTTP_CF_CONNECTING_IP="10.0.0.9",
    )
    assert forged.status_code == 404
