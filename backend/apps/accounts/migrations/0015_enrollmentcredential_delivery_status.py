from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0014_remove_staffuser_password_is_temporary_and_more")
    ]

    operations = [
        migrations.AddField(
            model_name="enrollmentcredential",
            name="delivery_status",
            field=models.CharField(
                blank=True,
                choices=[
                    ("queued", "Queued"),
                    ("sent", "Sent"),
                    ("failed", "Failed"),
                ],
                max_length=8,
                null=True,
            ),
        ),
    ]
