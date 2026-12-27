from typing import Any

from django.db import migrations, models


def start_maintenance(apps: Any, schema_editor: Any) -> None:
    """A lifetime licence that is already paid owes its first fee a year later."""
    subscription = apps.get_model("core", "Subscription")
    for sub in subscription.objects.filter(
        billing_cycle="lifetime", next_due__isnull=True, maintenance_due__isnull=True
    ):
        # The licence is the last payment before nothing more was due.
        paid = sub.payments.order_by("-paid_date").values_list("paid_date", flat=True)
        if (day := paid.first()) is None:
            continue
        # 29 February has its anniversary on the 28th.
        last = 28 if (day.month, day.day) == (2, 29) else day.day
        sub.maintenance_due = day.replace(year=day.year + 1, day=last)
        sub.save(update_fields=["maintenance_due"])


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0015_payment_reference_and_billing_cycle"),
    ]

    operations = [
        migrations.AddField(
            model_name="subscription",
            name="maintenance_due",
            field=models.DateField(
                blank=True,
                help_text=(
                    "Lifetime licence only: when the next yearly maintenance fee is "
                    "due; NULL until the licence is paid"
                ),
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="subscriptionpayment",
            name="kind",
            field=models.CharField(
                choices=[("plan", "Plan"), ("maintenance", "Yearly maintenance")],
                db_default="plan",
                default="plan",
                help_text="What was paid: the plan, or a lifetime licence's yearly fee",
                max_length=20,
            ),
        ),
        migrations.RunPython(start_maintenance, migrations.RunPython.noop),
    ]
