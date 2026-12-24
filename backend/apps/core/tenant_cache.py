"""The one way for tenant code to use the shared cache (Doc 04 §13.3).

Redis is shared by every lab, so isolation is in the key: each one starts with
``tenant:<schema>:``, taken from the active connection and never from the caller.
Every entry must expire. Never put patient data in a key or a value.
"""

from __future__ import annotations

from typing import Any

from django.core.cache import cache
from django.db import connection


class NoTenantError(RuntimeError):
    """Tenant cache used while no tenant schema is active."""


def _key(name: str) -> str:
    schema = str(getattr(connection, "schema_name", "") or "public")
    if schema == "public":
        raise NoTenantError("tenant_cache needs an active tenant schema")
    return f"tenant:{schema}:{name}"


def get(name: str) -> Any:
    return cache.get(_key(name))


def set(name: str, value: Any, *, seconds: int) -> None:
    if seconds <= 0:
        raise ValueError("tenant_cache entries must expire")
    cache.set(_key(name), value, timeout=seconds)


def delete(name: str) -> None:
    cache.delete(_key(name))
