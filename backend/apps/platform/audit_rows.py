"""How the console shows ``platform_audit``: one shape for every list of it."""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any, Final

from django.db.models import QuerySet

from apps.core.models import PlatformAudit, PlatformUser

#: Written on every token refresh, every few minutes. It is still recorded, and
#: is shown when it is asked for by name.
NOISE: Final[tuple[str, ...]] = ("auth.session_refreshed",)


def visible_audits() -> QuerySet[PlatformAudit]:
    """Newest first, without the routine rows that bury the real events."""
    return PlatformAudit.objects.exclude(action__in=NOISE).order_by("-at", "-id")


def audit_rows(audits: Iterable[PlatformAudit]) -> list[dict[str, Any]]:
    """``actor_email`` is None for the system, a visitor, or a removed operator."""
    audits = list(audits)
    emails = dict(
        PlatformUser.objects.filter(
            id__in={a.actor_id for a in audits if a.actor_id}
        ).values_list("id", "email")
    )
    return [
        {
            "id": str(a.id),
            "actor_id": str(a.actor_id) if a.actor_id else None,
            "actor_email": emails.get(a.actor_id) if a.actor_id else None,
            "action": a.action,
            "entity_type": a.entity_type,
            "entity_id": str(a.entity_id) if a.entity_id else None,
            "before": a.before_jsonb,
            "after": a.after_jsonb,
            "ip": str(a.ip) if a.ip else None,
            "at": a.at.isoformat() if a.at else None,
        }
        for a in audits
    ]
