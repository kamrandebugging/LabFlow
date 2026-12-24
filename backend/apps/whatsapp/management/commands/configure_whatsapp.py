"""Connect one lab to its WhatsApp number (platform operator only)."""

from __future__ import annotations

from typing import Any

from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction
from django_tenants.utils import schema_context

from apps.core.models import Tenant, WhatsAppNumber
from apps.whatsapp.models import QuickReply, WhatsAppSetting

STARTER_REPLIES = (
    ("Checking", "Let us check and get back to you here.", "en"),
    ("Send MRN", "Please send the MRN printed on your receipt.", "en"),
    ("چیک کر رہے ہیں", "ہم چیک کر کے آپ کو یہیں بتاتے ہیں۔", "ur"),
    ("Check kar rahe hain", "Hum check kar ke aap ko yahin batate hain.", "roman_ur"),
)


class Command(BaseCommand):
    help = "Link a lab to a Meta phone_number_id. The lab then switches it on itself."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("slug")
        parser.add_argument("--phone-number-id", required=True)
        parser.add_argument("--display-number", required=True)
        parser.add_argument("--waba-id", default="")

    def handle(self, *args: Any, **options: Any) -> None:
        tenant = Tenant.objects.filter(slug=options["slug"]).first()
        if tenant is None or tenant.schema_name == "public":
            raise CommandError("No lab with that slug.")
        phone_number_id = options["phone_number_id"].strip()
        if not phone_number_id.isdigit():
            raise CommandError("phone_number_id must be digits.")
        taken = (
            WhatsAppNumber.objects.filter(phone_number_id=phone_number_id)
            .exclude(tenant=tenant)
            .exists()
        )
        if taken:
            raise CommandError("Another lab already uses that phone_number_id.")
        with transaction.atomic():
            WhatsAppNumber.objects.update_or_create(
                tenant=tenant, defaults={"phone_number_id": phone_number_id}
            )
            with schema_context(tenant.schema_name):
                WhatsAppSetting.objects.update_or_create(
                    singleton=True,
                    defaults={
                        "phone_number_id": phone_number_id,
                        "display_number": options["display_number"].strip(),
                        "waba_id": options["waba_id"].strip() or None,
                    },
                )
                if not QuickReply.objects.exists():
                    for order, (title, body, language) in enumerate(STARTER_REPLIES):
                        QuickReply.objects.create(
                            title=title, body=body, language=language, sort_order=order
                        )
        self.stdout.write(self.style.SUCCESS(f"{tenant.slug}: WhatsApp connected."))
