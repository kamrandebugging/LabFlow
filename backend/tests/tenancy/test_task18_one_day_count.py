"""Task 18: one server aggregate for per-day checks (Overview == Reports)."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest
from django.test import Client
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.jwt_engine import mint_access_token
from apps.accounts.models import Role, StaffUser
from tests.factories import (
    BranchFactory,
    InvoiceFactory,
    PatientFactory,
    ResultFactory,
    SampleFactory,
    StaffUserFactory,
)


@pytest.mark.django_db
def test_analytics_by_day_has_passed_count_and_supports_30_days(
    tenant_a: Any,
) -> None:
    with schema_context(tenant_a.schema_name):
        owner: StaffUser = StaffUserFactory.create(role=Role.OWNER, is_active=True)
        branch = BranchFactory(code="T18")
        patient = PatientFactory(branch=branch)
        invoice = InvoiceFactory(branch=branch, patient=patient)
        sample = SampleFactory(
            branch=branch,
            invoice=invoice,
            collected_at=timezone.now() - timedelta(minutes=5),
        )
        ResultFactory(sample=sample, status="approved")
        ResultFactory(sample=sample, status="approved")
        ResultFactory(sample=sample, status="rejected")

        token, _, _ = mint_access_token(
            staff_user_id=owner.id, tenant_slug="tenant_a", role=owner.role
        )
        res = Client(HTTP_HOST="tenant-a.localhost").get(
            "/api/v1/reports/analytics?metric=checks&period=30d&compare=false",
            HTTP_AUTHORIZATION=f"Bearer {token}",
        )
        assert res.status_code == 200, res.content
        body = res.json()
        # The Overview waffle offers a 30-day range; the server must serve it.
        assert body["period"] == "30d"
        assert len(body["by_day"]) == 30
        today = body["by_day"][0]  # by_day is newest first
        assert today["checks"] == 3
        # The waffle needs the passed COUNT, not only the percentage.
        assert today["passed"] == 2
        assert today["declined"] == 1
