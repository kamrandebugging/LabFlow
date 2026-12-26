"""Central tenant role policy — deny-by-default (LAB-49 Phase 1.3, API5 BFLA).

Every authenticated tenant route declares which roles may call it. The policy
is keyed by Django URL name (and HTTP method), not by view class, so the same
table works across the slash/no-slash route twins and can be diffed against the
live URLconf by the API-inventory command.

Enforcement lives in :class:`apps.accounts.authentication.JWTAuthentication`:
it runs for every JWT-authenticated request regardless of a view's
``permission_classes``, so a route that forgets its inline role check is still
denied. A URL name with no entry is denied (deny-by-default); public
(capability-token) routes are listed explicitly and never authenticate.

On every denial one append-only ``AuditLog`` row (``auth.access_denied``) is
written best-effort — probing leaves a trail (SE-13 second half).
"""

from __future__ import annotations

import logging
import uuid
from typing import Any, Final

logger = logging.getLogger(__name__)

ROLE_OWNER: Final[str] = "owner"
ROLE_MANAGER: Final[str] = "manager"
ROLE_RECEPTION: Final[str] = "reception"
ROLE_TECHNICIAN: Final[str] = "technician"
ROLE_PATHOLOGIST: Final[str] = "pathologist"

ALL_STAFF: frozenset[str] = frozenset(
    {ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_TECHNICIAN, ROLE_PATHOLOGIST}
)
ADMIN: frozenset[str] = frozenset({ROLE_OWNER, ROLE_MANAGER})
FRONT_DESK: frozenset[str] = frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION})
OWNER_ONLY: frozenset[str] = frozenset({ROLE_OWNER})

