"""The patient bot. It answers three questions and hands over the rest.

Order of checks: is the bot allowed to speak here at all → is it a medical
question → does the question need identity → does the identity match. Report
information is released only on the last step.
"""

from __future__ import annotations

import logging
import time
from datetime import timedelta

from django.core.cache import cache
from django.db.models import QuerySet
from django.utils import timezone

from apps.branches.models import Branch
from apps.patients.models import Patient, PatientConsent, PatientContact
from apps.reports.models import Report
from apps.reports.services import (
    ReportAccessService,
    ReportDeliveryService,
    ReportError,
)
from apps.samples.models import Sample
from apps.whatsapp import intents, replies
from apps.whatsapp.models import (
    REPORT_LINK_PLACEHOLDER,
    Conversation,
    Message,
    WhatsAppSetting,
)
from apps.whatsapp.phone import canonical_number
from apps.whatsapp.services import (
    answered_by_staff_since,
    current_schema,
    enqueue_send,
    get_setting,
    leave_for_staff,
    patients_for_number,
)

logger = logging.getLogger(__name__)

MAX_FAILED_LOOKUPS = 5
LOOKUP_WINDOW_SECONDS = 3600
#: Two bots talking to each other must not run up the lab's bill.
MAX_BOT_REPLIES_PER_HOUR = 20
RECENT = timedelta(days=90)
MAX_LISTED = 3

_APPROVED = (Report.Status.FINAL, Report.Status.AMENDED)


class RateLimit:
    """5 failed lookups in an hour block that sender for an hour."""

    def __init__(self, conversation: Conversation) -> None:
        # Doc 04 §13.3: tenant-prefixed, and no patient data in the cache. A
        # sender has one conversation, so its random id stands in for the number.
        base = f"tenant:{current_schema()}:whatsapp:{conversation.pk}"
        self._times_key = f"{base}:failed_at"
        self._block_key = f"{base}:blocked"

    def blocked(self) -> bool:
        try:
            return bool(cache.get(self._block_key))
        except Exception:
            return True  # cannot count, so do not answer

    def record_failure(self) -> None:
        # Any 60 minutes, not clock hours. The locked conversation row makes
        # this read-then-write safe.
        now = time.time()
        times = [
            t
            for t in cache.get(self._times_key) or []
            if t > now - LOOKUP_WINDOW_SECONDS
        ] + [now]
        cache.set(self._times_key, times, timeout=LOOKUP_WINDOW_SECONDS)
        if len(times) >= MAX_FAILED_LOOKUPS:
            cache.set(self._block_key, 1, timeout=LOOKUP_WINDOW_SECONDS)
            cache.delete(self._times_key)


def handle(message: Message, conversation: Conversation, *, read_only: bool) -> str:
    """Decide and queue one answer. ``conversation`` must be locked.

    Returns a short outcome name for logs and tests.
    """
    setting = get_setting()
    reason = _must_stay_silent(message, conversation, setting, read_only)
    if reason:
        # Paused means a person has it: the message is already marked waiting,
        # or already answered if this task ran late.
        if reason != "paused":
            leave_for_staff(conversation)
        return reason

    language = intents.detect_language(message.body, conversation.language)
    conversation.language = language
    turn = _Turn(message, conversation, language)
    intent = intents.classify_intent(message.body)

    if intent == intents.CLINICAL:
        turn.say(intent, replies.text("clinical", language), needs_staff=True)
        return "clinical_refused"
    if intent == intents.TIMINGS:
        assert setting is not None
        return turn.timings(setting)
    if intent in (intents.STATUS, intents.PDF):
        return turn.report(intent)
    leave_for_staff(conversation)
    return "left_for_staff"


def _must_stay_silent(
    message: Message,
    conversation: Conversation,
    setting: WhatsAppSetting | None,
    read_only: bool,
) -> str:
    if setting is None or not setting.is_enabled:
        return "disabled"
    if conversation.bot_paused or answered_by_staff_since(message):
        return "paused"
    if read_only:  # past-due lab: Doc 06 §12.8 pauses patient delivery
        return "read_only"
    if message.kind != "text":
        return "not_text"
    # Meta can redeliver for days; the answer must fit this message's window.
    if message.occurred_at <= timezone.now() - timedelta(hours=24):
        return "too_old"
    if RateLimit(conversation).blocked():
        return "blocked"
    recent = Message.objects.filter(
        conversation=conversation,
        sender=Message.Sender.BOT,
        created_at__gte=timezone.now() - timedelta(hours=1),
    ).count()
    if recent >= MAX_BOT_REPLIES_PER_HOUR:
        return "reply_cap"
    return ""


