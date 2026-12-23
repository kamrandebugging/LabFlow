"""Django system checks for webhook and admin-allowlist configuration.

A typo'd or malicious ``N8N_WEBHOOK_URL`` should fail startup, not the first
delivery (LAB-49 Phase 4.1). That check is skipped in DEBUG so local development
without n8n keeps working. An invalid ``ADMIN_ALLOWED_IPS`` is an error in every
environment.
"""

from __future__ import annotations

from typing import Any

from django.conf import settings
from django.core.checks import Error, register
from django.core.exceptions import ImproperlyConfigured


@register()
def check_outbound_webhooks(app_configs: Any, **kwargs: Any) -> list[Error]:
    if getattr(settings, "DEBUG", False):
        return []
    from apps.core.safe_fetch import UnsafeURLError, validate_configured_webhooks

    try:
        validate_configured_webhooks(resolve=False)
    except UnsafeURLError as exc:
        return [
            Error(
                f"Outbound webhook configuration is unsafe: {exc}",
                id="core.E001",
            )
        ]
    return []


@register()
def check_admin_allowlist(app_configs: Any, **kwargs: Any) -> list[Error]:
    from apps.core.ip import parse_admin_allowlist

    try:
        parse_admin_allowlist(settings.ADMIN_ALLOWED_IPS)
    except ImproperlyConfigured as exc:
        return [Error(str(exc), id="core.E002")]
    return []


@register()
def check_trusted_proxies(app_configs: Any, **kwargs: Any) -> list[Error]:
    from apps.core.ip import trusted_proxy_networks

    try:
        trusted_proxy_networks()
    except ImproperlyConfigured as exc:
        return [Error(str(exc), id="core.E003")]
    return []
