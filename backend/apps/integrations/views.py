"""Connected Services endpoints (Admin Foundation, Screen 5).

GET   /api/v1/integrations                 — connected services + measured metrics.
GET   /api/v1/integrations/catalog        — connectable services (static catalog).
GET   /api/v1/integrations/health         — aggregate health for pill + Alerts.
POST  /api/v1/integrations/<key>/connect  — Owner only: validate fields, run a
                                            REAL test, then store (status=off).
PATCH /api/v1/integrations/<key>          — Owner only: status only.
POST  /api/v1/integrations/<key>/test     — Owner only: real test with stored creds.

Connect NEVER charges anything and NEVER auto-enables: a newly connected
service is created in ``off`` state; the Owner switches it on deliberately.
"""

from __future__ import annotations

from typing import Any, cast

from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import AuditLog, StaffUser
from apps.accounts.role_config import Role
from apps.integrations import crypto, services
from apps.integrations.catalog import SERVICE_CATALOG
from apps.integrations.models import Integration

OWNER_ONLY_MESSAGE = "Only the Lab Owner may manage connected services."


def _format_error(code: str, message: str, details: Any = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        err["details"] = details
    return {"error": err}


def _forbidden() -> Response:
    return Response(
        _format_error("forbidden", OWNER_ONLY_MESSAGE),
        status=status.HTTP_403_FORBIDDEN,
    )


def _is_owner(user: StaffUser) -> bool:
    return user.role == Role.OWNER


def _row_payload(row: Integration, metrics: dict[str, Any] | None) -> dict[str, Any]:
    m = metrics or {}
    return {
        "service_key": row.service_key,
        "status": row.status,
        "region": row.region,
        "cost_per_unit_pkr": (
            str(row.cost_per_unit_pkr) if row.cost_per_unit_pkr is not None else None
        ),
        "cost_unit": row.cost_unit,
        "credentials_configured": row.credentials_configured,
        "credentials_masked": row.credentials_masked,
        "calls_today": m.get("calls_today"),
        "cost_today": (
            str(m["cost_today"]) if m.get("cost_today") is not None else None
        ),
        "median_latency_ms": m.get("median_latency_ms"),
        "uptime": m.get("uptime"),
    }


class IntegrationListView(APIView):
    """GET /api/v1/integrations — connected services with real measurements."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        rows = list(Integration.objects.filter(is_connected=True))
        metrics = services.today_metrics(rows)
        return Response(
            {
                "results": [
                    _row_payload(row, metrics.get(row.service_key)) for row in rows
                ]
            }
        )


class IntegrationCatalogView(APIView):
    """GET /api/v1/integrations/catalog — connectable services."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        connected_keys = set(
            Integration.objects.filter(is_connected=True).values_list(
                "service_key", flat=True
            )
        )
        results = []
        for key, entry in SERVICE_CATALOG.items():
            if key in connected_keys:
                continue  # connected services live on the Connected tab only
            results.append(
                {
                    "service_key": key,
                    "available": entry.available,
                    "region": entry.region,
                    "cost_per_unit_pkr": (
                        str(entry.cost_per_unit_pkr)
                        if entry.cost_per_unit_pkr is not None
                        else None
                    ),
                    "cost_unit": entry.cost_unit,
                    "credential_fields": [
                        {"name": f[0], "required": f[1], "secret": f[2]}
                        for f in entry.credential_fields
                    ],
                }
            )
        return Response({"results": results})


