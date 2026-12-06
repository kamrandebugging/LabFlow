"""Correct changelog badges to match each entry's real content (G-83).

Round-1 seeded most rows as "improved" by default. Each entry was
re-verified against its commit:

- 44e46dd Worklist & Sample Flow Polish — the change itself is about
  faster sample turnaround -> "faster".
- 8440e22 Barcode Label Printing — direct label generation was introduced
  there -> "new".
- 20e01d9 Tenant Schema & Role Foundation — multi-tenant isolation, role
  policy and audit logging were introduced there -> "new".

Everything else keeps its existing badge.
"""

from typing import Any

from django.db import migrations

BADGES: dict[str, str] = {
    "44e46dd": "faster",
    "8440e22": "new",
    "20e01d9": "new",
}


def fix_badges(apps: Any, schema_editor: Any) -> None:
    ChangelogEntry = apps.get_model("support", "ChangelogEntry")
    for version, badge in BADGES.items():
        ChangelogEntry.objects.filter(version=version).update(badge=badge)


def reverse_badges(apps: Any, schema_editor: Any) -> None:
    ChangelogEntry = apps.get_model("support", "ChangelogEntry")
    for version in BADGES:
        ChangelogEntry.objects.filter(version=version).update(badge="improved")


class Migration(migrations.Migration):
    dependencies = [
        ("support", "0002_seed_changelog"),
    ]

    operations = [
        migrations.RunPython(fix_badges, reverse_badges),
    ]
