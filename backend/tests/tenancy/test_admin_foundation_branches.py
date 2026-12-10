"""Admin Foundation (Prompt 1) — Branches additive serializer fields."""

from __future__ import annotations

from typing import Any

import pytest
from django.contrib.auth.hashers import make_password
from django.test import Client
from django_tenants.utils import schema_context

from apps.accounts.jwt_engine import mint_access_token
from apps.accounts.models import Role, StaffUser
from apps.branches.models import Branch
from tests.factories.samples import SampleFactory
from tests.factories.staff_user import StaffUserFactory


@pytest.fixture
def owner(tenant_a: Any) -> StaffUser:
    with schema_context(tenant_a.schema_name):
        return StaffUser.objects.create(
            email="owner@branches.local",
            password_hash=make_password("BranchesSecretPass123!"),
            role=Role.OWNER,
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


@pytest.mark.django_db
@pytest.mark.tenancy
class TestBranchListMetrics:
    def test_list_exposes_samples_today_and_staff_count(
        self, tenant_a: Any, owner: StaffUser
    ) -> None:
        with schema_context(tenant_a.schema_name):
            branch = Branch.objects.create(code="LHQ", name="Main Lab")
            StaffUserFactory.create(branch=branch)
            StaffUserFactory.create(branch=branch)
            SampleFactory.create(branch=branch)

            res = _client().get(
                "/api/v1/branches",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 200
            row = next(b for b in res.json() if b["code"] == "LHQ")
            assert row["staff_count"] == 2
            assert row["samples_today"] == 1

    def test_fields_are_null_on_single_branch_write_responses(
        self, tenant_a: Any, owner: StaffUser
    ) -> None:
        """Additive fields only come from the list; writes stay shape-safe."""
        with schema_context(tenant_a.schema_name):
            res = _client().post(
                "/api/v1/branches",
                data={"code": "BQ1", "name": "Collection Point"},
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert res.status_code == 201, res.content
            body = res.json()
            assert body["code"] == "BQ1"
            assert body["samples_today"] is None
            assert body["staff_count"] is None
