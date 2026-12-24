"""Staff Inbox API: /api/v1/whatsapp/… (Owner, Manager, Receptionist only).

Roles live in ``apps.core.authorization.ROLE_POLICY``. Messages can be listed
and created; there is no route that edits or deletes one.
"""

from __future__ import annotations

import uuid
from typing import Any, cast

from django.db.models import OuterRef, Q, QuerySet, Subquery
from rest_framework import permissions
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.models import AuditLog, StaffUser
from apps.billing.models import Invoice
from apps.branches.scope_views import BranchScopedAPIView, IsInBranchScope
from apps.patients.models import Patient, PatientContact
from apps.reports.models import Report
from apps.whatsapp import serializers as s
from apps.whatsapp import services
from apps.whatsapp.models import (
    Conversation,
    Message,
    QuickReply,
    WhatsAppSetting,
    WhatsAppTemplate,
)

PAGE = 50
MAX_PAGE = 500


def _error(code: str, message: str, status: int, details: Any = None) -> Response:
    error: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        error["details"] = details
    return Response({"error": error}, status=status)


def _actor(request: Request) -> StaffUser:
    return cast(StaffUser, request.user)


def _limit(request: Request) -> int:
    try:
        asked = int(request.query_params.get("limit", PAGE))
    except ValueError:
        return PAGE
    return max(1, min(asked, MAX_PAGE))


def visible_conversations(user: StaffUser) -> QuerySet[Conversation]:
    return Conversation.objects.scoped_to(user).select_related(
        "patient", "taken_over_by"
    )


def _with_last_message(qs: QuerySet[Conversation]) -> QuerySet[Conversation]:
    last = Message.objects.filter(conversation=OuterRef("pk")).order_by("-created_at")
    return qs.annotate(
        last_body=Subquery(last.values("body")[:1]),
        last_kind=Subquery(last.values("kind")[:1]),
        last_sender=Subquery(last.values("sender")[:1]),
    )


class _InboxView(BranchScopedAPIView):
    """Out-of-scope chats are 404; writes with no branch assigned are 403."""

    scoped_model = Conversation
    permission_classes = [permissions.IsAuthenticated, IsInBranchScope]
    scope_branch_source = None

    def conversation(self, request: Request, id: uuid.UUID) -> Conversation | None:
        return (
            _with_last_message(visible_conversations(_actor(request)))
            .filter(pk=id)
            .first()
        )

    @staticmethod
    def not_found() -> Response:
        return _error("not_found", "Conversation not found.", 404)


class SummaryView(_InboxView):
    """Numbers for the nav badge."""

    def get(self, request: Request) -> Response:
        qs = visible_conversations(_actor(request))
        return Response(
            {
                "unread": qs.filter(unread_count__gt=0).count(),
                "waiting": qs.filter(awaiting_since__isnull=False).count(),
            }
        )


class ConversationListView(_InboxView):
    def get(self, request: Request) -> Response:
        qs = visible_conversations(_actor(request))
        shown = request.query_params.get("filter", "all")
        if shown == "unread":
            qs = qs.filter(unread_count__gt=0)
        elif shown == "waiting":
            qs = qs.filter(awaiting_since__isnull=False)
        elif shown != "all":
            return _error("validation_error", "Unknown filter.", 422)
        query = request.query_params.get("q", "").strip()[:100]
        if query:
            match = Q(patient__name__icontains=query) | Q(profile_name__icontains=query)
            digits = services.canonical_number(query)
            if len(digits) >= 3:
                match |= Q(wa_number__contains=digits)
            if query.upper().startswith("MRN"):
                match |= Q(patient__mrn__icontains=query)
            qs = qs.filter(match)
        limit = _limit(request)
        rows = list(
            _with_last_message(qs).order_by("-last_message_at", "id")[: limit + 1]
        )
        return Response(
            {
                "results": [s.conversation_payload(row) for row in rows[:limit]],
                "has_more": len(rows) > limit,
            }
        )


