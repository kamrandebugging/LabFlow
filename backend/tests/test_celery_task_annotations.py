"""Task 9 (9 Dec 2026 audit): CELERY_TASK_ANNOTATIONS keys must be real,
registered task names. A typo'd key (e.g. "referral_partners.deliver_settlement"
instead of "partners.deliver_settlement") silently applies no time limit at
all to the real task — the audit found two such typos.
"""

from __future__ import annotations

import importlib

from django.conf import settings

from config.celery import app as celery_app

# Every app whose tasks.py defines a task named in CELERY_TASK_ANNOTATIONS.
# Importing them directly is deterministic, unlike relying on
# autodiscover_tasks()'s lazy on_after_finalize registration.
_TASK_MODULES = [
    "apps.reports.tasks",
    "apps.notifications.tasks",
    "apps.partners.tasks",
    "apps.platform.tasks",
    "apps.whatsapp.tasks",
]


def test_annotated_task_names_are_registered() -> None:
    for module in _TASK_MODULES:
        importlib.import_module(module)
    registered = set(celery_app.tasks.keys())
    for name in settings.CELERY_TASK_ANNOTATIONS:
        assert name in registered, f"{name!r} is not a registered task name"
