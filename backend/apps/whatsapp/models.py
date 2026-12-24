"""WhatsApp inbox tables (tenant schema only).

Doc 02 conventions: singular snake_case tables, uuid keys, no ``tenant_id``,
no JSONB, application-enforced statuses. ``whatsapp_message`` and
``whatsapp_message_event`` are append-only (Doc 02 §6): created once, never
updated or deleted, enforced by a REVOKE and a trigger. Delivery progress is
therefore a new event row, never an edit of the message.

Patient opt-in is NOT a new table: ``patient_consent`` (channel ``whatsapp``)
already is that record (Doc 02 §5.2), and report delivery already depends on it.
"""

import uuid
from datetime import datetime, timedelta
from typing import TYPE_CHECKING

from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.db.models import Q
from django.db.models.functions import Now
from django.utils import timezone

from apps.branches.scoping import BranchScopedManager, BranchScopedQuerySet

if TYPE_CHECKING:
    from apps.accounts.models import StaffUser

#: Meta's customer-service window.
WINDOW = timedelta(hours=24)

#: Stands in for the patient link in a stored message body. The real link holds
#: a secret token, which may exist only in the message that is sent (Doc 02 §9).
REPORT_LINK_PLACEHOLDER = "{{report_link}}"


class Language(models.TextChoices):
    EN = "en", "English"
    UR = "ur", "Urdu"
    ROMAN_UR = "roman_ur", "Roman Urdu"


class WhatsAppSetting(models.Model):
    """This lab's WhatsApp connection. One row per tenant schema.

    ``phone_number_id``, ``display_number`` and ``waba_id`` are set by the
    platform operator (``manage.py configure_whatsapp``), never by the lab: a
    lab that could type its own id could claim another lab's messages.
    """

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        db_default=models.Func(function="gen_random_uuid"),
        editable=False,
    )
    singleton = models.BooleanField(default=True, db_default=True, editable=False)
    phone_number_id = models.TextField(null=True, blank=True)  # noqa: DJ001
    waba_id = models.TextField(null=True, blank=True)  # noqa: DJ001
    display_number = models.TextField(blank=True, default="", db_default="")
    is_enabled = models.BooleanField(default=False, db_default=False)
    timings_en = models.TextField(blank=True, default="", db_default="")
    timings_ur = models.TextField(blank=True, default="", db_default="")
    created_at = models.DateTimeField(auto_now_add=True, db_default=Now())
    updated_at = models.DateTimeField(auto_now=True, db_default=Now())

    class Meta:
        db_table = "whatsapp_setting"
        constraints = [
            models.UniqueConstraint(
                fields=["singleton"], name="uq_whatsapp_setting_singleton"
            ),
            models.CheckConstraint(
                condition=Q(singleton=True), name="chk_whatsapp_setting_singleton"
            ),
        ]

    def __str__(self) -> str:
        return f"WhatsAppSetting(enabled={self.is_enabled})"


class ConversationQuerySet(BranchScopedQuerySet["Conversation"]):
    def scoped_to(self, user: "StaffUser") -> "ConversationQuerySet":
        """Branch scope where one chat can belong to several branches."""
        if user.is_tenant_wide:
            return self
        assigned = list(user.assigned_branch_ids())
        if not assigned:  # BS-2: no assignment, no rows
            return self.none()
        return self.filter(Q(branch_ids=[]) | Q(branch_ids__overlap=assigned))


class ConversationManager(BranchScopedManager["Conversation"]):
    def get_queryset(self) -> ConversationQuerySet:
        return ConversationQuerySet(self.model, using=self._db)