#: URL name -> HTTP method -> allowed roles. Names are the canonical Django
#: names; the ``*-slash`` twin is normalised before lookup.
ROLE_POLICY: Final[dict[str, dict[str, frozenset[str]]]] = {
    # --- Session / self-service (any authenticated staff member) -------------
    "auth-logout": {"POST": ALL_STAFF},
    "auth-totp-enroll": {"POST": ALL_STAFF},
    "auth-totp-enroll-confirm": {"POST": ALL_STAFF},
    "auth-totp-disable": {"POST": ALL_STAFF},
    "auth-totp-verify": {"POST": ALL_STAFF},
    "auth-sessions-list": {"GET": ALL_STAFF},
    "auth-sessions-revoke-all": {"POST": ALL_STAFF},
    "auth-session-detail": {"DELETE": ALL_STAFF},
    "auth-password-change": {"POST": ALL_STAFF},
    "auth-me": {"GET": ALL_STAFF, "PATCH": OWNER_ONLY},
    "auth-tenant": {"GET": ALL_STAFF},
    # --- Patients ------------------------------------------------------------
    # Decision (Doc 03 §6.6, recorded 2026-11-12): patient reads are all-staff
    # because technicians/pathologists need patient context for samples and
    # results. PII fields are masked per role by the serializers (Phase 5.2).
    "patient-list-create": {"GET": ALL_STAFF, "POST": FRONT_DESK},
    "patient-detail": {
        "GET": ALL_STAFF,
        "PATCH": FRONT_DESK,
        "DELETE": ADMIN,
    },
    "patient-history": {"GET": ALL_STAFF},
    # --- Catalog -------------------------------------------------------------
    "test-list-create": {"GET": ALL_STAFF, "POST": OWNER_ONLY},
    "test-detail": {"GET": ALL_STAFF, "PATCH": OWNER_ONLY, "DELETE": OWNER_ONLY},
    "test-prices": {
        "GET": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_PATHOLOGIST}),
        "POST": OWNER_ONLY,
    },
    "test-ranges": {
        "GET": ALL_STAFF,
        "POST": frozenset({ROLE_OWNER, ROLE_PATHOLOGIST}),
    },
    "test-range-detail": {
        "PATCH": frozenset({ROLE_OWNER, ROLE_PATHOLOGIST}),
    },
    "panel-list-create": {"GET": ALL_STAFF, "POST": OWNER_ONLY},
    "panel-detail": {"GET": ALL_STAFF, "PATCH": OWNER_ONLY},
    "panel-prices": {
        "GET": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_PATHOLOGIST}),
        "POST": OWNER_ONLY,
    },
    # --- Billing -------------------------------------------------------------
    "invoice-collection": {"GET": ALL_STAFF, "POST": FRONT_DESK},
    "invoice-detail": {"GET": ALL_STAFF, "PATCH": FRONT_DESK},
    "invoice-line-cancel": {"POST": ADMIN},
    "invoice-history": {"GET": ALL_STAFF},
    "invoice-credit-note": {"POST": ADMIN},
    "invoice-credit-note-void": {"POST": OWNER_ONLY},
    "invoice-cancel": {"POST": FRONT_DESK},
    "invoice-void": {"POST": OWNER_ONLY},
    "invoice-verify-pickup-code": {"POST": ALL_STAFF},
    "invoice-reissue-pickup-code": {"POST": FRONT_DESK},
    "payment-create": {"POST": FRONT_DESK},
    "day-close": {"GET": FRONT_DESK, "POST": ADMIN},
    "day-close-history": {"GET": FRONT_DESK},
    "day-close-reopen": {"POST": OWNER_ONLY},
    "day-close-approve": {"POST": ADMIN},
    # --- Samples -------------------------------------------------------------
    "sample-collection": {
        "GET": ALL_STAFF,
        "POST": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_TECHNICIAN}),
    },
    "sample-detail": {"GET": ALL_STAFF},
    "sample-label": {
        "GET": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_TECHNICIAN})
    },
    "sample-label-print": {
        "POST": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_TECHNICIAN})
    },
    "sample-labels-bulk": {
        "GET": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_TECHNICIAN})
    },
    "sample-labels-bulk-print": {
        "POST": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_TECHNICIAN})
    },
    "sample-receive": {"POST": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_TECHNICIAN})},
    "sample-reject": {
        "POST": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_TECHNICIAN})
    },
    "sample-recollect": {
        "POST": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_TECHNICIAN})
    },
    "sample-cancel": {"POST": ADMIN},
    "sample-transfer": {
        "POST": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_TECHNICIAN})
    },
    "sample-events": {"GET": ALL_STAFF},
    "sample-daily-stats": {"GET": ALL_STAFF},
    "transfer-list": {
        "GET": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_RECEPTION, ROLE_TECHNICIAN})
    },
    "transfer-receive": {
        "POST": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_TECHNICIAN})
    },
    "transfer-cancel": {"POST": ADMIN},
    "transfer-mark-lost": {"POST": ADMIN},
    "transfer-exceptions": {"GET": ADMIN},
    # --- Results -------------------------------------------------------------
    "result-entry": {
        "GET": ALL_STAFF,
        "POST": frozenset({ROLE_TECHNICIAN, ROLE_PATHOLOGIST, ROLE_OWNER}),
    },
    "previous-results": {"GET": ALL_STAFF},
    "result-list": {"GET": ALL_STAFF},
    "result-detail": {"GET": ALL_STAFF},
    "result-approve": {
        "POST": frozenset({ROLE_PATHOLOGIST, ROLE_OWNER}),
    },
    "result-withdraw": {
        "POST": frozenset({ROLE_TECHNICIAN, ROLE_PATHOLOGIST, ROLE_OWNER}),
    },
    "result-amend": {
        "POST": frozenset({ROLE_TECHNICIAN, ROLE_PATHOLOGIST, ROLE_OWNER}),
    },
    "critical-notification": {
        "POST": frozenset({ROLE_MANAGER, ROLE_PATHOLOGIST, ROLE_OWNER}),
    },
    # --- Branches ------------------------------------------------------------
    "branch-list-create": {"GET": ALL_STAFF, "POST": OWNER_ONLY},
    "branch-detail": {"PATCH": OWNER_ONLY},
    "branch-close": {"POST": OWNER_ONLY},
    "branch-reopen": {"POST": OWNER_ONLY},
    # --- Reports -------------------------------------------------------------
    "report-list": {"GET": ALL_STAFF},
    "report-analytics": {"GET": ALL_STAFF},
    "report-analytics-csv": {"GET": ALL_STAFF},
    "exceptions-list": {"GET": ALL_STAFF},
    "report-detail": {"GET": ALL_STAFF},
    "report-pdf-download": {"GET": ALL_STAFF},
    "report-regenerate": {
        "POST": frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_PATHOLOGIST}),
    },
    "report-deliver": {"POST": FRONT_DESK},
    "report-access-token-issue": {"POST": FRONT_DESK},
    "report-access-token-revoke": {"POST": ADMIN},
    # --- Settlements & partners ---------------------------------------------
    "settlement-list": {"GET": ADMIN},
    "settlement-analytics": {"GET": ADMIN},
    "settlement-draft": {"POST": OWNER_ONLY},
    "settlement-detail": {"GET": ADMIN},
    "settlement-approve": {"POST": OWNER_ONLY},
    "settlement-cancel": {"POST": OWNER_ONLY},
    "settlement-mark-paid": {"POST": OWNER_ONLY},
    "settlement-send": {"POST": OWNER_ONLY},
    "settlement-exceptions": {"GET": ADMIN},
    "settlement-statement-pdf": {"GET": ADMIN},
    "partner-collection": {"GET": OWNER_ONLY, "POST": OWNER_ONLY},
    # Names only, for the invoice and patient pickers (Doc 05 §4, RM-8).
    "partner-names": {"GET": ADMIN},
    "partner-detail": {
        "GET": OWNER_ONLY,
        "PATCH": OWNER_ONLY,
        "DELETE": OWNER_ONLY,
    },
    "partner-dashboard": {"GET": OWNER_ONLY},
    "share-ledger-list": {"GET": ADMIN},
    "rule-collection": {"GET": OWNER_ONLY, "POST": OWNER_ONLY},
    "rule-detail": {"PATCH": OWNER_ONLY},
    # --- Tenant settings -----------------------------------------------------
    "settings": {"GET": ALL_STAFF, "PATCH": ADMIN},
    "lab-status": {"GET": ALL_STAFF},
    # --- Exports -------------------------------------------------------------
    "export-request": {"POST": OWNER_ONLY},
    "export-detail": {"GET": OWNER_ONLY},
    # --- Support (Admin Foundation, Screen 2) --------------------------------
    # Visibility (own vs lab-wide) is enforced in the views; every authenticated
    # staff member may file and read their own tickets.
    "support-ticket-list": {"GET": ALL_STAFF, "POST": ALL_STAFF},
    "support-ticket-detail": {"GET": ALL_STAFF},
    "support-changelog": {"GET": ALL_STAFF},
    # --- Connected Services (Admin Foundation, Screen 5) ----------------------
    "integrations-list": {"GET": ALL_STAFF},
    "integrations-catalog": {"GET": ALL_STAFF},
    "integrations-health": {"GET": ALL_STAFF},
    "integrations-connect": {"POST": OWNER_ONLY},
    "integrations-status": {"PATCH": OWNER_ONLY},
    "integrations-test": {"POST": OWNER_ONLY},
    # --- WhatsApp Inbox -------------------------------------------------------
    # Front desk only: Technician and Pathologist have no Inbox.
    "whatsapp-summary": {"GET": FRONT_DESK},
    "whatsapp-conversations": {"GET": FRONT_DESK},
    "whatsapp-conversation": {"GET": FRONT_DESK},
    "whatsapp-messages": {"GET": FRONT_DESK, "POST": FRONT_DESK},
    "whatsapp-patient": {"GET": FRONT_DESK},
    "whatsapp-opt-in": {"POST": FRONT_DESK},
    "whatsapp-read": {"POST": FRONT_DESK},
    "whatsapp-take-over": {"POST": FRONT_DESK},
    "whatsapp-hand-back": {"POST": FRONT_DESK},
    "whatsapp-mark-answered": {"POST": FRONT_DESK},
    "whatsapp-quick-replies": {"GET": FRONT_DESK, "POST": ADMIN},
    "whatsapp-quick-reply": {"DELETE": ADMIN},
    "whatsapp-templates": {"GET": FRONT_DESK},
    "whatsapp-settings": {"GET": FRONT_DESK, "PATCH": ADMIN},
    # --- Staff management ----------------------------------------------------
    # GET is ADMIN: the Manager dashboard needs the (server-narrowed)
    # Receptionist/Technician list for the "Staff passwords" section.
    "staff-collection": {"GET": ADMIN, "POST": OWNER_ONLY},
    "staff-detail": {"GET": OWNER_ONLY, "PATCH": OWNER_ONLY},
    "staff-deactivate": {"POST": OWNER_ONLY},
    "staff-reactivate": {"POST": OWNER_ONLY},
    "staff-reset-password": {"POST": ADMIN},
    "staff-totp-reset": {"POST": ADMIN},
    "staff-enrollment-revoke": {"POST": ADMIN},
    "staff-enrollment-pending": {"GET": ADMIN},
    "staff-branches": {"GET": ADMIN, "PUT": OWNER_ONLY},
    # --- Staff today stats + role matrix (Admin Foundation, Screen 3) --------
    "staff-stats": {"GET": ADMIN},
    "staff-role-matrix": {"GET": ADMIN},
}

