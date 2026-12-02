"""Tests for additive has_ranges / range_summary fields on GET /api/v1/tests."""

from __future__ import annotations

import uuid
from datetime import date, timedelta
from decimal import Decimal

import jwt
import pytest
from django.conf import settings
from django.utils import timezone
from django_tenants.utils import tenant_context
from rest_framework.test import APIClient

from apps.accounts.models import Role
from apps.catalog.models import ReferenceRange
from apps.core.models import Tenant
from tests.factories.accounts import StaffUserFactory
from tests.factories.catalog import TestFactory

pytestmark = pytest.mark.django_db


def _mint_jwt(staff_id: uuid.UUID, tenant_slug: str, role: str) -> str:
    signing_key = getattr(
        settings, "JWT_SIGNING_KEY", getattr(settings, "SECRET_KEY", "test-secret")
    )
    now = timezone.now()
    payload = {
        "sub": str(staff_id),
        "tenant_slug": tenant_slug,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=1)).timestamp()),
    }
    return jwt.encode(payload, signing_key, algorithm="HS256")


def test_test_list_includes_has_ranges_and_range_summary_preserving_shape(
    tenant_a: Tenant,
) -> None:
    tenant = tenant_a
    with tenant_context(tenant):
        owner = StaffUserFactory.create(role=Role.OWNER, email="owner@example.com")
        t_none = TestFactory(code="NORNG", name="No Range Test", unit="mg/dL")
        t_nocrit = TestFactory(code="ACTH", name="ACTH", unit="pg/mL")
        t_full = TestFactory(code="HB", name="Hemoglobin", unit="g/dL")

        ReferenceRange.objects.create(
            test=t_nocrit,
            sex="B",
            age_min_days=6570,
            age_max_days=None,
            low=Decimal("7.200"),
            high=Decimal("63.300"),
            critical_low=None,
            critical_high=None,
            unit="pg/mL",
            effective_from=date(2026, 11, 25),
            effective_to=None,
        )
        ReferenceRange.objects.create(
            test=t_full,
            sex="B",
            age_min_days=0,
            age_max_days=None,
            low=Decimal("12.000"),
            high=Decimal("16.000"),
            critical_low=Decimal("7.000"),
            critical_high=Decimal("20.000"),
            unit="g/dL",
            effective_from=date(2026, 1, 1),
            effective_to=None,
        )

        client = APIClient()
        client.force_authenticate(user=owner)
        response = client.get(
            "/api/v1/tests",
            HTTP_HOST="tenant-a.localhost",
        )

        assert response.status_code == 200
        by_code = {row["code"]: row for row in response.json()}

        expected_existing_keys = {
            "id",
            "code",
            "name",
            "category",
            "unit",
            "is_active",
            "price",
            "panel_codes",
            "is_panel_only",
            "created_at",
            "updated_at",
        }
        for code in ("NORNG", "ACTH", "HB"):
            assert expected_existing_keys.issubset(by_code[code].keys())
            assert "has_ranges" in by_code[code]
            assert "range_summary" in by_code[code]

        assert by_code["NORNG"]["id"] == str(t_none.id)
        assert by_code["NORNG"]["has_ranges"] is False
        assert by_code["NORNG"]["range_summary"] is None

        assert by_code["ACTH"]["has_ranges"] is True
        assert by_code["ACTH"]["range_summary"] == {
            "low": "7.2",
            "high": "63.3",
            "unit": "pg/mL",
            "has_critical": False,
            "count": 1,
        }

        assert by_code["HB"]["has_ranges"] is True
        assert by_code["HB"]["range_summary"] == {
            "low": "12",
            "high": "16",
            "unit": "g/dL",
            "has_critical": True,
            "count": 1,
        }
