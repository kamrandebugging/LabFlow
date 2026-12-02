from __future__ import annotations

import datetime

import factory

from apps.support.models import ChangelogEntry, SupportTicket
from tests.factories.base import TenantModelFactory
from tests.factories.staff_user import StaffUserFactory


class SupportTicketFactory(TenantModelFactory):
    class Meta:
        model = SupportTicket

    created_by = factory.SubFactory(StaffUserFactory)
    subject = factory.Sequence(lambda n: f"Ticket subject {n}")
    topic = SupportTicket.Topic.OTHER
    message = "Something happened in the lab."
    status = SupportTicket.Status.OPEN


class ChangelogEntryFactory(TenantModelFactory):
    class Meta:
        model = ChangelogEntry

    version = factory.Sequence(lambda n: f"seed{n}")
    entry_date = datetime.date(2026, 12, 1)
    title_key = "help:changelog.test.title"
    body_key = "help:changelog.test.body"
    badge = ChangelogEntry.Badge.NEW
    roles: list[str] = []
    try_it_route = ""