class Conversation(models.Model):
    """One chat with one WhatsApp user."""

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        db_default=models.Func(function="gen_random_uuid"),
        editable=False,
    )
    # Canonical digits. NULL when WhatsApp hides the number (username accounts);
    # then ``wa_user_id``, Meta's business-scoped user id, is the only handle.
    wa_number = models.TextField(null=True, blank=True)  # noqa: DJ001
    wa_user_id = models.TextField(null=True, blank=True)  # noqa: DJ001
    profile_name = models.TextField(blank=True, default="", db_default="")
    # Set only when the number belongs to exactly one registered patient.
    # NULL: unknown number, or a family sharing one phone.
    patient = models.ForeignKey(
        "patients.Patient",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="whatsapp_conversations",
        db_column="patient_id",
        db_index=False,
    )
    # Branch scope (Doc 04 §8.5): the branches of every patient registered with
    # this number. Empty means the number is on no record, so any front desk may
    # answer and nobody's message is orphaned.
    branch_ids = ArrayField(models.UUIDField(), default=list, blank=True, db_default=[])
    language = models.TextField(
        choices=Language.choices, default=Language.EN, db_default=Language.EN
    )
    bot_paused = models.BooleanField(default=False, db_default=False)
    taken_over_by = models.ForeignKey(
        "accounts.StaffUser",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="taken_over_whatsapp_conversations",
        db_column="taken_over_by",
        db_index=False,
    )
    taken_over_at = models.DateTimeField(null=True, blank=True)
    # The bot could not (or may not) answer; only a person clears this.
    needs_staff = models.BooleanField(default=False, db_default=False)
    # First patient message nobody has answered yet; drives "Waiting Xm".
    awaiting_since = models.DateTimeField(null=True, blank=True)
    unread_count = models.IntegerField(default=0, db_default=0)
    last_inbound_at = models.DateTimeField(null=True, blank=True)
    last_message_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_default=Now())
    updated_at = models.DateTimeField(auto_now=True, db_default=Now())

    branch_scope_field = "branch_ids"
    objects = ConversationManager()

    class Meta:
        db_table = "whatsapp_conversation"
        constraints = [
            models.UniqueConstraint(
                fields=["wa_number"],
                condition=Q(wa_number__isnull=False),
                name="uq_whatsapp_conversation_wa_number",
            ),
            models.UniqueConstraint(
                fields=["wa_user_id"],
                condition=Q(wa_user_id__isnull=False),
                name="uq_whatsapp_conversation_wa_user_id",
            ),
            models.CheckConstraint(
                condition=Q(wa_number__isnull=False) | Q(wa_user_id__isnull=False),
                name="chk_whatsapp_conversation_has_address",
            ),
        ]
        indexes = [
            models.Index(
                fields=["-last_message_at"],
                name="idx_whatsapp_conversation_last_message_at",
            ),
            models.Index(
                fields=["patient"], name="idx_whatsapp_conversation_patient_id"
            ),
            models.Index(
                fields=["taken_over_by"],
                name="idx_whatsapp_conversation_taken_over_by",
            ),
        ]

    def __str__(self) -> str:
        return f"Conversation({self.id})"

    @property
    def window_expires_at(self) -> datetime | None:
        if self.last_inbound_at is None:
            return None
        return self.last_inbound_at + WINDOW

    @property
    def window_open(self) -> bool:
        expires = self.window_expires_at
        return expires is not None and timezone.now() < expires


class WhatsAppTemplate(models.Model):
    """A message template copied from Meta. Read-only inside LabFlow."""

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        db_default=models.Func(function="gen_random_uuid"),
        editable=False,
    )
    name = models.TextField()
    language = models.TextField()
    body = models.TextField()
    param_count = models.IntegerField(default=0, db_default=0)
    is_approved = models.BooleanField(default=False, db_default=False)
    created_at = models.DateTimeField(auto_now_add=True, db_default=Now())
    updated_at = models.DateTimeField(auto_now=True, db_default=Now())

    class Meta:
        db_table = "whatsapp_template"
        constraints = [
            models.UniqueConstraint(
                fields=["name", "language"], name="uq_whatsapp_template_name_language"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.language})"


class QuickReply(models.Model):
    """A saved answer staff can drop into the composer."""

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        db_default=models.Func(function="gen_random_uuid"),
        editable=False,
    )
    title = models.TextField()
    body = models.TextField()
    language = models.TextField(
        choices=Language.choices, default=Language.EN, db_default=Language.EN
    )
    sort_order = models.IntegerField(default=0, db_default=0)
    created_at = models.DateTimeField(auto_now_add=True, db_default=Now())
    updated_at = models.DateTimeField(auto_now=True, db_default=Now())

    class Meta:
        db_table = "whatsapp_quick_reply"

    def __str__(self) -> str:
        return self.title


