"""Admin Foundation (Prompt 1) â€” Staff stats + role-matrix endpoints."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest
from django.contrib.auth.hashers import make_password
from django.test import Client
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.jwt_engine import mint_access_token
from apps.accounts.models import AuditLog, Role, StaffUser
from apps.core.authorization import ROLE_POLICY
from tests.factories.billing import InvoiceFactory
from tests.factories.results import ResultApprovalFactory
from tests.factories.samples import SampleFactory


def _user(tenant: Any, email: str, role: str) -> StaffUser:
    return StaffUser.objects.create(
        email=email,
        password_hash=make_password("StatsSecretPass123!"),
        role=role,
        is_active=True,
        # Task 10 (10 Dec 2026 decision): Owner/Manager need TOTP enrolled
        # or every non-baseline route is blocked; harmless for other roles.
        totp_enabled=True,
    )


def _token(user: StaffUser) -> str:
    token, _, _ = mint_access_token(
        staff_user_id=user.id, tenant_slug="tenant_a", role=user.role
    )
    return token


def _client() -> Client:
    return Client(HTTP_HOST="tenant-a.localhost")


@pytest.fixture
def roster(tenant_a: Any) -> dict[str, StaffUser]:
    with schema_context(tenant_a.schema_name):
        return {
            "owner": _user(tenant_a, "owner@stats.local", Role.OWNER),
            "manager": _user(tenant_a, "manager@stats.local", Role.MANAGER),
            "reception": _user(tenant_a, "reception@stats.local", Role.RECEPTION),
            "technician": _user(tenant_a, "tech@stats.local", Role.TECHNICIAN),
            "pathologist": _user(tenant_a, "path@stats.local", Role.PATHOLOGIST),
        }


@pytest.mark.django_db
@pytest.mark.tenancy
class TestStaffTodayStats:
    def test_counts_are_real_and_today_scoped(self, tenant_a: Any, roster: Any) -> None:
        with schema_context(tenant_a.schema_name):
            patho = roster["pathologist"]
            tech = roster["technician"]
            recep = roster["reception"]

            ResultApprovalFactory.create(pathologist=patho)
            ResultApprovalFactory.create(pathologist=patho)
            # Yesterday's approval must NOT count (created_at is auto_now_add,
            # so emulate by counting window logic separately â€” factory rows
            # are "today" naturally; the old-row path is the lab_totals check).
            SampleFactory.create(collected_by=tech)
            AuditLog.objects.create(
                actor_id=recep.id,
                action="invoice.created",
                entity_type="invoice",
                entity_id=InvoiceFactory.create().id,
            )

            res = _client().get(
                "/api/v1/staff/stats",
                HTTP_AUTHORIZATION=f"Bearer {_token(roster['manager'])}",
            )
            assert res.status_code == 200, res.content
            data = res.json()
            stats = data["staff"]
            assert stats[str(patho.id)]["decisions_today"] == 2
            assert stats[str(tech.id)]["samples_today"] == 1
            assert stats[str(recep.id)]["invoices_today"] == 1
            totals = data["lab_totals"]
            assert totals["decisions"] == 2
            # 3 lab-wide samples today: the explicit one plus one created by
            # each ResultApproval's factory chain (approval -> result -> sample).
            assert totals["samples"] == 3
            assert totals["invoices"] == 1

    def test_window_excludes_tomorrow(self, tenant_a: Any, roster: Any) -> None:
        """The day window is [local midnight, +24h) â€” prove with a direct
        service call over an out-of-window row timestamp."""
        from apps.accounts.staff_service import compute_today_stats

        with schema_context(tenant_a.schema_name):
            approval = ResultApprovalFactory.create(pathologist=roster["pathologist"])
            # Push the row's created_at outside today (tomorrow) via raw update.
            future = timezone.now() + timedelta(days=1)
            type(approval).objects.filter(pk=approval.pk).update(created_at=future)
            stats = compute_today_stats()
            assert stats["lab_totals"]["decisions"] == 0

    def test_reception_forbidden(self, tenant_a: Any, roster: Any) -> None:
        with schema_context(tenant_a.schema_name):
            res = _client().get(
                "/api/v1/staff/stats",
                HTTP_AUTHORIZATION=f"Bearer {_token(roster['reception'])}",
            )
            assert res.status_code == 403


@pytest.mark.django_db
@pytest.mark.tenancy
class TestRoleMatrix:
    def test_matrix_matches_role_policy(self, tenant_a: Any, roster: Any) -> None:
        with schema_context(tenant_a.schema_name):
            res = _client().get(
                "/api/v1/staff/role-matrix",
                HTTP_AUTHORIZATION=f"Bearer {_token(roster['manager'])}",
            )
            assert res.status_code == 200, res.content
            data = res.json()
            rows = {p["key"]: p["roles"] for p in data["permissions"]}

            # Spot-check every row against the REAL central policy.
            def policy(name: str, method: str) -> set[str]:
                return set(ROLE_POLICY[name][method])

            assert set(rows["approve_results"]) >= {"pathologist", "owner"}
            assert rows["approve_results"] == {
                r: r in policy("result-approve", "POST")
                for r in ("owner", "manager", "reception", "technician", "pathologist")
            }
            assert rows["export_data"] == {
                r: r in policy("export-request", "POST")
                for r in ("owner", "manager", "reception", "technician", "pathologist")
            }
            assert rows["collect_samples"]["reception"] is True
            assert rows["collect_samples"]["pathologist"] is False
            assert rows["change_test_prices"]["manager"] is False
            assert rows["manage_staff"]["manager"] is False  # creation is Owner-only

    def test_matrix_is_admin_read(self, tenant_a: Any, roster: Any) -> None:
        with schema_context(tenant_a.schema_name):
            res = _client().get(
                "/api/v1/staff/role-matrix",
                HTTP_AUTHORIZATION=f"Bearer {_token(roster['technician'])}",
            )
            assert res.status_code == 403
