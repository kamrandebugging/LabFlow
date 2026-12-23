"""Shared WhatsApp rules: storing, matching, sending, taking over.

Everything here runs inside one tenant's schema. Each function that changes a
conversation locks its row first, so a staff reply and the bot can never act on
the same conversation at the same time.
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

from django.conf import settings
from django.db import IntegrityError, connection, transaction
from django.db.models import F, Func, Q, QuerySet, TextField, Value
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.models import AuditLog, StaffUser
from apps.patients.models import Patient, PatientConsent, PatientContact
from apps.reports.models import ReportDelivery
from apps.whatsapp.models import (
    Conversation,
    Message,
    MessageEvent,
    WhatsAppSetting,
    WhatsAppTemplate,
)
from apps.whatsapp.phone import canonical_number, stored_variants

logger = logging.getLogger(__name__)

MAX_BODY = 4096


class InboxError(Exception):
    """A refused Inbox action: stable code + HTTP status."""

    def __init__(self, code: str, message: str, status: int = 409) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def current_schema() -> str:
    return str(getattr(connection, "schema_name", "public"))


def get_setting() -> WhatsAppSetting | None:
    return WhatsAppSetting.objects.first()


# ---------------------------------------------------------------------------
# Who does a number belong to?
# ---------------------------------------------------------------------------


def _digits(column: str) -> Func:
    return Func(
        F(column),
        Value(r"[^0-9]"),
        Value(""),
        Value("g"),
        function="regexp_replace",
        output_field=TextField(),
    )


def patients_for_number(number: str | None) -> QuerySet[Patient]:
    """Active patients registered with this exact number.

    "Registered" means the patient's own phone or a WhatsApp contact the lab
    recorded for them. An alternate ``phone`` contact is not enough: it may be a
    relative's.
    """
    variants = stored_variants(canonical_number(number))
    if not variants:
        return Patient.objects.none()
    by_contact = (
        PatientContact.objects.filter(kind=PatientContact.Kind.WHATSAPP)
        .annotate(d=_digits("value"))
        .filter(d__in=variants)
        .values("patient_id")
    )
    return (
        Patient.objects.filter(deleted_at__isnull=True)
        .annotate(d=_digits("phone"))
        .filter(Q(d__in=variants) | Q(pk__in=by_contact))
        .order_by("created_at")
    )


def everyone_opted_in(patients: QuerySet[Patient]) -> bool:
    """All of them, at least one. On a shared phone one "no" is a no."""
    wanted = set(patients.values_list("pk", flat=True))
    agreed = PatientConsent.objects.filter(
        patient_id__in=wanted,
        channel=PatientConsent.Channel.WHATSAPP,
        revoked_at__isnull=True,
    ).values_list("patient_id", flat=True)
    return bool(wanted) and wanted == set(agreed)


def _refresh_match(conversation: Conversation) -> None:
    """Point the conversation at its patient / branches, from the number."""
    matches = list(patients_for_number(conversation.wa_number))
    conversation.patient = matches[0] if len(matches) == 1 else None
    # No match keeps the old branches: what was private to a branch must not
    # open to all of them because a patient was deleted or a phone corrected.
    if matches:
        conversation.branch_ids = sorted({p.branch_id for p in matches})


def patient_numbers_changed(*numbers: str | None) -> None:
    """Call when a patient gains, changes or loses a number.

    Who may see a chat, and whose name is on it, must not wait for the next
    message from that phone.
    """
    canonical = {canonical_number(n) for n in numbers} - {""}
    if not canonical:
        return
    with transaction.atomic():
        for row in (
            Conversation.objects.select_for_update()
            .filter(wa_number__in=canonical)
            .order_by("pk")
        ):
            _refresh_match(row)
            row.save(update_fields=["patient", "branch_ids", "updated_at"])


# ---------------------------------------------------------------------------
# Inbound
# ---------------------------------------------------------------------------


def _find_conversation(number: str | None, user_id: str | None) -> Conversation:
    """The row for this sender, locked. Learns the second handle when it can."""
    qs = Conversation.objects.select_for_update()
    found = qs.filter(wa_number=number).first() if number else None
    if found is None and user_id:
        found = qs.filter(wa_user_id=user_id).first()
        # Same user id, different number: not the same phone. Keep them apart.
        if found is not None and number and found.wa_number not in (None, number):
            found = None
            user_id = None
    if found is None:
        try:
            with transaction.atomic():
                Conversation.objects.create(wa_number=number, wa_user_id=user_id)
        except IntegrityError:
            pass  # a concurrent webhook created it
        lookup = Q(wa_number=number) if number else Q(wa_user_id=user_id)
        found = qs.get(lookup)
    if number and found.wa_number is None:
        found.wa_number = number
    if (
        user_id
        and found.wa_user_id is None
        and not Conversation.objects.filter(wa_user_id=user_id).exists()
    ):
        found.wa_user_id = user_id
    return found


def store_inbound(
    *,
    number: str | None,
    user_id: str | None,
    profile_name: str,
    provider_message_id: str,
    kind: str,
    body: str,
    sent_at: datetime,
) -> Message | None:
    """Save one patient message. None when it was already saved."""
    number = canonical_number(number) or None
    now = timezone.now()
    sent_at = min(sent_at, now)
    with transaction.atomic():
        if Message.objects.filter(provider_message_id=provider_message_id).exists():
            return None
        conversation = _find_conversation(number, user_id)
        try:
            with transaction.atomic():
                message = Message.objects.create(
                    conversation=conversation,
                    direction=Message.Direction.IN,
                    sender=Message.Sender.PATIENT,
                    kind=kind,
                    body=body[:MAX_BODY],
                    sender_number=number or "",
                    provider_message_id=provider_message_id,
                    occurred_at=sent_at,
                )
        except IntegrityError:
            return None  # a concurrent redelivery won
        _refresh_match(conversation)
        if profile_name:
            conversation.profile_name = profile_name[:120]
        conversation.last_message_at = now
        # A thumbs-up is not a question and does not reopen Meta's window.
        if kind != "reaction":
            conversation.last_inbound_at = max(
                conversation.last_inbound_at or sent_at, sent_at
            )
            conversation.unread_count += 1
            if conversation.awaiting_since is None:
                conversation.awaiting_since = sent_at
        conversation.save()
        return message


def record_status(
    *,
    provider_message_id: str,
    status: str,
    error_code: str = "",
    error_detail: str = "",
) -> bool:
    """Append one of Meta's status updates. False when the id is unknown."""
    if status not in (
        MessageEvent.Status.SENT,
        MessageEvent.Status.DELIVERED,
        MessageEvent.Status.READ,
        MessageEvent.Status.FAILED,
    ):
        return True
    origin = (
        MessageEvent.objects.filter(provider_message_id=provider_message_id)
        .select_related("message")
        .first()
    )
    if origin is None:
        return False
    if status == MessageEvent.Status.FAILED:
        record_failure(origin.message, error_code, error_detail)
        if origin.report_delivery_id is not None:
            # No next_attempt_at: the retry sweep must not send it again.
            ReportDelivery.objects.filter(pk=origin.report_delivery_id).update(
                status=ReportDelivery.Status.FAILED,
                last_error=f"whatsapp:{error_code[:100]}",
                updated_at=timezone.now(),
            )
    else:
        MessageEvent.objects.bulk_create(
            [MessageEvent(message=origin.message, status=status)],
            ignore_conflicts=True,
        )
    return True


