"""Request shapes (strict: unknown fields are refused) and response dicts."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from django.utils import timezone
from rest_framework import serializers

from apps.core.serializers import StrictSerializer
from apps.whatsapp.models import (
    Conversation,
    Language,
    Message,
    MessageEvent,
    QuickReply,
    WhatsAppSetting,
    WhatsAppTemplate,
)
from apps.whatsapp.services import MAX_BODY


class SendMessageSerializer(StrictSerializer):
    client_key = serializers.UUIDField()
    body = serializers.CharField(required=False, max_length=MAX_BODY)
    template_id = serializers.UUIDField(required=False)
    params = serializers.ListField(
        child=serializers.CharField(max_length=500), required=False, max_length=20
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if ("body" in attrs) == ("template_id" in attrs):
            raise serializers.ValidationError("Send either a body or a template_id.")
        if "params" in attrs and "template_id" not in attrs:
            raise serializers.ValidationError("params need a template_id.")
        if any("\n" in p or "\t" in p for p in attrs.get("params", [])):
            # Meta rejects these inside a template value.
            raise serializers.ValidationError("Template values must be one line.")
        return attrs


class OptInSerializer(StrictSerializer):
    patient_id = serializers.UUIDField()
    opted_in = serializers.BooleanField()


class QuickReplySerializer(StrictSerializer):
    title = serializers.CharField(max_length=60)
    body = serializers.CharField(max_length=1000)
    language = serializers.ChoiceField(choices=Language.choices)


class SettingSerializer(StrictSerializer):
    is_enabled = serializers.BooleanField(required=False)
    timings_en = serializers.CharField(required=False, allow_blank=True, max_length=300)
    timings_ur = serializers.CharField(required=False, allow_blank=True, max_length=300)


def iso(value: datetime | None) -> str | None:
    """Lab wall-clock time with its offset; the SPA prints it as sent."""
    return timezone.localtime(value).isoformat() if value else None


def conversation_payload(row: Conversation) -> dict[str, Any]:
    patient = row.patient
    taken_by = row.taken_over_by
    return {
        "id": str(row.pk),
        "number": row.wa_number,
        "profile_name": row.profile_name,
        "patient_name": patient.name if patient else None,
        "last_message": {
            "body": getattr(row, "last_body", None) or "",
            "kind": getattr(row, "last_kind", None) or "text",
            "sender": getattr(row, "last_sender", None),
        },
        "last_message_at": iso(row.last_message_at),
        "unread_count": row.unread_count,
        "awaiting_since": iso(row.awaiting_since),
        "needs_staff": row.needs_staff,
        "bot_paused": row.bot_paused,
        "taken_over_by": (taken_by.display_name or None) if taken_by else None,
        "window_open": row.window_open,
        "window_expires_at": iso(row.window_expires_at),
    }


#: Later in this list wins; "failed" always wins.
_RANK = [
    MessageEvent.Status.SENDING,
    MessageEvent.Status.SENT,
    MessageEvent.Status.DELIVERED,
    MessageEvent.Status.READ,
    MessageEvent.Status.FAILED,
]


def message_payload(row: Message) -> dict[str, Any]:
    status = error_code = None
    if row.direction == Message.Direction.OUT:
        events = {e.status: e for e in row.events.all()}
        status = next((s.value for s in reversed(_RANK) if s in events), "queued")
        failed = events.get(MessageEvent.Status.FAILED)
        error_code = failed.error_code if failed else None
    staff = row.staff_user
    return {
        "id": str(row.pk),
        "direction": row.direction,
        "sender": row.sender,
        "staff_name": (staff.display_name or None) if staff else None,
        "kind": row.kind,
        "body": row.body,
        "has_report_link": row.report_id is not None,
        "status": status,
        "error_code": error_code,
        "occurred_at": iso(row.occurred_at),
    }


def quick_reply_payload(row: QuickReply) -> dict[str, Any]:
    return {
        "id": str(row.pk),
        "title": row.title,
        "body": row.body,
        "language": row.language,
    }


def template_payload(row: WhatsAppTemplate) -> dict[str, Any]:
    return {
        "id": str(row.pk),
        "name": row.name,
        "language": row.language,
        "body": row.body,
        "param_count": row.param_count,
    }


def setting_payload(row: WhatsAppSetting | None) -> dict[str, Any]:
    return {
        "is_connected": bool(row and row.phone_number_id),
        "is_enabled": bool(row and row.is_enabled),
        "display_number": row.display_number if row else "",
        "timings_en": row.timings_en if row else "",
        "timings_ur": row.timings_ur if row else "",
    }