#: Routes whose credential is a capability token or a shared callback key, not
#: a staff JWT. They never reach the role policy; listed so the structural test
#: can prove the omission is deliberate.
PUBLIC_URL_NAMES: Final[frozenset[str]] = frozenset(
    {
        "auth-login",
        "auth-refresh",
        "auth-totp-verify",
        "auth-password-reset-request",
        "auth-password-reset-confirm",
        # Enrollment: public redemption, and the session-gated
        # steps (set-password, totp, totp/confirm, complete). None of these
        # authenticate as staff via the access JWT — the four session steps use
        # the dedicated enrollment-session header — so they are outside the
        # staff ROLE_POLICY by design (explicit public status, not an omission).
        "auth-enroll-redeem-code",
        "auth-enroll-redeem-link",
        "auth-enroll-set-password",
        "auth-enroll-totp",
        "auth-enroll-totp-confirm",
        "auth-enroll-complete",
        "report-access",
        "report-file-download",
        "export-download",
        "settlement-delivery-callback",
        "webhook-notification-callback",
        "webhook-report-delivery-callback",
        "webhook-settlement-delivery-callback",
        "demo-requests-capture",
        # Meta's webhook: the credential is X-Hub-Signature-256.
        "whatsapp-webhook",
        # platform (apex) and infrastructure routes
        "public-healthz",
        "public-readyz",
        "internal-tls-check",
        "schema",
        "swagger-ui",
        "redoc",
    }
)