class ConversationDetailView(_InboxView):
    def get(self, request: Request, id: uuid.UUID) -> Response:
        row = self.conversation(request, id)
        return Response(s.conversation_payload(row)) if row else self.not_found()


class MessageListView(_InboxView):
    def get(self, request: Request, id: uuid.UUID) -> Response:
        if self.conversation(request, id) is None:
            return self.not_found()
        limit = _limit(request)
        rows = list(
            Message.objects.filter(conversation_id=id)
            .select_related("staff_user")
            .prefetch_related("events")
            .order_by("-created_at", "-id")[: limit + 1]
        )
        return Response(
            {
                "results": [s.message_payload(m) for m in reversed(rows[:limit])],
                "has_more": len(rows) > limit,
            }
        )

    def post(self, request: Request, id: uuid.UUID) -> Response:
        if self.conversation(request, id) is None:
            return self.not_found()
        serializer = s.SendMessageSerializer(data=request.data)
        if not serializer.is_valid():
            return _error(
                "validation_error", "Check the message.", 422, serializer.errors
            )
        data = serializer.validated_data
        try:
            message = services.send_staff_message(
                conversation_id=id,
                actor=_actor(request),
                client_key=data["client_key"],
                body=data.get("body", ""),
                template_id=data.get("template_id"),
                params=data.get("params"),
            )
        except services.InboxError as exc:
            return _error(exc.code, exc.message, exc.status)
        return Response(s.message_payload(message), status=201)


class ConversationActionView(_InboxView):
    """POST …/read | take-over | hand-back | mark-answered."""

    action: str = ""

    def post(self, request: Request, id: uuid.UUID) -> Response:
        if self.conversation(request, id) is None:
            return self.not_found()
        actor = _actor(request)
        if self.action == "read":
            services.mark_read(id)
        elif self.action == "take-over":
            services.take_over(id, actor)
        elif self.action == "hand-back":
            services.hand_back(id, actor)
        else:
            services.mark_answered(id, actor)
        row = self.conversation(request, id)
        return Response(s.conversation_payload(row)) if row else self.not_found()


class PatientPanelView(_InboxView):
    """Registered patients behind this number, with their reports and invoices."""

    def get(self, request: Request, id: uuid.UUID) -> Response:
        row = self.conversation(request, id)
        if row is None:
            return self.not_found()
        actor = _actor(request)
        patients = _scoped(services.patients_for_number(row.wa_number), actor)
        return Response(
            {"results": [self._patient(patient, actor) for patient in patients[:10]]}
        )

    @staticmethod
    def _patient(patient: Patient, actor: StaffUser) -> dict[str, Any]:
        reports = (
            Report.objects.scoped_to(actor)
            .filter(sample__invoice__patient=patient)
            .select_related("sample")
            .order_by("-created_at")[:10]
        )
        invoices = (
            Invoice.objects.scoped_to(actor)
            .filter(patient=patient)
            .order_by("-created_at")[:10]
        )
        return {
            "id": str(patient.pk),
            "name": patient.name,
            "mrn": patient.mrn,
            "phone": patient.phone,
            # Every number that can get this patient's reports from the bot.
            "whatsapp_numbers": sorted(
                {
                    number
                    for c in patient.contacts.filter(kind=PatientContact.Kind.WHATSAPP)
                    if (number := services.canonical_number(c.value))
                    and number != services.canonical_number(patient.phone)
                }
            ),
            "opted_in": services.everyone_opted_in(
                Patient.objects.filter(pk=patient.pk)
            ),
            "reports": [
                {
                    "id": str(r.pk),
                    "accession_id": r.sample.accession_id,
                    "status": r.status,
                    "created_at": s.iso(r.created_at),
                }
                for r in reports
            ],
            "invoices": [
                {
                    "id": str(i.pk),
                    "status": i.status,
                    "total": str(i.total),
                    "created_at": s.iso(i.created_at),
                }
                for i in invoices
            ],
        }


