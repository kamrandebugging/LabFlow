"""Support models (Admin Foundation, locked Help design 2026-12-01).

``SupportTicket`` — staff → Platform Owner help-desk tickets. Support is
internal: the tenant lab's staff write to the platform owner (Kamran); it is
never an external helpdesk. No delete endpoint exists by design.

``ChangelogEntry`` — role-filtered "What's new" entries. ``title_key`` and
``body_key`` are i18n KEYS, never free text, so the UR locale renders from a
real translation path (frontend `t()`), per the locked no-hardcoded-English
rule. Seeded by migration 0002 from REAL merged commits only.
"""

from __future__ import annotations

import uuid

from django.contrib.postgres.fields import ArrayField
from django.db import models


class SupportTicket(models.Model):
    """A support ticket raised by one staff member (tenant schema)."""

    class Topic(models.TextChoices):
        BILLING = "billing", "Billing"
        PATIENTS = "patients", "Patients"
        REPORTS = "reports", "Reports delivery"
        SAMPLES = "samples", "Samples"
        RESULTS = "results", "Results entry"
        APPROVALS = "approvals", "Approvals"
        RANGES = "ranges", "Reference ranges"
        SETTLEMENTS = "settlements", "Settlements"
        STAFF = "staff", "Staff"
        DAY_CLOSE = "day_close", "Day Close"
        LOGIN = "login", "Login & 2FA"
        OTHER = "other", "Something else"

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        IN_PROGRESS = "in_progress", "In progress"
        RESOLVED = "resolved", "Resolved"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_by = models.ForeignKey(
        "accounts.StaffUser",
        on_delete=models.PROTECT,
        related_name="support_tickets",
        db_column="created_by",
    )
    subject = models.CharField(max_length=200)
    topic = models.CharField(max_length=32, choices=Topic.choices)
    message = models.TextField()
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.OPEN
    )
    # Platform Owner reply (set via the platform API; tenant staff read it).
    reply = models.TextField(null=True, blank=True)  # noqa: DJ001
    replied_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "support_ticket"
        indexes = [
            models.Index(fields=["status"], name="idx_support_ticket_status"),
            models.Index(fields=["created_by"], name="idx_support_ticket_created_by"),
        ]

    def __str__(self) -> str:
        return f"SupportTicket({self.subject[:40]}, {self.status})"


class ChangelogEntry(models.Model):
    """One "What's new" entry, seeded from a real merged commit."""

    class Badge(models.TextChoices):
        NEW = "new", "New"
        IMPROVED = "improved", "Improved"
        FASTER = "faster", "Faster"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # Version label: the repo has no semver/tag scheme, so this is the real
    # commit short-hash (decided 2026-12-01; reported in the run notes).
    version = models.CharField(max_length=16)
    entry_date = models.DateField()
    title_key = models.CharField(max_length=128)
    body_key = models.CharField(max_length=128)
    badge = models.CharField(max_length=16, choices=Badge.choices)
    # Roles that see this entry; empty array = every role (platform entries).
    roles = ArrayField(models.CharField(max_length=32), default=list)
    # Must name a route that exists in App.tsx; "" = no Try-it button.
    try_it_route = models.CharField(max_length=128, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "changelog_entry"
        constraints = [
            models.UniqueConstraint(fields=["version"], name="uq_changelog_version"),
        ]
        indexes = [
            models.Index(fields=["entry_date"], name="idx_changelog_entry_date"),
        ]

    def __str__(self) -> str:
        return f"ChangelogEntry({self.version}, {self.badge})"
