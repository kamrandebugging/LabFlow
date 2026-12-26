"""Switches the operator holds over a lab, seen from inside the lab."""

from __future__ import annotations

import re
from collections.abc import Iterator
from datetime import timedelta
from typing import Any, NamedTuple
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.db import connection
from django.urls import URLPattern, URLResolver, get_resolver
from django.utils import timezone
from django_tenants.utils import tenant_context
from rest_framework.test import APIClient

from apps.accounts.auth_service import AuthService
from apps.accounts.models import Role
from apps.core.models import Subscription, Tenant, TenantFeatureFlag
from apps.partners.tasks import generate_monthly_settlements
from apps.patients.models import Patient
from apps.platform.billing import mark_overdue
from apps.platform.features import FEATURE_NAMES, feature_for_path
from apps.reports.models import Report
from tests.factories import PlatformUserFactory
from tests.factories.branch import BranchFactory
from tests.factories.partners import ReferralPartnerFactory
from tests.factories.reports import ReportFactory
from tests.factories.samples import SampleFactory
from tests.factories.staff_user import StaffUserFactory
from tests.platform_client import OperatorClient

HOST = "tenant-a.localhost"

pytestmark = [pytest.mark.django_db, pytest.mark.tenancy]


class Lab(NamedTuple):
    tenant: Tenant
    owner: APIClient
    reception: APIClient
    branch_id: str


@pytest.fixture(autouse=True)
def _clear_cache() -> Iterator[None]:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def lab(tenant_a: Tenant) -> Lab:
    def signed_in(role: str, branch: Any) -> APIClient:
        staff: Any = StaffUserFactory(role=role, branch=branch, totp_enabled=True)
        token = AuthService.create_session(user=staff, tenant_id="tenant_a")["access"]
        return APIClient(HTTP_HOST=HOST, HTTP_AUTHORIZATION=f"Bearer {token}")

    with tenant_context(tenant_a):
        branch: Any = BranchFactory(code="SWI", name="Switch Branch")
        return Lab(
            tenant_a,
            signed_in(Role.OWNER, None),
            signed_in(Role.RECEPTION, branch),
            str(branch.id),
        )


@pytest.fixture
def operator() -> OperatorClient:
    return OperatorClient(PlatformUserFactory(totp_enabled=True))


def _new_patient(lab: Lab, **extra: Any) -> Any:
    return lab.owner.post(
        "/api/v1/patients",
        {
            "name": "Switch Patient",
            "sex": Patient.Sex.FEMALE,
            "phone": "03001234567",
            "date_of_birth": "1990-01-01",
            "branch_id": lab.branch_id,
            **extra,
        },
        format="json",
    )


def _code(response: Any) -> str:
    body = response.json()
    return str(body.get("code") or body.get("error", {}).get("code"))


def _switch(operator: OperatorClient, lab: Lab, **flags: bool) -> Any:
    return operator.put(
        f"/api/v1/platform/access/{lab.tenant.id}",
        {"feature_flags": flags},
        format="json",
        HTTP_HOST="localhost",
    )


# ------------------------------------------------------------- maintenance


def test_maintenance_stops_writes_only_while_it_is_on(
    lab: Lab, operator: OperatorClient
) -> None:
    def maintenance(on: bool) -> None:
        saved = operator.put(
            "/api/v1/platform/settings",
            {"section": "platform_toggles", "data": {"maintenance_mode": on}},
            format="json",
            HTTP_HOST="localhost",
        )
        assert saved.status_code == 200

    maintenance(True)

    refused = _new_patient(lab)
    assert (refused.status_code, _code(refused)) == (403, "maintenance_mode")
    assert "maintenance" in refused.json()["detail"]
    with tenant_context(lab.tenant):
        assert not Patient.objects.filter(name="Switch Patient").exists()
    assert lab.owner.get("/api/v1/patients").status_code == 200
    assert lab.reception.get("/api/v1/lab-status").json()["maintenance"] is True
    # No link of this lab matches, but the page itself still answers.
    link = APIClient(HTTP_HOST=HOST).get("/api/v1/report-access/unknown-token")
    assert link.status_code == 404
    # A message provider's receipt is not a person saving something.
    receipt = APIClient(HTTP_HOST=HOST).post(
        "/api/v1/settlements/delivery-callback", {}, format="json"
    )
    assert _code(receipt) != "maintenance_mode"

    maintenance(False)
    assert _new_patient(lab).status_code == 201


# -------------------------------------------------------- feature switches

FEATURE_CALLS = {
    "referral_partners": "/api/v1/referral-partners",
    "settlements": "/api/v1/settlements",
    "advanced_analytics": "/api/v1/reports/analytics",
    "automated_whatsapp": "/api/v1/whatsapp/summary",
}


@pytest.mark.parametrize(("feature", "url"), FEATURE_CALLS.items())
def test_a_switched_off_feature_is_refused_until_it_is_on_again(
    lab: Lab, operator: OperatorClient, feature: str, url: str
) -> None:
    # A lab nobody has ever set a switch for has everything.
    assert lab.owner.get(url).status_code == 200

    answer = _switch(operator, lab, **{feature: False})
    assert answer.status_code == 200, answer.content
    assert answer.json()["feature_flags"] == {
        key: key != feature for key in FEATURE_NAMES
    }

    refused = lab.owner.get(url)
    assert (refused.status_code, _code(refused)) == (403, "feature_disabled")
    assert "switched off" in refused.json()["detail"]
    assert lab.owner.get("/api/v1/lab-status").json()["features"][feature] is False
    for other, other_url in FEATURE_CALLS.items():
        if other != feature:
            assert lab.owner.get(other_url).status_code == 200, other

    _switch(operator, lab, **{feature: True})
    assert lab.owner.get(url).status_code == 200


