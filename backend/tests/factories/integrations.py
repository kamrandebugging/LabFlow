from __future__ import annotations

import factory

from apps.integrations.models import Integration, IntegrationUsage
from tests.factories.base import TenantModelFactory


class IntegrationFactory(TenantModelFactory):
    class Meta:
        model = Integration

    service_key = factory.Sequence(lambda n: f"svc_{n}")
    status = Integration.Status.OFF
    region = "Global"
    cost_per_unit_pkr = None
    cost_unit = "call"
    credentials_encrypted = "encrypted-token"
    credentials_masked = "abcd"
    is_connected = True


class IntegrationUsageFactory(TenantModelFactory):
    class Meta:
        model = IntegrationUsage

    integration = factory.SubFactory(IntegrationFactory)
    kind = "n8n_webhook"
    latency_ms = 120
    cost_pkr = None
    success = True
