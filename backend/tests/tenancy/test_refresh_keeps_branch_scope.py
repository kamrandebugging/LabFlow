"""A page reload rebuilds the frontend session from /auth/refresh.

Regression for Day Close showing PKR 0 expected cash: the refresh payload had
no ``branch_ids``, so after any reload every branch default in the UI (Day
Close, new invoice) fell back to the first branch by code instead of the
user's own branch.
"""

from typing import Any

import pytest
from django.contrib.auth.hashers import make_password
from django.core.cache import cache
from django.test import Client
from django_tenants.utils import schema_context

from apps.accounts.models import Role, StaffBranch, StaffUser
from apps.branches.models import Branch

PASSWORD = "CorrectHorseBatteryStaple123!"


@pytest.fixture(autouse=True)
def clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


@pytest.mark.django_db
def test_refresh_returns_same_branch_ids_as_login(tenant_a: Any) -> None:
    with schema_context(tenant_a.schema_name):
        # An empty branch whose code sorts first, and the user's real branch.
        Branch.objects.get_or_create(code="AAA", defaults={"name": "Empty"})
        home, _ = Branch.objects.get_or_create(code="ZZZ", defaults={"name": "Home"})
        user = StaffUser.objects.create(
            email="desk@branchscope.com",
            password_hash=make_password(PASSWORD),
            role=Role.RECEPTION,
            is_active=True,
            branch=home,
        )
        StaffBranch.objects.create(staff_user=user, branch=home, is_primary=True)

    client = Client(HTTP_HOST="tenant-a.localhost")
    login = client.post(
        "/api/v1/auth/login",
        data={"email": "desk@branchscope.com", "password": PASSWORD},
        content_type="application/json",
    )
    assert login.status_code == 200, login.content
    login_ids = login.json()["user"]["branch_ids"]
    assert login_ids == [str(home.id)]

    client.cookies["refresh_token"] = login.cookies["refresh_token"].value
    refresh = client.post("/api/v1/auth/refresh")
    assert refresh.status_code == 200, refresh.content
    assert refresh.json()["user"]["branch_ids"] == login_ids
