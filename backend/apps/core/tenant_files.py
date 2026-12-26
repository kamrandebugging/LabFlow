"""Where a lab's files live in storage (Doc 04 §13.4).

Everything a lab owns goes under ``tenants/<slug>/``, so its files can be found
and removed without asking its database. Each row stores the full path of its
file. Rows written before December 2026 hold a path outside the folder
(``reports/…``); those files stay where they are and keep opening.

Owner exports are not here: they must outlive the lab by 90 days.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from typing import Final

from django.core.files.storage import default_storage
from django.db import connection

_LAB_SCHEMA: Final = re.compile(r"^tenant_([a-z0-9_]+)$")


def lab_folder(schema_name: str | None = None) -> str:
    """``tenants/<slug>/`` of this lab, or of the lab whose schema is active."""
    schema = schema_name or getattr(connection, "schema_name", "")
    match = _LAB_SCHEMA.match(schema or "")
    if match is None:
        raise ValueError(f"{schema!r} is not a lab: it has no file folder")
    return f"tenants/{match[1]}/"


def stored_files(prefix: str = "", *, skip: tuple[str, ...] = ()) -> Iterator[str]:
    """Every stored file below ``prefix`` (a folder ending in ``/``, or all)."""
    try:
        folders, files = default_storage.listdir(prefix or ".")
    except FileNotFoundError:  # nothing has been stored there yet
        return
    for name in files:
        yield f"{prefix}{name}"
    for folder in folders:
        path = f"{prefix}{folder}/"
        if not path.startswith(skip):
            yield from stored_files(path, skip=skip)
