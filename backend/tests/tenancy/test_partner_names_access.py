"""Who may see a referral partner's name, and nothing more (Doc 05 §4)."""

from __future__ import annotations

from typing import Any

import pytest
from django_tenants.utils import tenant_context
from rest_framework.test import APIClient

from apps.accounts.auth_service import AuthService
from apps.accounts.models import Role
from apps.core.models import Tenant
from tests.factories.partners import ReferralPartnerFactory, SettlementFactory
from tests.factories.staff_user import StaffUserFactory

pytestmark = [pytest.mark.django_db, pytest.mark.tenancy]

NAMES_URL = "/api/v1/referral-partner-names"
OWNER_ONLY_URLS = [
    "/api/v1/referral-partners",
    "/api/v1/referral-partners/{id}",
    "/api/v1/referral-partners/{id}/rules",
    "/api/v1/referral-partners/{id}/dashboard",
]


def _client(role: str) -> APIClient:
    """Call inside the tenant's schema."""
    staff: Any = StaffUserFactory(role=role, branch=None)
    token = AuthService.create_session(user=staff, tenant_id="tenant_a")["access"]
    return APIClient(
        HTTP_HOST="tenant-a.localhost", HTTP_AUTHORIZATION=f"Bearer {token}"
    )


def test_partner_name_boundary_for_every_role(tenant_a: Tenant) -> None:
    with tenant_context(tenant_a):
        partner: Any = ReferralPartnerFactory(
            name="Dr. Tariq", phone="03001234567", email="tariq@clinic.test"
        )
        ReferralPartnerFactory(name="Dr. Closed", is_active=False)
        settlement: Any = SettlementFactory(referral_partner=partner)
        clients = {role: _client(role) for role in Role.values}

    assert APIClient(HTTP_HOST="tenant-a.localhost").get(NAMES_URL).status_code == 401

    for role, client in clients.items():
        names = client.get(NAMES_URL)
        if role in (Role.OWNER, Role.MANAGER, Role.RECEPTION):
            assert names.status_code == 200, role
            # Exact match: no contact details, rules, counts or money.
            assert names.json() == {
                "results": [{"id": str(partner.id), "name": "Dr. Tariq"}]
            }
        else:
            assert names.status_code == 403, role

        for url in OWNER_ONLY_URLS:
            expected = 200 if role == Role.OWNER else 403
            response = client.get(url.format(id=partner.id))
            assert response.status_code == expected, (role, url)

        listing = client.get("/api/v1/settlements")
        detail = client.get(f"/api/v1/settlements/{settlement.id}")
        if role in (Role.OWNER, Role.MANAGER):
            assert listing.json()["results"][0]["referral_partner_name"] == "Dr. Tariq"
            assert detail.json()["referral_partner_name"] == "Dr. Tariq"
            assert "tariq@clinic.test" not in listing.content.decode()
            assert "03001234567" not in detail.content.decode()
        else:
            assert (listing.status_code, detail.status_code) == (403, 403), role
