"""Backend tests for Prompt 2 Money + Analytics endpoints (additive only)."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from typing import Any

import pytest
from django.test import Client
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.jwt_engine import mint_access_token
from apps.accounts.models import Role, StaffUser
from tests.factories import (
    BranchFactory,
    DayCloseFactory,
    InvoiceFactory,
    PatientFactory,
    ReportFactory,
    ResultApprovalFactory,
    ResultFactory,
    SampleFactory,
    StaffUserFactory,
)
from tests.factories.partners import (
    ReferralPartnerFactory,
    RevenueShareRuleFactory,
    SettlementFactory,
    ShareLedgerEntryFactory,
)


def _token(user: StaffUser) -> str:
    token, _, _ = mint_access_token(
        staff_user_id=user.id,
        tenant_slug="tenant_a",
        role=user.role,
    )
    return token


def _client() -> Client:
    return Client(HTTP_HOST="tenant-a.localhost")


@pytest.mark.django_db
class TestPrompt2MoneyAnalytics:
    @pytest.fixture
    def owner(self, tenant_a: Any) -> StaffUser:
        with schema_context(tenant_a.schema_name):
            return StaffUserFactory(role=Role.OWNER, is_active=True)

    @pytest.fixture
    def manager(self, tenant_a: Any) -> StaffUser:
        with schema_context(tenant_a.schema_name):
            return StaffUserFactory(role=Role.MANAGER, is_active=True)

    def test_reports_analytics_all_metrics_and_csv(
        self, tenant_a: Any, owner: StaffUser
    ) -> None:
        with schema_context(tenant_a.schema_name):
            branch = BranchFactory(code="LHQ")
            patient = PatientFactory(branch=branch)
            inv = InvoiceFactory(branch=branch, patient=patient)
            now = timezone.now()
            sample = SampleFactory(
                branch=branch,
                invoice=inv,
                collected_at=now - timedelta(seconds=120),
            )
            r1 = ResultFactory(sample=sample, status="approved")
            ResultApprovalFactory(result=r1, pathologist=owner, decision="approved")
            r2 = ResultFactory(sample=sample, status="rejected")
            ResultApprovalFactory(result=r2, pathologist=owner, decision="rejected")
            ReportFactory(sample=sample, status="final", finalised_at=now)

            for metric in ("checks", "pass_rate", "median_time", "declined"):
                res = _client().get(
                    f"/api/v1/reports/analytics?metric={metric}&period=14d&compare=true",
                    HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
                )
                assert res.status_code == 200, res.content
                body = res.json()
                assert body["metric"] == metric
                assert body["period"] == "14d"
                assert len(body["series"]) == 14
                assert len(body["previous_series"]) == 14
                assert len(body["by_day"]) == 14
                # Previous period had 0 data -> delta_pct must be None (never inf)
                assert body["delta_pct"] is None

            csv_res = _client().get(
                "/api/v1/reports/analytics.csv?metric=checks&period=7d",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert csv_res.status_code == 200
            text = csv_res.content.decode("utf-8")
            assert text.splitlines()[0] == "Day,Checks,Passed,Review,Declined,Median"
            assert len(text.splitlines()) == 8

    def test_settlements_analytics_and_manual_draft(
        self, tenant_a: Any, owner: StaffUser, manager: StaffUser
    ) -> None:
        with schema_context(tenant_a.schema_name):
            partner = ReferralPartnerFactory(name="Dr. Tariq")
            period = timezone.localdate().strftime("%Y-%m")
            SettlementFactory(
                referral_partner=partner,
                period=period,
                status="PAID",
                total=Decimal("5000.00"),
            )

            res = _client().get(
                "/api/v1/settlements/analytics?months=6&metric=paid",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 200, res.content
            body = res.json()
            assert body["total"] == "5000.00"
            assert len(body["by_month"]) == 6
            assert body["next_draft_at"]

            # Manager cannot trigger manual draft
            denied = _client().post(
                "/api/v1/settlements/draft",
                data={},
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(manager)}",
            )
            assert denied.status_code == 403

            # Owner manual draft is idempotent (already drafted for period)
            draft_res = _client().post(
                "/api/v1/settlements/draft",
                data={"period": period},
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert draft_res.status_code in (200, 201)

    def test_partners_computed_fields(
        self, tenant_a: Any, owner: StaffUser
    ) -> None:
        with schema_context(tenant_a.schema_name):
            branch = BranchFactory(code="KHI")
            partner = ReferralPartnerFactory(name="Al-Shifa Clinic")
            RevenueShareRuleFactory(
                referral_partner=partner,
                percent=Decimal("15.00"),
                effective_from=timezone.localdate(),
            )
            patient = PatientFactory(branch=branch)
            InvoiceFactory(
                branch=branch, patient=patient, referral_partner=partner
            )
            ShareLedgerEntryFactory(
                referral_partner=partner,
                amount=Decimal("450.00"),
            )

            res = _client().get(
                "/api/v1/referral-partners",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 200, res.content
            row = next(
                r for r in res.json()["results"] if r["id"] == str(partner.id)
            )
            assert row["referrals_this_month"] == 1
            assert row["total_share_earned_pkr"] == "450.00"
            assert row["share_percent"] == "15.00"

    def test_day_close_history(
        self, tenant_a: Any, owner: StaffUser
    ) -> None:
        with schema_context(tenant_a.schema_name):
            branch = BranchFactory(code="ISB")
            DayCloseFactory(
                branch=branch,
                business_date=timezone.localdate() - timedelta(days=1),
                closed_by=owner,
                method_totals={"cash": {"in": "1200.00", "out": "0.00", "net": "1200.00"}},
            )
            res = _client().get(
                f"/api/v1/day-close/history?branch={branch.id}&limit=7",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 200, res.content
            rows = res.json()["results"]
            assert len(rows) == 1
            assert rows[0]["net_total"] == "1200.00"
            assert rows[0]["status"] == "closed"