class _Turn:
    def __init__(
        self, message: Message, conversation: Conversation, language: str
    ) -> None:
        self.message = message
        self.conversation = conversation
        self.language = language

    def say(
        self,
        intent: str,
        body: str,
        *,
        needs_staff: bool = False,
        report: Report | None = None,
    ) -> None:
        now = timezone.now()
        reply = Message.objects.create(
            conversation=self.conversation,
            direction=Message.Direction.OUT,
            sender=Message.Sender.BOT,
            body=body,
            intent=intent,
            report=report,
            in_reply_to=self.message,
            occurred_at=now,
        )
        self.conversation.last_message_at = now
        if needs_staff:
            leave_for_staff(self.conversation)
        else:
            # Something earlier may still need a person; leave that waiting.
            if not self.conversation.needs_staff:
                self.conversation.awaiting_since = None
            self.conversation.save()
        enqueue_send(reply)

    def _t(self, key: str, **values: str) -> str:
        return replies.text(key, self.language, **values)

    # -- timings / location -------------------------------------------------

    def timings(self, setting: WhatsAppSetting) -> str:
        timings = setting.timings_en
        if self.language == "ur":
            timings = setting.timings_ur or setting.timings_en
        lines = [self._t("timings", timings=timings)] if timings else []
        branches = [
            " - ".join(p for p in (b.name, b.address, b.phone) if p)
            for b in Branch.objects.filter(deleted_at__isnull=True)
            .exclude(address__isnull=True)
            .exclude(address="")
            .order_by("created_at")[:5]
        ]
        if branches:
            lines += [self._t("location"), *branches]
        if not lines:
            leave_for_staff(self.conversation)
            return "timings_not_configured"
        self.say(intents.TIMINGS, "\n".join(lines))
        return "timings_sent"

    # -- report status / PDF ------------------------------------------------

    def report(self, intent: str) -> str:
        text = self.message.body
        if intents.is_only_reference(text):
            # "MRN-…" answering our own question continues what they asked for.
            asked = (
                Message.objects.filter(
                    conversation=self.conversation, sender=Message.Sender.BOT
                )
                .order_by("-created_at")
                .values_list("intent", flat=True)
                .first()
            )
            if asked == intents.PDF:
                intent = intents.PDF

        # Only the number on this very message counts as identity.
        patients = patients_for_number(self.message.sender_number)
        refs = intents.extract_references(text)
        if refs.mrn:
            patients = patients.filter(mrn__iexact=refs.mrn)
        if refs.accession:
            patients = patients.filter(
                invoices__samples__accession_id=refs.accession
            ).distinct()
        found = list(patients[:2])
        if not found:
            RateLimit(self.conversation).record_failure()
            self.say(intent, self._t("neutral"), needs_staff=True)
            return "lookup_failed"
        if len(found) > 1:
            self.say(intent, self._t("need_reference"))
            return "reference_requested"

        samples = _recent_samples(found[0])
        if refs.accession:
            samples = samples.filter(accession_id=refs.accession)
        if intent == intents.PDF:
            return self._pdf(found[0], samples)
        return self._status(samples)

    def _status(self, samples: QuerySet[Sample]) -> str:
        listed = list(samples[:MAX_LISTED])
        if not listed:
            self.say(intents.STATUS, self._t("nothing_recent"), needs_staff=True)
            return "nothing_recent"
        lines = [self._t("status_header")]
        ready = attention = False
        for sample in listed:
            if _approved_report(sample) is not None:
                key, ready = "status_ready", True
            elif sample.status == Sample.Status.REJECTED or _is_void(sample):
                key, attention = "status_attention", True
            else:
                key = "status_progress"
            lines.append(self._t(key, sample=sample.accession_id))
        if ready:
            lines.append(self._t("status_pdf_hint"))
        self.say(intents.STATUS, "\n".join(lines), needs_staff=attention)
        return "status_sent"

    def _pdf(self, patient: Patient, samples: QuerySet[Sample]) -> str:
        listed = list(samples[:20])
        if not listed:
            self.say(intents.PDF, self._t("nothing_recent"), needs_staff=True)
            return "nothing_recent"
        approved = [(s, r) for s in listed if (r := _approved_report(s)) is not None]
        if not approved:
            self.say(intents.PDF, self._t("not_ready"))
            return "not_ready"
        sample, report = max(
            approved, key=lambda pair: pair[1].finalised_at or pair[1].created_at
        )
        try:
            ReportDeliveryService.check_deliverable(
                report, PatientConsent.Channel.WHATSAPP.value
            )
        except ReportError as exc:  # no consent, billing hold, ...
            self.say(intents.PDF, self._t("ask_reception"), needs_staff=True)
            return exc.error_code
        self.say(
            intents.PDF,
            self._t(
                "pdf",
                sample=sample.accession_id,
                link=REPORT_LINK_PLACEHOLDER,
                days=str(ReportAccessService._validity_days()),
            ),
            report=report,
        )
        return "pdf_sent"


def _recent_samples(patient: Patient) -> QuerySet[Sample]:
    return (
        Sample.objects.filter(
            invoice__patient=patient,
            created_at__gte=timezone.now() - RECENT,
            recollections__isnull=True,
        )
        .exclude(status=Sample.Status.CANCELLED)
        .exclude(invoice__status__in=["cancelled", "voided"])
        .prefetch_related("reports")
        .order_by("-created_at")
    )


def _approved_report(sample: Sample) -> Report | None:
    for report in sample.reports.all():
        if report.status in _APPROVED and report.current_version >= 1:
            return report
    return None


def _is_void(sample: Sample) -> bool:
    return any(r.status == Report.Status.VOID for r in sample.reports.all())


def delivery_contact(patient: Patient, number: str) -> PatientContact:
    """The contact row this delivery went to (report_delivery needs one).

    A new row is a plain ``phone`` contact on purpose: a ``whatsapp`` contact
    grants access to reports, and only the lab may give that.
    """
    kinds = [PatientContact.Kind.WHATSAPP, PatientContact.Kind.PHONE]
    for contact in patient.contacts.filter(kind__in=kinds):
        if canonical_number(contact.value) == number:
            return contact
    return PatientContact.objects.create(
        patient=patient, kind=PatientContact.Kind.PHONE, value=number
    )
