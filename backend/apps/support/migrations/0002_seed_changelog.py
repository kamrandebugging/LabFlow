"""Seed ChangelogEntry rows from REAL merged commits only.

Rule followed (locked design 2.4): every entry cites an actual commit hash +
author date in this repository, the version label is the real short-hash
(the repo has no semver/tag scheme), and title/body are i18n KEYS resolved by
the frontend, so Urdu renders from a real translation path. No commit →
no entry. Nothing is fabricated to fill the page.
"""

from __future__ import annotations

import datetime
from typing import Any

from django.db import migrations

#: (version, date, title/body key suffix, badge, roles, try_it_route)
#: Every row verified against `git log` at 2026-12-01.
ENTRIES: list[tuple[str, str, str, str, list[str], str]] = [
    (
        "62ef204",
        "2026-12-01",
        "62ef204",
        "new",
        ["pathologist", "owner", "manager"],
        "/results/approvals",
    ),
    (
        "9732192",
        "2026-12-01",
        "9732192",
        "improved",
        [],
        "/exceptions",
    ),
    (
        "44e46dd",
        "2026-12-01",
        "44e46dd",
        "improved",
        [],
        "/worklist",
    ),
    (
        "7fde404",
        "2026-11-30",
        "7fde404",
        "improved",
        ["reception", "technician", "pathologist"],
        "/invoices",
    ),
    (
        "776ed6c",
        "2026-11-26",
        "776ed6c",
        "improved",
        ["owner", "manager", "reception"],
        "/billing/day-close",
    ),
    (
        "8440e22",
        "2026-11-24",
        "8440e22",
        "improved",
        ["reception", "technician"],
        "/samples/labels",
    ),
    (
        "20e01d9",
        "2026-11-18",
        "20e01d9",
        "improved",
        ["owner", "manager"],
        "/invoices",
    ),
]


def seed_forward(apps: Any, schema_editor: Any) -> None:
    ChangelogEntry = apps.get_model("support", "ChangelogEntry")
    for version, date, key_suffix, badge, roles, route in ENTRIES:
        ChangelogEntry.objects.update_or_create(
            version=version,
            defaults={
                "entry_date": datetime.date.fromisoformat(date),
                "title_key": f"help:changelog.{key_suffix}.title",
                "body_key": f"help:changelog.{key_suffix}.body",
                "badge": badge,
                "roles": roles,
                "try_it_route": route,
            },
        )


def seed_backward(apps: Any, schema_editor: Any) -> None:
    ChangelogEntry = apps.get_model("support", "ChangelogEntry")
    ChangelogEntry.objects.filter(version__in=[entry[0] for entry in ENTRIES]).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("support", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(seed_forward, seed_backward),
    ]