def record_failure(message: Message, code: str, detail: str = "") -> None:
    """Append a failure. A bot answer that failed needs a person.

    Unless a person already took over: then nothing is waiting because of it.
    """
    with transaction.atomic():
        conversation = Conversation.objects.select_for_update().get(
            pk=message.conversation_id
        )
        MessageEvent.objects.bulk_create(
            [
                MessageEvent(
                    message=message,
                    status=MessageEvent.Status.FAILED,
                    error_code=code[:100],
                    error_detail=detail[:500],
                )
            ],
            ignore_conflicts=True,
        )
        if message.sender == Message.Sender.BOT and not conversation.bot_paused:
            leave_for_staff(conversation)


# ---------------------------------------------------------------------------
# Waiting / takeover
# ---------------------------------------------------------------------------


def answered_by_staff_since(message: Message) -> bool:
    """A person has replied after this message, even if they then handed back."""
    return Message.objects.filter(
        conversation_id=message.conversation_id,
        sender=Message.Sender.STAFF,
        created_at__gt=message.created_at,
    ).exists()


def leave_for_staff(conversation: Conversation) -> None:
    conversation.needs_staff = True
    if conversation.awaiting_since is None:
        conversation.awaiting_since = timezone.now()
    conversation.save()


def _clear_waiting(conversation: Conversation) -> None:
    conversation.needs_staff = False
    conversation.awaiting_since = None


