"""Support ticket + changelog endpoints (Admin Foundation, Screen 2).

GET  /api/v1/support/tickets            — creator's own tickets; Owner/Manager
                                          see the lab's tickets (no prior
                                          visibility rule existed; this is the
                                          rule chosen and reported).
POST /api/v1/support/tickets            — any authenticated staff role.
GET  /api/v1/support/tickets/{id}       — same visibility rule.
GET  /api/v1/support/changelog          — entries filtered by the caller's role.

Thin views; the role policy is enforced centrally by apps.core.authorization.
No delete endpoint: tickets are kept for the audit trail (locked decision).
"""

from __future__ import annotations

import uuid
from typing import Any, cast

from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import StaffUser
from apps.accounts.role_config import Role
from apps.support.models import ChangelogEntry, SupportTicket

MANAGEMENT_ROLES = frozenset({Role.OWNER, Role.MANAGER})


def _format_error(code: str, message: str, details: Any = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        err["details"] = details
    return {"error": err}


def _ticket_payload(
    ticket: SupportTicket, *, include_body: bool = False
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "id": str(ticket.id),
        "subject": ticket.subject,
        "topic": ticket.topic,
        "status": ticket.status,
        "has_reply": bool(ticket.reply),
        "replied_at": ticket.replied_at.isoformat() if ticket.replied_at else None,
        "created_at": ticket.created_at.isoformat(),
        "updated_at": ticket.updated_at.isoformat(),
        "created_by": {
            "id": str(ticket.created_by_id),
            "display_name": ticket.created_by.display_name or ticket.created_by.email,
            "role": ticket.created_by.role,
        },
    }
    if include_body:
        payload["message"] = ticket.message
        payload["reply"] = ticket.reply
    return payload


class SupportTicketListView(APIView):
    """/api/v1/support/tickets"""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        qs = SupportTicket.objects.select_related("created_by")
        if user.role not in MANAGEMENT_ROLES:
            qs = qs.filter(created_by=user)
        rows = list(qs.order_by("-created_at")[:200])
        return Response({"results": [_ticket_payload(t) for t in rows]})

    def post(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        body = request.data if isinstance(request.data, dict) else {}
        subject_raw = body.get("subject")
        message_raw = body.get("message")
        subject = subject_raw.strip() if isinstance(subject_raw, str) else ""
        message = message_raw.strip() if isinstance(message_raw, str) else ""
        topic = body.get("topic") if isinstance(body.get("topic"), str) else None

        errors: dict[str, str] = {}
        if not subject:
            errors["subject"] = "Subject is required."
        elif len(subject) > 200:
            errors["subject"] = "Subject must not exceed 200 characters."
        if not message:
            errors["message"] = "Describe what happened."
        valid_topics = {choice for choice, _label in SupportTicket.Topic.choices}
        if topic not in valid_topics:
            errors["topic"] = "Topic is required and must be a known topic."
        if errors:
            return Response(
                _format_error(
                    "validation_error", "Ticket could not be created.", errors
                ),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        ticket = SupportTicket.objects.create(
            created_by=user, subject=subject, topic=topic or "other", message=message
        )
        return Response(
            {"ticket": _ticket_payload(ticket, include_body=True)}, status=201
        )


class SupportTicketDetailView(APIView):
    """/api/v1/support/tickets/<uuid:ticket_id>"""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request, ticket_id: uuid.UUID) -> Response:
        user = cast(StaffUser, request.user)
        qs = SupportTicket.objects.select_related("created_by")
        if user.role not in MANAGEMENT_ROLES:
            qs = qs.filter(created_by=user)
        ticket = qs.filter(pk=ticket_id).first()
        if ticket is None:
            return Response(
                _format_error("not_found", "Ticket not found."),
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response({"ticket": _ticket_payload(ticket, include_body=True)})


class ChangelogListView(APIView):
    """/api/v1/support/changelog — role-filtered, newest first."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        rows = [
            entry
            for entry in ChangelogEntry.objects.order_by("-entry_date", "-created_at")
            if not entry.roles or user.role in entry.roles
        ]
        return Response(
            {
                "results": [
                    {
                        "id": str(entry.id),
                        "version": entry.version,
                        "date": entry.entry_date.isoformat(),
                        "title_key": entry.title_key,
                        "body_key": entry.body_key,
                        "badge": entry.badge,
                        "roles": list(entry.roles),
                        "try_it_route": entry.try_it_route,
                    }
                    for entry in rows
                ]
            }
        )
