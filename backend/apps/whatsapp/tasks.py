"""Background work: run the bot, talk to Meta, surface stuck sends."""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from celery import shared_task
from django.db import IntegrityError, transaction
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.models import AuditLog
from apps.reports.models import ReportAccessToken, ReportDelivery
from apps.whatsapp import bot
from apps.whatsapp.client import Recipient, SendError, get_client
from apps.whatsapp.models import (
    REPORT_LINK_PLACEHOLDER,
    Conversation,
    Message,
    MessageEvent,
)
from apps.whatsapp.services import (
    answered_by_staff_since,
    build_report_link,
    get_setting,
    record_failure,
    record_status,
)

logger = logging.getLogger(__name__)

STUCK_AFTER = timedelta(minutes=10)
#: The sweep runs every 5 minutes; it need not re-read all history each time.
SWEEP_BACK = timedelta(days=2)


@shared_task(name="whatsapp.process_inbound", queue="notifications", max_retries=0)
def process_inbound_task(schema_name: str, message_id: str) -> str:
    """Let the bot look at one stored patient message.

    Safe to run twice: a second bot answer to the same message is refused by a
    unique constraint. If it crashes, the message is already in the Inbox and
    marked as waiting.
    """
    from apps.core.models import Tenant
    from apps.platform.access import tenant_access_mode
    from apps.platform.features import AUTOMATED_WHATSAPP, feature_enabled

    tenant = Tenant.objects.get(schema_name=schema_name)
    if not feature_enabled(tenant, AUTOMATED_WHATSAPP):
        # Kept, and waiting for staff once WhatsApp is switched on again.
        return "switched_off"
    read_only = tenant_access_mode(tenant) == "read_only"
    with schema_context(schema_name), transaction.atomic():
        message = Message.objects.get(pk=message_id, direction=Message.Direction.IN)
        conversation = Conversation.objects.select_for_update().get(
            pk=message.conversation_id
        )
        if (
            message.kind == "reaction"
            or Message.objects.filter(in_reply_to=message).exists()
        ):
            return "skipped"
        outcome = bot.handle(message, conversation, read_only=read_only)
    logger.info("whatsapp: message %s -> %s", message_id, outcome)
    return outcome


@shared_task(name="whatsapp.send_message", queue="notifications", max_retries=0)
def send_message_task(schema_name: str, message_id: str) -> str:
    """Send one outbound message, at most once.

    The ``sending`` event is the claim and is committed before Meta is called.
    A crash in between leaves the message "sending"; the sweep then marks it
    failed. It is never re-sent automatically: a patient getting the same text
    twice is worse than staff seeing "not sent" and deciding.
    """
    from apps.platform.features import AUTOMATED_WHATSAPP, feature_enabled_here

    with schema_context(schema_name):
        message = Message.objects.select_related(
            "conversation", "template", "report"
        ).get(pk=message_id, direction=Message.Direction.OUT)
        if message.events.filter(status=MessageEvent.Status.FAILED).exists():
            return "already_failed"
        try:
            with transaction.atomic():
                # Same lock as a staff reply, so the bot cannot speak after one.
                paused = (
                    Conversation.objects.select_for_update()
                    .get(pk=message.conversation_id)
                    .bot_paused
                )
                if message.sender == Message.Sender.BOT and (
                    paused or answered_by_staff_since(message)
                ):
                    record_failure(message, "superseded")
                    return "superseded"
                MessageEvent.objects.create(
                    message=message, status=MessageEvent.Status.SENDING
                )
        except IntegrityError:
            return "already_claimed"

        setting = get_setting()
        if (
            setting is None
            or not setting.is_enabled
            or not setting.phone_number_id
            or not feature_enabled_here(AUTOMATED_WHATSAPP)
        ):
            record_failure(message, "whatsapp_disabled")
            return "failed"
        conversation = message.conversation
        recipient = Recipient(
            number=conversation.wa_number, user_id=conversation.wa_user_id
        )
        token_id = ""
        try:
            if message.template is not None:
                provider_id = get_client().send_template(
                    phone_number_id=setting.phone_number_id,
                    to=recipient,
                    name=message.template.name,
                    language=message.template.language,
                    params=message.template_params,
                )
            else:
                body = message.body
                if message.report_id is not None:
                    link, token_id = build_report_link(message)
                    body = body.replace(REPORT_LINK_PLACEHOLDER, link)
                provider_id = get_client().send_text(
                    phone_number_id=setting.phone_number_id, to=recipient, body=body
                )
        except SendError as exc:
            if token_id and exc.refused:
                ReportAccessToken.objects.filter(pk=token_id).update(
                    revoked_at=timezone.now()
                )
            record_failure(message, exc.code, exc.detail)
            return "failed"
        except Exception as exc:
            # The class only: the text could contain the patient's link.
            logger.error(
                "whatsapp: message %s not sent (%s)", message_id, type(exc).__name__
            )
            record_failure(message, "not_sent", type(exc).__name__)
            return "failed"

        sent = MessageEvent(
            message=message,
            status=MessageEvent.Status.SENT,
            provider_message_id=provider_id,
        )
        if message.report_id is not None:
            sent.report_delivery = _record_report_delivery(message, token_id)
        sent.save()
        return "sent"


def _record_report_delivery(message: Message, token_id: str) -> ReportDelivery:
    """Show the bot's delivery on the report, like any other delivery."""
    report = message.report
    assert report is not None
    asked = message.in_reply_to
    number = asked.sender_number if asked else ""
    with transaction.atomic():
        delivery = ReportDelivery.objects.create(
            report=report,
            channel=ReportDelivery.Channel.WHATSAPP,
            contact=bot.delivery_contact(report.sample.invoice.patient, number),
            status=ReportDelivery.Status.SENT,
            sent_at=timezone.now(),
        )
        AuditLog.objects.create(
            actor_id=None,
            action="report.delivery_sent",
            entity_type="report_delivery",
            entity_id=delivery.pk,
            after_jsonb={
                "delivery_id": str(delivery.pk),
                "report_id": str(report.pk),
                "channel": delivery.channel,
                "token_id": token_id,
                "whatsapp_message_id": str(message.pk),
                "event": "report.delivery_sent",
            },
        )
    return delivery


@shared_task(name="whatsapp.apply_status", queue="notifications", max_retries=0)
def apply_status_task(schema_name: str, update: dict[str, str]) -> bool:
    """Second try for a status that arrived before we saved Meta's id."""
    with schema_context(schema_name):
        return record_status(**update)


@shared_task(name="whatsapp.fail_stuck_messages", queue="notifications")
def fail_stuck_messages_task() -> dict[str, Any]:
    """Turn "never finished sending" into a visible failure."""
    from apps.core.models import Tenant

    failed = 0
    cutoff = timezone.now() - STUCK_AFTER
    for schema in Tenant.labs().values_list("schema_name", flat=True):
        try:
            with schema_context(schema):
                stuck = (
                    Message.objects.filter(
                        direction=Message.Direction.OUT,
                        created_at__lt=cutoff,
                        created_at__gt=cutoff - SWEEP_BACK,
                    )
                    .exclude(
                        events__status__in=[
                            MessageEvent.Status.SENT,
                            MessageEvent.Status.DELIVERED,
                            MessageEvent.Status.READ,
                            MessageEvent.Status.FAILED,
                        ]
                    )
                    .order_by("created_at")[:200]
                )
                for message in stuck:
                    record_failure(message, "interrupted")
                    failed += 1
        except Exception:
            logger.exception("whatsapp: stuck-message sweep failed for %s", schema)
    return {"status": "ok", "failed": failed}
