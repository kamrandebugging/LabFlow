"""The catalogue lists must not run queries per row (they took 4.5 s)."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from typing import Any

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from django_tenants.utils import tenant_context
from rest_framework.test import APIClient

from apps.accounts.auth_service import AuthService
from apps.accounts.models import Role
from apps.catalog.models import Panel, PanelTest, TestPrice
from apps.core.models import Tenant
from tests.factories.branch import BranchFactory
from tests.factories.catalog import TestFactory as CatalogTestFactory
from tests.factories.staff_user import StaffUserFactory

pytestmark = [pytest.mark.django_db, pytest.mark.tenancy]


def _add_rows(prefix: str, count: int) -> None:
    for index in range(count):
        test: Any = CatalogTestFactory(code=f"{prefix}{index}")
        panel = Panel.objects.create(code=f"P{prefix}{index}", name=f"P{prefix}{index}")
        PanelTest.objects.create(panel=panel, test=test)
        TestPrice.objects.create(
            test=test, price=Decimal("100.00"), effective_from=timezone.now()
        )
        TestPrice.objects.create(
            panel=panel, price=Decimal("900.00"), effective_from=timezone.now()
        )


def test_catalog_lists_use_a_constant_number_of_queries(tenant_a: Tenant) -> None:
    with tenant_context(tenant_a):
        owner: Any = StaffUserFactory(role=Role.OWNER, branch=None)
        token = AuthService.create_session(user=owner, tenant_id="tenant_a")["access"]
        _add_rows("A", 2)
    client = APIClient(
        HTTP_HOST="tenant-a.localhost", HTTP_AUTHORIZATION=f"Bearer {token}"
    )

    def queries(url: str) -> int:
        with CaptureQueriesContext(
            connection,
        ) as captured:
            assert client.get(url).status_code == 200
        return len(captured)

    urls = ("/api/v1/tests", "/api/v1/panels")
    for url in urls:
        client.get(url)  # warm caches
    few = [queries(url) for url in urls]
    with tenant_context(tenant_a):
        _add_rows("B", 10)
    assert [queries(url) for url in urls] == few


def test_list_and_detail_agree_on_price_and_panels(tenant_a: Tenant) -> None:
    """The bulk path must pick the same price and panels as a single lookup."""
    now = timezone.now()
    with tenant_context(tenant_a):
        owner: Any = StaffUserFactory(role=Role.OWNER, branch=None)
        token = AuthService.create_session(user=owner, tenant_id="tenant_a")["access"]
        branch: Any = BranchFactory(code="MN1")
        priced: Any = CatalogTestFactory(code="PRICED")
        panel_only: Any = CatalogTestFactory(code="PANELONLY")
        bare: Any = CatalogTestFactory(code="BARE")
        live = Panel.objects.create(code="LIVE", name="Live")
        dead = Panel.objects.create(code="DEAD", name="Dead", is_active=False)
        for panel in (live, dead):
            PanelTest.objects.create(panel=panel, test=panel_only)
        PanelTest.objects.create(panel=dead, test=priced)
        day = timedelta(days=1)
        # Expired, current, future and branch prices: only the current counts.
        for price, start, end, at_branch in (
            ("100.00", now - 9 * day, now - 5 * day, None),
            ("200.00", now - 5 * day, None, None),
            ("300.00", now + 5 * day, None, None),
            ("400.00", now - day, None, branch),
        ):
            TestPrice.objects.create(
                test=priced,
                branch=at_branch,
                price=Decimal(price),
                effective_from=start,
                effective_to=end,
            )
        TestPrice.objects.create(
            panel=live, price=Decimal("950.00"), effective_from=now - day
        )
    client = APIClient(
        HTTP_HOST="tenant-a.localhost", HTTP_AUTHORIZATION=f"Bearer {token}"
    )

    tests = {row["code"]: row for row in client.get("/api/v1/tests").json()}
    assert (tests["PRICED"]["price"], tests["PRICED"]["is_panel_only"]) == (
        "200.00",
        False,
    )
    assert tests["PRICED"]["panel_codes"] == []
    assert tests["PANELONLY"]["price"] is None
    assert tests["PANELONLY"]["is_panel_only"] is True
    assert tests["PANELONLY"]["panel_codes"] == ["LIVE"]
    assert tests["BARE"]["is_panel_only"] is False
    for test in (priced, panel_only, bare):
        assert client.get(f"/api/v1/tests/{test.id}").json() == tests[test.code]

    panels = {row["code"]: row for row in client.get("/api/v1/panels").json()}
    assert (panels["LIVE"]["price"], panels["DEAD"]["price"]) == ("950.00", None)
    assert client.get(f"/api/v1/panels/{live.id}").json() == panels["LIVE"]
