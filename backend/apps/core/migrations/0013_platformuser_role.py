"""Give each platform operator an enforced role.

Accounts that predate the column keep full access. Accounts that were invited
take the role on their invitation; an unrecognised one becomes ``support``.
"""

from django.apps.registry import Apps
from django.db import migrations, models
from django.db.backends.base.schema import BaseDatabaseSchemaEditor

ROLES = [
    ("support", "Support Operator"),
    ("admin", "Platform Admin"),
    ("super_admin", "Super Administrator"),
]


def apply_invited_roles(apps: Apps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    PlatformUser = apps.get_model("core", "PlatformUser")
    Invitation = apps.get_model("core", "PlatformUserInvitation")
    known = {value for value, _label in ROLES}
    for invitation in Invitation.objects.filter(status__in=["pending", "accepted"]):
        accounts = PlatformUser.objects.filter(email=invitation.email)
        if invitation.status == "pending":
            # An active account was not created by this invitation.
            accounts = accounts.filter(is_active=False)
        role = invitation.role if invitation.role in known else "support"
        accounts.update(role=role)


class Migration(migrations.Migration):
    dependencies = [("core", "0012_platformuserinvitation_expires_at_and_more")]

    operations = [
        migrations.AddField(
            model_name="platformuser",
            name="role",
            field=models.CharField(choices=ROLES, default="super_admin", max_length=20),
        ),
        migrations.RunPython(apply_invited_roles, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="platformuser",
            name="role",
            field=models.CharField(choices=ROLES, default="support", max_length=20),
        ),
    ]
