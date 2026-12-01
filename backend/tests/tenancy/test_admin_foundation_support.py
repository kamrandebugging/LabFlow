"""Admin Foundation (Prompt 1) — support tickets + changelog."""

from __future__ import annotations

from typing import Any

import pytest
from django.contrib.auth.hashers import make_password
from django.test import Client
from django_tenants.utils import schema_context

from apps.accounts.jwt_engine import mint_access_token
from apps.accounts.models import Role, StaffUser
from apps.support.models import ChangelogEntry, SupportTicket
from tests.factories.support import ChangelogEntryFactory


def _user(tenant: Any, email: str, role: str) -> StaffUser:
    return StaffUser.objects.create(
        email=email,
        password_hash=make_password("SupportSecretPass123!"),
        role=role,
        is_active=True,
    )


def _token(user: StaffUser) -> str:
    token, _, _ = mint_access_token(
        staff_user_id=user.id, tenant_slug="tenant_a", role=user.role
    )
    return token


def _client() -> Client:
    return Client(HTTP_HOST="tenant-a.localhost")


@pytest.fixture
def two_staff(tenant_a: Any) -> dict[str, StaffUser]:
    with schema_context(tenant_a.schema_name):
        return {
            "owner": _user(tenant_a, "owner@support.local", Role.OWNER),
            "reception_a": _user(
                tenant_a, "reception-a@support.local", Role.RECEPTION
            ),
            "reception_b": _user(
                tenant_a, "reception-b@support.local", Role.RECEPTION
            ),
        }


@pytest.mark.django_db
@pytest.mark.tenancy
class TestSupportTickets:
    def test_creator_can_file_and_sees_own_ticket(self, tenant_a: Any, two_staff: Any) -> None:
        with schema_context(tenant_a.schema_name):
            creator = two_staff["reception_a"]
            client = _client()
            res = client.post(
                "/api/v1/support/tickets",
                data={
                    "subject": "Printer jam",
                    "topic": "reports",
                    "message": "The label printer jams every morning.",
                },
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(creator)}",
            )
            assert res.status_code == 201, res.content
            ticket_id = res.json()["ticket"]["id"]
            assert SupportTicket.objects.get(pk=ticket_id).status == "open"

            res = client.get(
                "/api/v1/support/tickets",
                HTTP_AUTHORIZATION=f"Bearer {_token(creator)}",
            )
            subjects = [r["subject"] for r in res.json()["results"]]
            assert "Printer jam" in subjects

    def test_other_staff_cannot_see_or_read_ticket(self, tenant_a: Any, two_staff: Any) -> None:
        with schema_context(tenant_a.schema_name):
            creator = two_staff["reception_a"]
            other = two_staff["reception_b"]
            res = _client().post(
                "/api/v1/support/tickets",
                data={
                    "subject": "Private issue",
                    "topic": "billing",
                    "message": "Only I should see this.",
                },
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(creator)}",
            )
            ticket_id = res.json()["ticket"]["id"]

            res = _client().get(
                f"/api/v1/support/tickets/{ticket_id}",
                HTTP_AUTHORIZATION=f"Bearer {_token(other)}",
            )
            assert res.status_code == 404
            res = _client().get(
                "/api/v1/support/tickets",
                HTTP_AUTHORIZATION=f"Bearer {_token(other)}",
            )
            assert res.json()["results"] == []

    def test_owner_sees_lab_tickets(self, tenant_a: Any, two_staff: Any) -> None:
        with schema_context(tenant_a.schema_name):
            creator = two_staff["reception_a"]
            owner = two_staff["owner"]
            _client().post(
                "/api/v1/support/tickets",
                data={
                    "subject": "Escalation",
                    "topic": "other",
                    "message": "Need the platform owner.",
                },
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(creator)}",
            )
            res = _client().get(
                "/api/v1/support/tickets",
                HTTP_AUTHORIZATION=f"Bearer {_token(owner)}",
            )
            assert len(res.json()["results"]) == 1

    def test_validation_requires_subject_and_message(
        self, tenant_a: Any, two_staff: Any
    ) -> None:
        with schema_context(tenant_a.schema_name):
            res = _client().post(
                "/api/v1/support/tickets",
                data={"subject": "", "topic": "billing", "message": ""},
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(two_staff['reception_a'])}",
            )
            assert res.status_code == 422
            details = res.json()["error"]["details"]
            assert "subject" in details and "message" in details

    def test_unknown_topic_rejected(self, tenant_a: Any, two_staff: Any) -> None:
        with schema_context(tenant_a.schema_name):
            res = _client().post(
                "/api/v1/support/tickets",
                data={
                    "subject": "x",
                    "topic": "not_a_topic",
                    "message": "y",
                },
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(two_staff['reception_a'])}",
            )
            assert res.status_code == 422


@pytest.mark.django_db
@pytest.mark.tenancy
class TestChangelog:
    def test_seed_entries_are_real_commits(self, tenant_a: Any, two_staff: Any) -> None:
        with schema_context(tenant_a.schema_name):
            # migration 0002 seeded this tenant's schema at migrate time.
            res = _client().get(
                "/api/v1/support/changelog",
                HTTP_AUTHORIZATION=f"Bearer {_token(two_staff['owner'])}",
            )
            assert res.status_code == 200
            versions = {r["version"] for r in res.json()["results"]}
            # 62ef204 (verdict-first) and 9732192 (Exceptions/Catalog) are
            # real merged commits the seed cites.
            assert "62ef204" in versions
            assert "9732192" in versions

    def test_role_filtering_hides_other_roles_entries(
        self, tenant_a: Any, two_staff: Any
    ) -> None:
        with schema_context(tenant_a.schema_name):
            ChangelogEntryFactory.create(
                version="rxonly", roles=["pathologist"]
            )
            reception = two_staff["reception_a"]
            patho = _user(tenant_a, "patho@support.local", Role.PATHOLOGIST)
            res = _client().get(
                "/api/v1/support/changelog",
                HTTP_AUTHORIZATION=f"Bearer {_token(reception)}",
            )
            versions = {r["version"] for r in res.json()["results"]}
            assert "rxonly" not in versions

            res = _client().get(
                "/api/v1/support/changelog",
                HTTP_AUTHORIZATION=f"Bearer {_token(patho)}",
            )
            versions = {r["version"] for r in res.json()["results"]}
            assert "rxonly" in versions

    def test_empty_roles_visible_to_all(self, tenant_a: Any, two_staff: Any) -> None:
        with schema_context(tenant_a.schema_name):
            entry = ChangelogEntryFactory.create(
                version="forall", roles=[]
            )
            assert entry.roles == []
            reception = two_staff["reception_a"]
            res = _client().get(
                "/api/v1/support/changelog",
                HTTP_AUTHORIZATION=f"Bearer {_token(reception)}",
            )
            versions = {r["version"] for r in res.json()["results"]}
            assert "forall" in versions

    def test_changelog_stores_keys_not_free_text(self, tenant_a: Any) -> None:
        with schema_context(tenant_a.schema_name):
            entry = ChangelogEntry.objects.first()
            if entry is not None:
                assert entry.title_key.startswith("help:changelog.")