def _pause_bot(conversation: Conversation, actor: StaffUser) -> None:
    if conversation.bot_paused:
        return
    conversation.bot_paused = True
    conversation.taken_over_by = actor
    conversation.taken_over_at = timezone.now()
    _audit(actor, "whatsapp.taken_over", conversation.pk)


def _audit(actor: StaffUser, action: str, entity_id: uuid.UUID, **after: Any) -> None:
    AuditLog.objects.create(
        actor_id=actor.id,
        action=action,
        entity_type="whatsapp_conversation",
        entity_id=entity_id,
        after_jsonb=after or None,
    )


def take_over(conversation_id: uuid.UUID, actor: StaffUser) -> None:
    with transaction.atomic():
        conversation = Conversation.objects.select_for_update().get(pk=conversation_id)
        _pause_bot(conversation, actor)
        conversation.save()


def hand_back(conversation_id: uuid.UUID, actor: StaffUser) -> None:
    """The bot answers the NEXT patient message; it never answers old ones."""
    with transaction.atomic():
        conversation = Conversation.objects.select_for_update().get(pk=conversation_id)
        if not conversation.bot_paused:
            return
        conversation.bot_paused = False
        conversation.taken_over_by = None
        conversation.taken_over_at = None
        # Whatever is unanswered now stays a person's job.
        conversation.needs_staff = conversation.awaiting_since is not None
        conversation.save()
        _audit(actor, "whatsapp.handed_back", conversation.pk)


def mark_answered(conversation_id: uuid.UUID, actor: StaffUser) -> None:
    with transaction.atomic():
        conversation = Conversation.objects.select_for_update().get(pk=conversation_id)
        _clear_waiting(conversation)
        conversation.save()
        _audit(actor, "whatsapp.marked_answered", conversation.pk)


def mark_read(conversation_id: uuid.UUID) -> None:
    Conversation.objects.filter(pk=conversation_id, unread_count__gt=0).update(
        unread_count=0
    )


# ---------------------------------------------------------------------------
# Outbound
# ---------------------------------------------------------------------------


def enqueue_send(message: Message) -> None:
    """Send after commit. A broker outage becomes a recorded failure."""
    schema = current_schema()

    def _enqueue() -> None:
        from apps.whatsapp.tasks import send_message_task

        try:
            send_message_task.delay(schema, str(message.pk))
        except Exception:
            logger.exception("whatsapp: could not queue message %s", message.pk)
            # The commit hook may run after the caller left the lab's schema.
            with schema_context(schema):
                record_failure(message, "not_queued")

    transaction.on_commit(_enqueue)


def send_staff_message(
    *,
    conversation_id: uuid.UUID,
    actor: StaffUser,
    client_key: uuid.UUID,
    body: str = "",
    template_id: uuid.UUID | None = None,
    params: list[str] | None = None,
) -> Message:
    """A person's reply. Always silences the bot in this conversation."""
    with transaction.atomic():
        conversation = Conversation.objects.select_for_update().get(pk=conversation_id)
        repeat = Message.objects.filter(client_key=client_key).first()
        if repeat is not None:
            same = (
                repeat.conversation_id == conversation.pk
                and repeat.template_id == template_id
                and (
                    repeat.template_params == (params or [])
                    if template_id
                    else repeat.body == body
                )
            )
            if not same:
                raise InboxError("duplicate_key", "This send was already used.")
            return repeat
        setting = get_setting()
        if setting is None or not setting.is_enabled or not setting.phone_number_id:
            raise InboxError("whatsapp_disabled", "WhatsApp is not switched on.")

        template: WhatsAppTemplate | None = None
        params = params or []
        if template_id is not None:
            template = WhatsAppTemplate.objects.filter(
                pk=template_id, is_approved=True
            ).first()
            if template is None:
                raise InboxError("template_not_found", "Template not found.", 404)
            if len(params) != template.param_count:
                raise InboxError(
                    "template_params", "Fill in every blank in the template.", 422
                )
            body = render_template_body(template.body, params)
            # Outside the window the lab is starting the conversation, so the
            # patient must have opted in (Doc 03 PT-7).
            if not conversation.window_open and not everyone_opted_in(
                patients_for_number(conversation.wa_number)
            ):
                raise InboxError(
                    "opt_in_required", "This patient has not agreed to messages."
                )
        elif not conversation.window_open:
            raise InboxError(
                "window_closed",
                "The 24-hour window has closed. Send an approved template.",
            )

        now = timezone.now()
        message = Message.objects.create(
            conversation=conversation,
            direction=Message.Direction.OUT,
            sender=Message.Sender.STAFF,
            staff_user=actor,
            kind="template" if template else "text",
            body=body,
            template=template,
            template_params=params if template else [],
            client_key=client_key,
            occurred_at=now,
        )
        _pause_bot(conversation, actor)
        _clear_waiting(conversation)
        conversation.unread_count = 0
        conversation.last_message_at = now
        conversation.save()
        enqueue_send(message)
        return message


