"""Connected Services models (Admin Foundation, Screen 5).

``Integration`` — one row per connected service in a tenant schema. A service
that has never been connected has NO row; it lives only in the static catalog
(``apps/integrations/catalog.py``) as a "Coming soon"/connectable card.

Secrets (rule 7): the credential secret is stored Fernet-encrypted via the
repo's existing encrypted-secret handling (``LABFLOW_TOTP_ENCRYPTION_KEY``,
same pattern as ``StaffUser.totp_secret_encrypted``) — never plaintext, never
logged. ``credentials_masked`` keeps the last 4 characters only, for display.

``IntegrationUsage`` — the single source for "Calls today", "Cost today",
"Slowest" and "Answers in". Nothing is ever written here that did not really
happen: one row per measured outbound call, with the measured latency.
"""

from __future__ import annotations

import uuid

from django.db import models


class Integration(models.Model):
    """A service this lab has connected (tenant schema)."""

    class Status(models.TextChoices):
        ON = "on", "On"
        LIMITED = "limited", "Limited"
        OFF = "off", "Off"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    service_key = models.CharField(max_length=32)
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.OFF
    )
    region = models.CharField(max_length=16)
    cost_per_unit_pkr = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True
    )
    cost_unit = models.CharField(max_length=16, blank=True, default="")
    credentials_encrypted = models.TextField(null=True, blank=True)  # noqa: DJ001
    credentials_masked = models.CharField(max_length=8, blank=True, default="")
    is_connected = models.BooleanField(default=True)
    last_health_check_at = models.DateTimeField(null=True, blank=True)
    last_latency_ms = models.IntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "integration"
        constraints = [
            models.UniqueConstraint(
                fields=["service_key"], name="uq_integration_service_key"
            ),
        ]

    def __str__(self) -> str:
        return f"Integration({self.service_key}, {self.status})"

    @property
    def credentials_configured(self) -> bool:
        return bool(self.credentials_encrypted)


class IntegrationUsage(models.Model):
    """One measured outbound call/message through a connected service."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    integration = models.ForeignKey(
        Integration,
        on_delete=models.CASCADE,
        related_name="usage",
        db_column="integration_id",
    )
    occurred_at = models.DateTimeField(auto_now_add=True)
    kind = models.CharField(max_length=32)
    latency_ms = models.IntegerField(null=True, blank=True)
    cost_pkr = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True
    )
    success = models.BooleanField(default=True)

    class Meta:
        db_table = "integration_usage"
        indexes = [
            models.Index(fields=["occurred_at"], name="idx_usage_occurred_at"),
            models.Index(fields=["integration"], name="idx_usage_integration"),
        ]

    def __str__(self) -> str:
        return f"IntegrationUsage({self.integration_id}, {self.kind})"