def _scoped(patients: QuerySet[Patient], actor: StaffUser) -> QuerySet[Patient]:
    if actor.is_tenant_wide:
        return patients
    return patients.filter(branch_id__in=actor.assigned_branch_ids())


class OptInView(_InboxView):
    def post(self, request: Request, id: uuid.UUID) -> Response:
        row = self.conversation(request, id)
        if row is None:
            return self.not_found()
        serializer = s.OptInSerializer(data=request.data)
        if not serializer.is_valid():
            return _error("validation_error", "Check the form.", 422, serializer.errors)
        actor = _actor(request)
        # Only a patient who really is behind this number.
        patient = (
            _scoped(services.patients_for_number(row.wa_number), actor)
            .filter(pk=serializer.validated_data["patient_id"])
            .first()
        )
        if patient is None:
            return _error("not_found", "Patient not found.", 404)
        opted_in = serializer.validated_data["opted_in"]
        services.set_opt_in(
            conversation=row, patient=patient, opted_in=opted_in, actor=actor
        )
        return Response({"opted_in": opted_in})


def _audit_quick_reply(
    request: Request, action: str, id: uuid.UUID, title: str
) -> None:
    AuditLog.objects.create(
        actor_id=_actor(request).id,
        action=action,
        entity_type="whatsapp_quick_reply",
        entity_id=id,
        after_jsonb={"title": title},
    )


class QuickReplyListView(_InboxView):
    def get(self, request: Request) -> Response:
        rows = QuickReply.objects.order_by("sort_order", "created_at")
        return Response({"results": [s.quick_reply_payload(r) for r in rows]})

    def post(self, request: Request) -> Response:
        serializer = s.QuickReplySerializer(data=request.data)
        if not serializer.is_valid():
            return _error("validation_error", "Check the form.", 422, serializer.errors)
        if QuickReply.objects.count() >= 50:
            return _error("limit_reached", "Delete a quick reply first.", 409)
        row = QuickReply.objects.create(**serializer.validated_data)
        _audit_quick_reply(request, "whatsapp.quick_reply_added", row.pk, row.title)
        return Response(s.quick_reply_payload(row), status=201)


class QuickReplyDetailView(_InboxView):
    def delete(self, request: Request, id: uuid.UUID) -> Response:
        row = QuickReply.objects.filter(pk=id).first()
        if row is None:
            return _error("not_found", "Quick reply not found.", 404)
        title = row.title
        row.delete()
        _audit_quick_reply(request, "whatsapp.quick_reply_deleted", id, title)
        return Response(status=204)


class TemplateListView(_InboxView):
    def get(self, request: Request) -> Response:
        rows = WhatsAppTemplate.objects.filter(is_approved=True).order_by(
            "name", "language"
        )
        return Response({"results": [s.template_payload(r) for r in rows]})


class SettingView(_InboxView):
    def get(self, request: Request) -> Response:
        return Response(s.setting_payload(services.get_setting()))

    def patch(self, request: Request) -> Response:
        serializer = s.SettingSerializer(data=request.data)
        if not serializer.is_valid():
            return _error("validation_error", "Check the form.", 422, serializer.errors)
        data = serializer.validated_data
        row, _ = WhatsAppSetting.objects.get_or_create(singleton=True)
        if data.get("is_enabled") and not row.phone_number_id:
            return _error("not_connected", "No WhatsApp number is connected yet.", 409)
        before = {name: getattr(row, name) for name in data}
        for name, value in data.items():
            setattr(row, name, value)
        row.save()
        AuditLog.objects.create(
            actor_id=_actor(request).id,
            action="whatsapp.settings_changed",
            entity_type="whatsapp_setting",
            entity_id=row.pk,
            before_jsonb=before,
            after_jsonb=dict(data),
        )
        return Response(s.setting_payload(row))
