"""Admin Foundation (Prompt 1) — Connected Services: gating, connect, metrics.

The gating tests are the heart of Screen 5: switching a service to Limited
or Off must actually change what the calling code does — never a label.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any

import pytest
from django.contrib.auth.hashers import make_password
from django.core.cache import cache
from django.test import Client
from django_tenants.utils import schema_context

from apps.accounts.jwt_engine import mint_access_token
from apps.accounts.models import AuditLog, Role, StaffUser
from apps.automation import services as automation_services
from apps.automation.models import WebhookDelivery
from apps.integrations.models import Integration, IntegrationUsage
from apps.integrations.services import (
    email_allows,
    n8n_allows_event,
    today_metrics,
)


@pytest.fixture(autouse=True)
def _clear_cache() -> None:
    cache.clear()


@pytest.fixture
def owner(tenant_a: Any) -> StaffUser:
    with schema_context(tenant_a.schema_name):
        return StaffUser.objects.create(
            email="owner@integrations.local",
            password_hash=make_password("IntegrationsSecret123!"),
            role=Role.OWNER,
            is_active=True,
            # Task 10 (10 Dec 2026 decision): TOTP is mandatory for Owner/
            # Manager before any other route works — this fixture isn't
            # exercising onboarding, so it's enrolled already.
            totp_enabled=True,
        )


@pytest.fixture
def manager(tenant_a: Any) -> StaffUser:
    with schema_context(tenant_a.schema_name):
        return StaffUser.objects.create(
            email="manager@integrations.local",
            password_hash=make_password("ManagerIntegrations1!"),
            role=Role.MANAGER,
            is_active=True,
            totp_enabled=True,
        )


def _token(user: StaffUser) -> str:
    token, _, _ = mint_access_token(
        staff_user_id=user.id, tenant_slug="tenant_a", role=user.role
    )
    return token


def _client() -> Client:
    return Client(HTTP_HOST="tenant-a.localhost")


class TestGateLogic:
    """Pure gate: unconnected keeps old behaviour; off never allows; limited
    allows only essential traffic."""

    @pytest.mark.parametrize(
        "status,essential,expected",
        [
            ("on", True, True),
            ("on", False, True),
            ("limited", True, True),
            ("limited", False, False),
            ("off", True, False),
            ("off", False, False),
        ],
    )
    def test_email_gate(
        self, tenant_a: Any, status: str, essential: bool, expected: bool
    ) -> None:
        with schema_context(tenant_a.schema_name):
            Integration.objects.all().delete()
            assert email_allows(essential=essential) is True  # unconnected
            Integration.objects.create(service_key="email", status=status)
            assert email_allows(essential=essential) is expected

    def test_n8n_gate(self, tenant_a: Any) -> None:
        with schema_context(tenant_a.schema_name):
            Integration.objects.all().delete()
            assert n8n_allows_event("report.ready") is True
            row = Integration.objects.create(service_key="n8n", status="limited")
            assert n8n_allows_event("report.ready") is True
            assert n8n_allows_event("sample.collected") is False
            row.status = "off"
            row.save()
            assert n8n_allows_event("report.ready") is False

    def test_off_service_is_never_called(
        self, tenant_a: Any, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """Prove the SEND path checks the gate: emit_webhook with n8n Off
        leaves the delivery PENDING and performs no HTTP call."""
        calls: list[tuple] = []

        def _fake_post(url: str, body: bytes, sig: str) -> tuple[int, bytes]:
            calls.append((url, body))
            return 200, b""

        monkeypatch.setattr(automation_services, "_post_signed", _fake_post)
        monkeypatch.setattr(
            "apps.automation.services.get_webhook_secret", lambda: "x" * 40
        )
        with schema_context(tenant_a.schema_name):
            WebhookDelivery.objects.all().delete()
            Integration.objects.all().delete()
            Integration.objects.create(service_key="n8n", status="off")
            automation_services.emit_webhook(
                event="report.ready",
                tenant_slug="tenant_a",
                webhook_url="https://n8n.example.invalid/hook",
                callback_url="https://lab.invalid/api/v1/webhooks/n8n/x",
                data={"k": "v"},
            )
            assert calls == []  # never called
            row = WebhookDelivery.objects.get(event="report.ready")
            assert row.status == WebhookDelivery.Status.PENDING

            # Switching back ON lets the sweep deliver it.
            from django.utils import timezone

            WebhookDelivery.objects.filter(event="report.ready").update(
                next_attempt_at=timezone.now()
            )
            Integration.objects.filter(service_key="n8n").update(status="on")
            automation_services.retry_due_deliveries(
                tenant_slug="tenant_a",
                webhook_url="https://n8n.example.invalid/hook",
            )
            assert len(calls) == 1
            row.refresh_from_db()
            assert row.status == WebhookDelivery.Status.SENT


@pytest.mark.django_db
@pytest.mark.tenancy
class TestConnectFlow:
    def test_connect_requires_real_test_then_stores_off(
        self, tenant_a: Any, owner: StaffUser, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from apps.integrations import services as integ_services

        monkeypatch.setattr(
            integ_services,
            "run_test_connection",
            lambda key, creds: (True, 123, None),
        )
        with schema_context(tenant_a.schema_name):
            res = _client().post(
                "/api/v1/integrations/email/connect",
                data={
                    "credentials": {
                        "host": "smtp.example.com",
                        "port": "587",
                        "username": "lab@example.com",
                        "password": "s3cret-token",
                    }
                },
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 201, res.content
            body = res.json()
            # Created OFF: connect never auto-enables.
            assert body["integration"]["status"] == "off"
            row = Integration.objects.get(service_key="email")
            assert row.credentials_configured
            assert b"s3cret" not in (row.credentials_encrypted or "").encode()
            assert row.credentials_masked == "token"[-4:]
            assert AuditLog.objects.filter(action="integration.connected").exists()

    def test_connect_failure_stores_nothing(
        self, tenant_a: Any, owner: StaffUser, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from apps.integrations import services as integ_services

        monkeypatch.setattr(
            integ_services,
            "run_test_connection",
            lambda key, creds: (False, None, "SMTP rejected the password."),
        )
        with schema_context(tenant_a.schema_name):
            Integration.objects.all().delete()
            res = _client().post(
                "/api/v1/integrations/email/connect",
                data={
                    "credentials": {
                        "host": "smtp.example.com",
                        "port": "587",
                        "username": "u",
                        "password": "p",
                    }
                },
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 422
            assert res.json()["error"]["code"] == "test_connection_failed"
            assert not Integration.objects.filter(service_key="email").exists()

    def test_connect_dry_run_returns_ok_and_creates_no_row(
        self, tenant_a: Any, owner: StaffUser, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from apps.integrations import services as integ_services

        monkeypatch.setattr(
            integ_services,
            "run_test_connection",
            lambda key, creds: (True, 42, None),
        )
        with schema_context(tenant_a.schema_name):
            Integration.objects.all().delete()
            res = _client().post(
                "/api/v1/integrations/email/connect",
                data={
                    "dry_run": True,
                    "credentials": {
                        "host": "smtp.example.com",
                        "port": "587",
                        "username": "u",
                        "password": "p",
                    },
                },
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 200, res.content
            assert res.json()["test"]["ok"] is True
            assert not Integration.objects.filter(service_key="email").exists()

    def test_coming_soon_service_cannot_connect(
        self, tenant_a: Any, owner: StaffUser
    ) -> None:
        with schema_context(tenant_a.schema_name):
            res = _client().post(
                "/api/v1/integrations/sms/connect",
                data={"credentials": {"api_key": "k", "sender_id": "s"}},
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 422
            assert res.json()["error"]["code"] == "integration_service_unavailable"

    def test_manager_cannot_connect_or_change_status(
        self, tenant_a: Any, manager: StaffUser, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from apps.integrations import services as integ_services

        monkeypatch.setattr(
            integ_services, "run_test_connection", lambda key, creds: (True, 1, None)
        )
        with schema_context(tenant_a.schema_name):
            res = _client().post(
                "/api/v1/integrations/email/connect",
                data={
                    "credentials": {
                        "host": "h",
                        "port": "587",
                        "username": "u",
                        "password": "p",
                    }
                },
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(manager)}",
            )
            assert res.status_code == 403
            row = Integration.objects.create(service_key="email", status="off")
            res = _client().patch(
                "/api/v1/integrations/email",
                data={"status": "on"},
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(manager)}",
            )
            assert res.status_code == 403
            row.refresh_from_db()
            assert row.status == "off"

    def test_connect_missing_fields_422(self, tenant_a: Any, owner: StaffUser) -> None:
        with schema_context(tenant_a.schema_name):
            res = _client().post(
                "/api/v1/integrations/email/connect",
                data={
                    "credentials": {
                        "host": "",
                        "port": "",
                        "username": "",
                        "password": "",
                    }
                },
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 422
            assert res.json()["error"]["code"] == "validation_error"


@pytest.mark.django_db
@pytest.mark.tenancy
class TestStatusEndpointAndCatalog:
    def test_owner_can_set_status(self, tenant_a: Any, owner: StaffUser) -> None:
        with schema_context(tenant_a.schema_name):
            Integration.objects.all().delete()
            Integration.objects.create(service_key="email", status="off")
            res = _client().patch(
                "/api/v1/integrations/email",
                data={"status": "limited"},
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 200, res.content
            assert Integration.objects.get(service_key="email").status == "limited"
            assert AuditLog.objects.filter(action="integration.status_changed").exists()

    def test_invalid_status_rejected(self, tenant_a: Any, owner: StaffUser) -> None:
        with schema_context(tenant_a.schema_name):
            Integration.objects.all().delete()
            Integration.objects.create(service_key="email", status="off")
            res = _client().patch(
                "/api/v1/integrations/email",
                data={"status": "banana"},
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 422

    def test_catalog_marks_coming_soon(self, tenant_a: Any, owner: StaffUser) -> None:
        with schema_context(tenant_a.schema_name):
            res = _client().get(
                "/api/v1/integrations/catalog",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 200
            rows = {r["service_key"]: r for r in res.json()["results"]}
            assert rows["email"]["available"] is True
            assert rows["whatsapp"]["available"] is False
            assert rows["openai"]["available"] is False
            # Unconfigured price stays None -> UI shows "Price not set".
            assert rows["sms"]["cost_per_unit_pkr"] is None

    def test_health_aggregate(self, tenant_a: Any, owner: StaffUser) -> None:
        with schema_context(tenant_a.schema_name):
            Integration.objects.all().delete()
            Integration.objects.create(service_key="email", status="on")
            res = _client().get(
                "/api/v1/integrations/health",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.json()["state"] == "on"
            Integration.objects.filter(service_key="email").update(status="limited")
            res = _client().get(
                "/api/v1/integrations/health",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.json()["state"] == "limited"


@pytest.mark.django_db
@pytest.mark.tenancy
class TestMetricsAggregation:
    def test_costs_are_decimal_and_measured_only(self, tenant_a: Any) -> None:

        with schema_context(tenant_a.schema_name):
            Integration.objects.all().delete()
            row = Integration.objects.create(
                service_key="email",
                status="on",
                cost_per_unit_pkr=Decimal("2.50"),
                cost_unit="message",
            )
            IntegrationUsage.objects.create(
                integration=row, kind="email", latency_ms=300, cost_pkr=Decimal("2.50")
            )
            IntegrationUsage.objects.create(
                integration=row, kind="email", latency_ms=500, cost_pkr=Decimal("2.50")
            )
            metrics = today_metrics([row])
            m = metrics["email"]
            assert m["calls_today"] == 2
            assert m["cost_today"] == Decimal("5.00")
            assert m["median_latency_ms"] == 400
            # Uptime is NOT tracked anywhere in the repo yet -> honest None.
            assert m["uptime"] is None


class TestSmtpTesterSsrfGuard:
    """Task 14 (10 Dec 2026 audit): the SMTP connection tester must not let
    a tenant admin point it at a private/loopback/link-local/metadata
    address — it used to connect with smtplib straight off, no validation
    at all (unlike the n8n webhook tester, which already goes through
    apps.core.safe_fetch)."""

    def test_private_host_is_rejected_before_any_socket_connect(self) -> None:
        from apps.integrations import services

        ok, latency, error = services.test_connection_email(
            {"host": "127.0.0.1", "port": "2525"}
        )
        assert ok is False
        assert latency is None
        assert error == "SMTP host is not allowed (private/invalid address)."

    def test_metadata_host_is_rejected(self) -> None:
        from apps.integrations import services

        ok, _latency, error = services.test_connection_email(
            {"host": "169.254.169.254", "port": "25"}
        )
        assert ok is False
        assert error == "SMTP host is not allowed (private/invalid address)."
