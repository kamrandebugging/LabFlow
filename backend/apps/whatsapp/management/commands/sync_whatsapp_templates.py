"""Copy a lab's approved utility templates from Meta."""

from __future__ import annotations

from typing import Any

from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction
from django_tenants.utils import schema_context

from apps.core.models import Tenant
from apps.whatsapp.client import SendError, get_client
from apps.whatsapp.models import WhatsAppTemplate
from apps.whatsapp.services import get_setting


class Command(BaseCommand):
    help = "Refresh the template list for one lab. Marketing templates are skipped."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("slug")

    def handle(self, *args: Any, **options: Any) -> None:
        tenant = Tenant.objects.filter(slug=options["slug"]).first()
        if tenant is None or tenant.schema_name == "public":
            raise CommandError("No lab with that slug.")
        with schema_context(tenant.schema_name):
            setting = get_setting()
            if setting is None or not setting.waba_id:
                raise CommandError("Set --waba-id with configure_whatsapp first.")
            try:
                templates = get_client().list_templates(waba_id=setting.waba_id)
            except SendError as exc:
                raise CommandError(f"Meta refused: {exc.code}") from exc
            with transaction.atomic():
                # Old messages point at templates, so retire; never delete.
                WhatsAppTemplate.objects.update(is_approved=False)
                for t in templates:
                    WhatsAppTemplate.objects.update_or_create(
                        name=t.name,
                        language=t.language,
                        defaults={
                            "body": t.body,
                            "param_count": t.param_count,
                            "is_approved": t.is_approved,
                        },
                    )
        self.stdout.write(self.style.SUCCESS(f"{len(templates)} templates copied."))
