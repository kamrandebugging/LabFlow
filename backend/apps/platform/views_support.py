"""Platform support-tickets surface (Admin Foundation, Screen 2 backend).

The Platform Owner reads tickets across tenants and replies. Support is
internal (tenant lab → platform owner); nothing here talks to an external
helpdesk. A platform UI for tickets is OUT of scope for this prompt — the
endpoints are the deliverable (reported).

GET  /api/v1/platform/support/tickets
POST /api/v1/platform/support/tickets/<ticket_id>/reply   (body: tenant_id,
                                                           reply, status?)
Writes are TOTP-gated like every other platform mutation.
"""

from __future__ import annotations

from typing import Any

from django_tenants.utils import schema_context
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.models import Tenant
from apps.platform.views import IsAuthenticatedPlatformUser, PlatformJWTAuthentication
from apps.platform.views_admin import _require_totp
from apps.support.models import SupportTicket


def _format_error(code: str, message: str) -> dict[str, Any]:
    return {"error": {"code": code, "message": message}}


class PlatformSupportTicketsView(APIView):
    permission_classes = [IsAuthenticatedPlatformUser]
    authentication_classes = [PlatformJWTAuthentication]

    def get(self, request: Request) -> Response:
        results: list[dict[str, Any]] = []
        tenants = Tenant.objects.exclude(schema_name="public").order_by("slug")
        for tenant in tenants:
            try:
                with schema_context(tenant.schema_name):
                    tickets = SupportTicket.objects.select_related("created_by")
                    ticket_state = request.query_params.get("status")
                    if ticket_state in SupportTicket.Status.values:
                        tickets = tickets.filter(status=ticket_state)
                    for ticket in tickets.order_by("-created_at")[:200]:
                        results.append(
                            {
                                "id": str(ticket.id),
                                "tenant_id": str(tenant.id),
                                "tenant_name": tenant.name,
                                "subject": ticket.subject,
                                "topic": ticket.topic,
                                "status": ticket.status,
                                "reply": ticket.reply,
                                "replied_at": (
                                    ticket.replied_at.isoformat()
                                    if ticket.replied_at
                                    else None
                                ),
                                "created_by": {
                                    "display_name": (
                                        ticket.created_by.display_name
                                        or ticket.created_by.email
                                    ),
                                    "email": ticket.created_by.email,
                                    "role": ticket.created_by.role,
                                },
                                "created_at": ticket.created_at.isoformat(),
                            }
                        )
            except Exception:  # a broken schema must not hide the others
                continue
        return Response({"results": results}, status=status.HTTP_200_OK)


class PlatformSupportTicketReplyView(APIView):
    permission_classes = [IsAuthenticatedPlatformUser]
    authentication_classes = [PlatformJWTAuthentication]

    def post(self, request: Request, ticket_id: str) -> Response:
        user = request.user
        totp_err = _require_totp(user)  # type: ignore[arg-type]
        if totp_err:
            return totp_err

        body = request.data if isinstance(request.data, dict) else {}
        tenant_id = body.get("tenant_id")
        reply_text = body.get("reply")
        new_status = body.get("status")
        if (
            not isinstance(tenant_id, str)
            or not isinstance(reply_text, str)
            or not reply_text.strip()
        ):
            return Response(
                _format_error("validation_error", "tenant_id and reply are required."),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        if new_status is not None and new_status not in SupportTicket.Status.values:
            return Response(
                _format_error(
                    "validation_error",
                    "status must be open, in_progress or resolved.",
                ),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        tenant = (
            Tenant.objects.filter(pk=tenant_id)
            .exclude(schema_name="public")
            .first()
        )
        if tenant is None:
            return Response(
                _format_error("not_found", "Tenant not found."),
                status=status.HTTP_404_NOT_FOUND,
            )
        from django.utils import timezone

        with schema_context(tenant.schema_name):
            ticket = SupportTicket.objects.filter(pk=ticket_id).first()
            if ticket is None:
                return Response(
                    _format_error("not_found", "Ticket not found."),
                    status=status.HTTP_404_NOT_FOUND,
                )
            ticket.reply = reply_text.strip()
            ticket.replied_at = timezone.now()
            if new_status:
                ticket.status = new_status
            elif ticket.status == SupportTicket.Status.OPEN:
                ticket.status = SupportTicket.Status.IN_PROGRESS
            ticket.save(update_fields=["reply", "replied_at", "status", "updated_at"])
        return Response({"ok": True, "ticket_id": str(ticket.id)}, status=200)