def test_unknown_switches_are_refused(lab: Lab, operator: OperatorClient) -> None:
    assert _switch(operator, lab, teleport=True).status_code == 422
    assert not TenantFeatureFlag.objects.filter(tenant=lab.tenant).exists()


def _routes(patterns: list[Any], prefix: str = "") -> Iterator[tuple[str, Any]]:
    for pattern in patterns:
        path = prefix + str(pattern.pattern).lstrip("^")
        if isinstance(pattern, URLResolver):
            yield from _routes(pattern.url_patterns, path)
        elif isinstance(pattern, URLPattern):
            yield "/" + re.sub(r"<[^>]+>", "x", path), pattern.callback


def test_every_address_of_a_feature_has_its_switch() -> None:
    """Also those mounted twice: /api/v1/… and /api/v1/partners/…"""
    seen = set()
    for path, view in _routes(get_resolver().url_patterns):
        module = view.__module__
        if not module.startswith(("apps.partners.", "apps.whatsapp.")):
            continue
        # Provider callbacks carry their own key and only report on what was sent.
        if "delivery-callback" in path or "webhook" in path:
            continue
        assert feature_for_path(path), path
        seen.add(feature_for_path(path))
    assert seen == {"referral_partners", "settlements", "automated_whatsapp"}


def test_a_partner_cannot_be_credited_while_partners_are_off(lab: Lab) -> None:
    with tenant_context(lab.tenant):
        partner: Any = ReferralPartnerFactory()
    TenantFeatureFlag.objects.create(
        tenant=lab.tenant, flag_key="referral_partners", enabled=False
    )

    refused = _new_patient(lab, referral_partner_id=str(partner.id))

    assert (refused.status_code, _code(refused)) == (403, "feature_disabled")
    created = _new_patient(lab)
    assert created.status_code == 201
    invoice = lab.owner.post(
        "/api/v1/invoices",
        {
            "patient_id": created.json()["id"],
            "branch_id": lab.branch_id,
            "referral_partner_id": str(partner.id),
            "items": [{"test_id": str(partner.id), "qty": 1}],
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY="credit-while-off",
    )
    assert (invoice.status_code, _code(invoice)) == (403, "feature_disabled")


def test_no_report_goes_out_by_whatsapp_while_it_is_off(lab: Lab) -> None:
    with tenant_context(lab.tenant):
        report: Any = ReportFactory(
            sample=SampleFactory(branch_id=lab.branch_id), status=Report.Status.FINAL
        )
    TenantFeatureFlag.objects.create(
        tenant=lab.tenant, flag_key="automated_whatsapp", enabled=False
    )

    def deliver(channel: str) -> str:
        return _code(
            lab.owner.post(
                f"/api/v1/reports/{report.id}/deliver",
                {"channel": channel, "contact_id": str(report.id)},
                format="json",
            )
        )

    assert deliver("whatsapp") == "feature_disabled"
    assert deliver("email") != "feature_disabled"


def test_no_settlement_is_generated_for_a_lab_without_them(
    lab: Lab, tenant_b: Tenant
) -> None:
    TenantFeatureFlag.objects.create(
        tenant=lab.tenant, flag_key="settlements", enabled=False
    )
    with patch("apps.partners.tasks.generate_tenant_settlements.delay") as start:
        generate_monthly_settlements()

    started = [call.args[0] for call in start.call_args_list]
    assert tenant_b.schema_name in started
    assert lab.tenant.schema_name not in started


def test_health_counts_the_tables_of_a_lab(lab: Lab, operator: OperatorClient) -> None:
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT count(*), sum(pg_total_relation_size("
            "format('%%I.%%I', schemaname, tablename)::regclass)) "
            "FROM pg_tables WHERE schemaname = %s",
            [lab.tenant.schema_name],
        )
        tables, size = cursor.fetchone()

    health = operator.get("/api/v1/platform/health", HTTP_HOST="localhost").json()

    [row] = [x for x in health["schema_sizes"] if x["slug"] == lab.tenant.slug]
    assert (row["name"], row["table_count"], row["size_bytes"]) == (
        lab.tenant.name,
        tables,
        size,
    )


# ---------------------------------------------------------- payment banner


def test_the_owner_sees_what_is_owed_from_overdue_to_read_only(lab: Lab) -> None:
    sub = Subscription.objects.get(tenant=lab.tenant)

    def status(client: APIClient) -> Any:
        return client.get("/api/v1/lab-status").json()

    assert status(lab.owner)["payment_due"] is None

    due = timezone.localdate() - timedelta(days=1)
    Subscription.objects.filter(pk=sub.pk).update(next_due=due)
    mark_overdue()
    assert status(lab.owner)["payment_due"] == {
        "amount": "5000.00",
        "due_date": due.isoformat(),
        "read_only_from": (timezone.localdate() + timedelta(days=14)).isoformat(),
    }
    assert status(lab.owner)["read_only"] is False
    assert status(lab.reception)["payment_due"] is None
    assert _new_patient(lab).status_code == 201

    Subscription.objects.filter(pk=sub.pk).update(
        updated_at=timezone.now() - timedelta(days=15)
    )
    cache.clear()
    assert status(lab.owner)["read_only"] is True
    assert status(lab.reception)["read_only"] is True
    refused = _new_patient(lab, phone="03007654321")
    assert (refused.status_code, _code(refused)) == (403, "subscription_read_only")
    assert lab.owner.get("/api/v1/patients").status_code == 200


def test_lab_status_needs_a_signed_in_person(lab: Lab) -> None:
    assert APIClient(HTTP_HOST=HOST).get("/api/v1/lab-status").status_code == 401