def render_template_body(body: str, params: list[str]) -> str:
    # One pass, so a value containing "{{2}}" is not expanded again.
    import re

    return re.sub(r"\{\{(\d+)\}\}", lambda m: params[int(m.group(1)) - 1], body)


def set_opt_in(
    *, conversation: Conversation, patient: Patient, opted_in: bool, actor: StaffUser
) -> None:
    """Record or withdraw the patient's agreement, as a consent row."""
    live = PatientConsent.objects.filter(
        patient=patient,
        channel=PatientConsent.Channel.WHATSAPP,
        revoked_at__isnull=True,
    )
    with transaction.atomic():
        Patient.objects.select_for_update().get(pk=patient.pk)
        if opted_in == live.exists():
            return
        if opted_in:
            PatientConsent.objects.create(
                patient=patient,
                channel=PatientConsent.Channel.WHATSAPP,
                granted_at=timezone.now(),
                granted_by=actor,
            )
        else:
            live.update(revoked_at=timezone.now())
        AuditLog.objects.create(
            actor_id=actor.id,
            action=(
                "patient.whatsapp_opt_in" if opted_in else "patient.whatsapp_opt_out"
            ),
            entity_type="patient",
            entity_id=patient.pk,
            after_jsonb={"conversation_id": str(conversation.pk)},
        )


# ---------------------------------------------------------------------------
# The report link
# ---------------------------------------------------------------------------


class UnsafeLinkError(Exception):
    """The link does not point exactly where it must."""


def assert_exact_https_host(url: str, host: str) -> None:
    """HTTPS, exactly ``host``, no port, no credentials."""
    parts = urlsplit(url)
    if (
        not host
        or parts.scheme != "https"
        or parts.netloc.lower() != host.lower()
        or "\\" in url
    ):
        raise UnsafeLinkError("link host is not allowed")


def build_report_link(message: Message) -> tuple[str, str]:
    """(link, token row id) for a bot PDF reply, minted now.

    Uses the existing patient-link flow end to end: same guards, same token,
    same public route. Both hops are checked before anything is sent: the link
    must be on this lab's own host, and the file behind it must be served from
    the configured storage host.
    """
    from django.urls import reverse

    from apps.core.models import Domain
    from apps.reports.models import ReportVersion
    from apps.reports.services import ReportDeliveryService, _mint_access_token_core
    from apps.reports.storage import ReportStorage

    report = message.report
    if report is None:
        raise UnsafeLinkError("no report on message")
    report.refresh_from_db()
    # The number may have been corrected since the bot answered.
    asked = message.in_reply_to
    if not patients_for_number(asked.sender_number if asked else None).filter(
        pk=report.sample.invoice.patient_id
    ):
        raise UnsafeLinkError("number no longer belongs to this patient")
    ReportDeliveryService.check_deliverable(
        report, PatientConsent.Channel.WHATSAPP.value
    )
    version = ReportVersion.objects.filter(
        report=report, version=report.current_version
    ).first()
    if version is None:
        raise UnsafeLinkError("report has no stored PDF")

    file_url = ReportStorage().presigned_url(version.pdf_key, expires_seconds=60)
    # Local storage answers with a path on this same host; object storage with
    # an absolute URL.
    if not file_url.startswith("/") or file_url.startswith("//"):
        assert_exact_https_host(file_url, str(settings.REPORT_STORAGE_HOST or ""))

    host = (
        Domain.objects.filter(tenant__schema_name=current_schema(), is_primary=True)
        .values_list("domain", flat=True)
        .first()
        or ""
    )
    token_row, plain = _mint_access_token_core(report)
    path = reverse("report-access", kwargs={"token": plain}, urlconf="config.urls")
    link = f"https://{host}{path}"
    assert_exact_https_host(link, host)
    # Before the send: if Meta delivers it but we never hear back, the trail
    # still shows that a working link was made.
    AuditLog.objects.create(
        actor_id=None,
        action="report.link_issued",
        entity_type="report",
        entity_id=report.pk,
        after_jsonb={
            "token_id": str(token_row.pk),
            "whatsapp_message_id": str(message.pk),
        },
    )
    return link, str(token_row.pk)
