from __future__ import annotations

import uuid

import factory
from django.utils import timezone

from apps.whatsapp.models import (
    Conversation,
    Message,
    MessageEvent,
    QuickReply,
    WhatsAppSetting,
    WhatsAppTemplate,
)
from tests.factories.base import TenantModelFactory


class WhatsAppSettingFactory(TenantModelFactory):
    class Meta:
        model = WhatsAppSetting

    phone_number_id = "100000000000001"
    display_number = "+92 300 0000000"
    is_enabled = True


class ConversationFactory(TenantModelFactory):
    class Meta:
        model = Conversation

    wa_number = factory.Sequence(lambda n: f"92300{n + 1:07d}")


class WhatsAppTemplateFactory(TenantModelFactory):
    class Meta:
        model = WhatsAppTemplate

    name = factory.Sequence(lambda n: f"template_{n + 1}")
    language = "en"
    body = "Hello {{1}}"
    param_count = 1
    is_approved = True


class QuickReplyFactory(TenantModelFactory):
    class Meta:
        model = QuickReply

    title = "Checking"
    body = "Let us check."


class MessageFactory(TenantModelFactory):
    class Meta:
        model = Message

    conversation = factory.SubFactory(ConversationFactory)
    direction = Message.Direction.IN
    sender = Message.Sender.PATIENT
    body = "Hello"
    provider_message_id = factory.LazyFunction(lambda: f"wamid.{uuid.uuid4().hex}")
    occurred_at = factory.LazyFunction(timezone.now)


class MessageEventFactory(TenantModelFactory):
    class Meta:
        model = MessageEvent

    message = factory.SubFactory(
        MessageFactory,
        direction=Message.Direction.OUT,
        sender=Message.Sender.BOT,
        provider_message_id=None,
    )
    status = MessageEvent.Status.SENDING