class Message(models.Model):
    """One inbound or outbound message. Append-only."""

    class Direction(models.TextChoices):
        IN = "in", "Inbound"
        OUT = "out", "Outbound"

    class Sender(models.TextChoices):
        PATIENT = "patient", "Patient"
        BOT = "bot", "Bot"
        STAFF = "staff", "Staff"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        db_default=models.Func(function="gen_random_uuid"),
        editable=False,
    )
    conversation = models.ForeignKey(
        "whatsapp.Conversation",
        on_delete=models.PROTECT,
        related_name="messages",
        db_column="conversation_id",
        db_index=False,
    )
    direction = models.TextField(choices=Direction.choices)
    sender = models.TextField(choices=Sender.choices)
    staff_user = models.ForeignKey(
        "accounts.StaffUser",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="whatsapp_messages",
        db_column="staff_user_id",
        db_index=False,
    )
    # text | template | image | audio | ... (Meta's own type names)
    kind = models.TextField(default="text", db_default="text")
    body = models.TextField(blank=True, default="", db_default="")
    template = models.ForeignKey(
        "whatsapp.WhatsAppTemplate",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="messages",
        db_column="template_id",
        db_index=False,
    )
    template_params = ArrayField(
        models.TextField(), default=list, blank=True, db_default=[]
    )
    # Bot PDF replies: the approved report whose link is minted at send time.
    report = models.ForeignKey(
        "reports.Report",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="whatsapp_messages",
        db_column="report_id",
        db_index=False,
    )
    in_reply_to = models.ForeignKey(
        "self",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="replies",
        db_column="in_reply_to_id",
        db_index=False,
    )
    intent = models.TextField(blank=True, default="", db_default="")
    # Inbound only: the number Meta vouched for on THIS message, or blank when
    # it was hidden. The bot trusts nothing else as proof of identity.
    sender_number = models.TextField(blank=True, default="", db_default="")
    # Inbound only: Meta's id, the redelivery guard.
    provider_message_id = models.TextField(null=True, blank=True)  # noqa: DJ001
    # Staff sends only: the browser's id, the double-click guard.
    client_key = models.UUIDField(null=True, blank=True)
    occurred_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True, db_default=Now())

    if TYPE_CHECKING:  # django-stubs misses these on a cold mypy cache
        conversation_id: uuid.UUID
        template_id: uuid.UUID | None
        report_id: uuid.UUID | None
        events: models.Manager["MessageEvent"]

    class Meta:
        db_table = "whatsapp_message"
        constraints = [
            models.UniqueConstraint(
                fields=["provider_message_id"],
                condition=Q(provider_message_id__isnull=False),
                name="uq_whatsapp_message_provider_message_id",
            ),
            models.UniqueConstraint(
                fields=["client_key"],
                condition=Q(client_key__isnull=False),
                name="uq_whatsapp_message_client_key",
            ),
            # One bot answer per patient message, however often the task runs.
            models.UniqueConstraint(
                fields=["in_reply_to"],
                condition=Q(sender="bot"),
                name="uq_whatsapp_message_bot_in_reply_to",
            ),
        ]
        indexes = [
            models.Index(
                fields=["conversation", "-created_at"],
                name="idx_whatsapp_message_conversation_id_created_at",
            ),
            models.Index(fields=["staff_user"], name="idx_whatsapp_message_staff_user"),
            models.Index(fields=["template"], name="idx_whatsapp_message_template_id"),
            models.Index(fields=["report"], name="idx_whatsapp_message_report_id"),
        ]

    def __str__(self) -> str:
        return f"Message({self.id}) {self.direction}/{self.sender}"


class MessageEvent(models.Model):
    """What happened to an outbound message. Append-only."""

    class Status(models.TextChoices):
        SENDING = "sending", "Sending"
        SENT = "sent", "Sent"
        DELIVERED = "delivered", "Delivered"
        READ = "read", "Read"
        FAILED = "failed", "Failed"

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        db_default=models.Func(function="gen_random_uuid"),
        editable=False,
    )
    message = models.ForeignKey(
        "whatsapp.Message",
        on_delete=models.PROTECT,
        related_name="events",
        db_column="message_id",
        db_index=False,
    )
    status = models.TextField(choices=Status.choices)
    provider_message_id = models.TextField(null=True, blank=True)  # noqa: DJ001
    # "sent" on a bot PDF reply: the delivery shown on the report screen.
    report_delivery = models.ForeignKey(
        "reports.ReportDelivery",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="whatsapp_events",
        db_column="report_delivery_id",
        db_index=False,
    )
    error_code = models.TextField(blank=True, default="", db_default="")
    error_detail = models.TextField(blank=True, default="", db_default="")
    created_at = models.DateTimeField(auto_now_add=True, db_default=Now())

    if TYPE_CHECKING:  # django-stubs misses these on a cold mypy cache
        message_id: uuid.UUID
        report_delivery_id: uuid.UUID | None

    class Meta:
        db_table = "whatsapp_message_event"
        constraints = [
            # Also the send claim: only one worker can insert "sending".
            models.UniqueConstraint(
                fields=["message", "status"],
                name="uq_whatsapp_message_event_message_id_status",
            ),
        ]
        indexes = [
            models.Index(
                fields=["provider_message_id"],
                condition=Q(provider_message_id__isnull=False),
                name="idx_whatsapp_message_event_provider_message_id",
            ),
            models.Index(
                fields=["report_delivery"],
                condition=Q(report_delivery__isnull=False),
                name="idx_whatsapp_message_event_report_delivery_id",
            ),
        ]

    def __str__(self) -> str:
        return f"MessageEvent({self.message_id}: {self.status})"
