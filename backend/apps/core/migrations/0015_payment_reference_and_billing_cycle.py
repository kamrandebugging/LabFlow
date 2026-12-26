from typing import Any

import django.db.models.functions.text
from django.db import migrations, models


def set_real_cycles(apps: Any, schema_editor: Any) -> None:
    """Only three cycles exist, and a lifetime plan has just one of them."""
    subscription = apps.get_model("core", "Subscription")
    subscription.objects.exclude(
        billing_cycle__in=["monthly", "annual", "lifetime"]
    ).update(billing_cycle="monthly")
    lifetime = subscription.objects.filter(plan__name__icontains="lifetime")
    lifetime.update(billing_cycle="lifetime")
    subscription.objects.filter(billing_cycle="lifetime").exclude(
        pk__in=lifetime.values("pk")
    ).update(billing_cycle="monthly")


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0014_whatsapp_number"),
    ]

    operations = [
        migrations.RunPython(set_real_cycles, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="subscription",
            name="billing_cycle",
            field=models.CharField(
                choices=[
                    ("monthly", "Monthly"),
                    ("annual", "Annual"),
                    ("lifetime", "Lifetime"),
                ],
                default="monthly",
                help_text="Billing cadence: monthly, annual, lifetime",
                max_length=20,
            ),
        ),
        migrations.AddConstraint(
            model_name="subscriptionpayment",
            constraint=models.UniqueConstraint(
                models.F("tenant"),
                django.db.models.functions.text.Upper("reference"),
                name="uq_sub_payment_tenant_reference",
            ),
        ),
    ]