def normalize_url_name(url_name: str | None) -> str:
    """Strip the route-twin suffix (``-slash``) from a Django URL name."""
    if not url_name:
        return ""
    return url_name[: -len("-slash")] if url_name.endswith("-slash") else url_name


def allowed_roles_for(url_name: str | None, method: str) -> frozenset[str] | None:
    """Return the allowed role set, or None when the route has no policy."""
    entry = ROLE_POLICY.get(normalize_url_name(url_name))
    if entry is None:
        return None
    return entry.get(method.upper())


def is_role_allowed(user: Any, request: Any) -> bool:
    """True when ``user`` may call this URL name + method.

    Deny-by-default: an authenticated route with no policy entry is refused.
    """
    resolver_match = getattr(request, "resolver_match", None)
    url_name = getattr(resolver_match, "url_name", None)
    allowed = allowed_roles_for(url_name, getattr(request, "method", "GET"))
    if allowed is None:
        return False
    return getattr(user, "role", None) in allowed


def _audit_denial(
    user: Any, request: Any, *, action: str = "auth.access_denied"
) -> None:
    """Best-effort append-only denial row; never block the 403 response.

    Deduplicated per (actor, route, method) for 60 seconds so a probing loop
    cannot inflate the audit table without bound (security review 2026-11-12).
    """
    try:
        from django.core.cache import cache

        resolver_match = getattr(request, "resolver_match", None)
        url_name = getattr(resolver_match, "url_name", None) or ""
        method = getattr(request, "method", "") or ""
        actor_id = getattr(user, "id", None)
        dedupe_key = f"auth:denial-audit:{action}:{actor_id}:{url_name}:{method}"
        if not cache.add(dedupe_key, "1", timeout=60):
            return
    except Exception:  # cache outage: still write the first row
        pass
    try:
        from apps.accounts.models import AuditLog

        AuditLog.objects.create(
            actor_id=actor_id,
            action=action,
            entity_type="route",
            entity_id=actor_id if actor_id else uuid.uuid4(),
            after_jsonb={
                "url_name": url_name,
                "method": method,
                "role": getattr(user, "role", None),
                "path": getattr(request, "path", ""),
            },
            ip=_client_ip(request),
            user_agent=(getattr(request, "META", {}) or {}).get("HTTP_USER_AGENT", ""),
        )
    except Exception as exc:  # pragma: no cover - audit must never mask the 403
        logger.warning("Failed to write role-denial audit row: %s", exc)


def _client_ip(request: Any) -> str | None:
    from apps.core.ip import client_ip_or_blank

    return client_ip_or_blank(request)


def enforce_role_policy(user: Any, request: Any) -> None:
    """Raise ``RoleDenied`` (and audit) when the role policy denies."""
    if is_role_allowed(user, request):
        return
    resolver_match = getattr(request, "resolver_match", None)
    url_name = normalize_url_name(getattr(resolver_match, "url_name", None))
    method = (getattr(request, "method", "") or "").upper()
    entry = ROLE_POLICY.get(url_name)
    action = (
        "auth.policy_missing_method"
        if entry is not None and method not in entry
        else "auth.access_denied"
    )
    _audit_denial(user, request, action=action)
    from apps.core.exceptions import RoleDenied

    raise RoleDenied()