class IntegrationHealthView(APIView):
    """GET /api/v1/integrations/health — aggregate for the top pill + Alerts."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        rows = list(Integration.objects.filter(is_connected=True))
        if not rows:
            state = "none"
        elif any(r.status == Integration.Status.OFF for r in rows):
            state = "off"
        elif any(r.status == Integration.Status.LIMITED for r in rows):
            state = "limited"
        else:
            state = "on"
        return Response(
            {
                "state": state,
                "connected": len(rows),
                "troubled": [
                    {"service_key": r.service_key, "status": r.status}
                    for r in rows
                    if r.status in (Integration.Status.LIMITED, Integration.Status.OFF)
                ],
            }
        )


class IntegrationConnectView(APIView):
    """POST /api/v1/integrations/<service_key>/connect — Owner only."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, service_key: str) -> Response:
        user = cast(StaffUser, request.user)
        if not _is_owner(user):
            return _forbidden()
        entry = SERVICE_CATALOG.get(service_key)
        if entry is None:
            return Response(
                _format_error("not_found", "Unknown service."),
                status=status.HTTP_404_NOT_FOUND,
            )
        if not entry.available:
            return Response(
                _format_error(
                    "integration_service_unavailable",
                    "This service cannot be connected from LabFlow yet.",
                ),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        if Integration.objects.filter(service_key=service_key).exists():
            return Response(
                _format_error(
                    "integration_already_connected",
                    "This service is already connected.",
                ),
                status=status.HTTP_409_CONFLICT,
            )

        body = request.data if isinstance(request.data, dict) else {}
        creds_raw = body.get("credentials")
        creds = creds_raw if isinstance(creds_raw, dict) else {}

        errors: dict[str, str] = {}
        for field_name, required, _secret in entry.credential_fields:
            value = creds.get(field_name)
            if required and not (isinstance(value, str) and value.strip()):
                errors[field_name] = "This field is required."
        if errors:
            return Response(
                _format_error(
                    "validation_error", "Credentials are incomplete.", errors
                ),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        clean = {k: str(v).strip() for k, v in creds.items()}
        # Real test FIRST — nothing is stored until it passes (5.3).
        # dry_run=True answers the wizard's "Test connection" step: run the
        # real call, return the real result, save nothing.
        dry_run = body.get("dry_run") is True
        ok, latency, error = services.run_test_connection(service_key, clean)
        if not ok:
            return Response(
                _format_error(
                    "test_connection_failed",
                    error or "Test connection failed.",
                    {"latency_ms": latency},
                ),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        if dry_run:
            return Response(
                {"test": {"ok": True, "latency_ms": latency}},
                status=status.HTTP_200_OK,
            )

        secret_value = next(
            (
                clean.get(f[0], "")
                for f in entry.credential_fields
                if f[2] and clean.get(f[0])
            ),
            "",
        )
        row = Integration.objects.create(
            service_key=service_key,
            status=Integration.Status.OFF,  # connect never auto-enables (5.3)
            region=entry.region,
            cost_per_unit_pkr=entry.cost_per_unit_pkr,
            cost_unit=entry.cost_unit,
            credentials_encrypted=crypto.encrypt_credentials(clean),
            credentials_masked=crypto.mask(secret_value),
            last_latency_ms=latency,
        )
        AuditLog.objects.create(
            actor_id=user.id,
            action="integration.connected",
            entity_type="integration",
            entity_id=row.id,
            after_jsonb={"service_key": service_key, "test_latency_ms": latency},
        )
        return Response(
            {
                "integration": _row_payload(row, {}),
                "test": {"ok": True, "latency_ms": latency},
            },
            status=status.HTTP_201_CREATED,
        )


class IntegrationStatusView(APIView):
    """PATCH /api/v1/integrations/<service_key> — Owner only, status only."""

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request: Request, service_key: str) -> Response:
        user = cast(StaffUser, request.user)
        if not _is_owner(user):
            return _forbidden()
        row = Integration.objects.filter(service_key=service_key).first()
        if row is None:
            return Response(
                _format_error("not_found", "Service is not connected."),
                status=status.HTTP_404_NOT_FOUND,
            )
        body = request.data if isinstance(request.data, dict) else {}
        new_status = body.get("status")
        valid = {choice for choice, _label in Integration.Status.choices}
        if new_status not in valid:
            return Response(
                _format_error(
                    "validation_error", "status must be on, limited or off."
                ),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        previous = row.status
        row.status = new_status
        row.save(update_fields=["status", "updated_at"])
        AuditLog.objects.create(
            actor_id=user.id,
            action="integration.status_changed",
            entity_type="integration",
            entity_id=row.id,
            before_jsonb={"status": previous},
            after_jsonb={"status": new_status},
        )
        metrics = services.today_metrics([row])
        return Response(
            {"integration": _row_payload(row, metrics.get(row.service_key))}
        )


class IntegrationTestView(APIView):
    """POST /api/v1/integrations/<service_key>/test — Owner only, real call."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, service_key: str) -> Response:
        user = cast(StaffUser, request.user)
        if not _is_owner(user):
            return _forbidden()
        row = Integration.objects.filter(service_key=service_key).first()
        if row is None:
            return Response(
                _format_error("not_found", "Service is not connected."),
                status=status.HTTP_404_NOT_FOUND,
            )
        creds = crypto.decrypt_credentials(row.credentials_encrypted)
        ok, latency, error = services.run_test_connection(service_key, creds)
        if ok:
            services.log_usage(
                row, kind=f"{service_key}_test", latency_ms=latency, success=True
            )
        return Response(
            {"ok": ok, "latency_ms": latency, "error": error},
            status=status.HTTP_200_OK if ok else status.HTTP_422_UNPROCESSABLE_ENTITY,
        )
