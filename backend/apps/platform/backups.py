"""Nightly encrypted backups and the final dump of an offboarded lab.

Doc 08 §12.1, Doc 04 §14.1. One ``pg_dump`` per schema plus one archive of the
stored report files, each piped straight into ``age``: plaintext never touches
a disk. The server only holds the public recipient, so it can write backups and
can never read one.

    backups/daily/<date>/<schema>.dump.age        7 days
    backups/weekly/<date>/...                     Sunday's copy, 4 weeks
    backups/offboarding/<date>/<schema>.dump.age  35 days (the rotation limit)

A run that misses anything is recorded as partial, alerts, and prunes nothing.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import subprocess
import tarfile
import tempfile
from collections.abc import Callable, Iterator
from contextlib import suppress
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import IO, Any, Final

import psycopg
from django.conf import settings
from django.core.files import File
from django.core.files.base import ContentFile
from django.core.files.storage import Storage, default_storage, storages
from django.utils import timezone
from django_tenants.utils import schema_exists
from psycopg import sql

from apps.core.models import PlatformAudit, Tenant

logger = logging.getLogger(__name__)

ROOT: Final[str] = "backups"
#: How many days each kind is kept (Doc 08 §12.1).
KEEP_DAYS: Final[dict[str, int]] = {"daily": 7, "weekly": 28, "offboarding": 35}
MANIFEST: Final[str] = "manifest.txt"
ROW_COUNTS: Final[str] = "rowcounts.json.age"
REPORT_FILES: Final[str] = "report-files.tar.age"
#: Owner export bundles are copies of data already in the dump.
SKIPPED_FILE_PREFIXES: Final[tuple[str, ...]] = ("exports/",)

_SCHEMA = re.compile(r"^(public|tenant_[a-z0-9_]+)$")
_AGE_HEADER = b"age-encryption.org/v1"


class BackupError(RuntimeError):
    """A backup, or part of one, was not safely stored."""


class BackupNotConfigured(BackupError):
    """No destination bucket or no encryption recipient in the environment."""


@dataclass(frozen=True)
class StoredObject:
    name: str
    size: int
    sha256: str


def backup_storage() -> Storage:
    """The off-server destination. Refuses to guess when it is not set up."""
    if not settings.AGE_RECIPIENT_BACKUP:
        raise BackupNotConfigured("AGE_RECIPIENT_BACKUP is not set.")
    if "backups" not in settings.STORAGES:
        raise BackupNotConfigured("BACKUP_BUCKET_NAME is not set.")
    return storages["backups"]


def database_params(dbname: str | None = None) -> dict[str, Any]:
    """Connection settings for psycopg and, through ``pg_env``, for pg_dump."""
    db = settings.DATABASES["default"]
    return {
        "host": str(db.get("HOST") or "localhost"),
        "port": str(db.get("PORT") or "5432"),
        "user": str(db["USER"]),
        "password": str(db["PASSWORD"]),
        "dbname": dbname or str(db["NAME"]),
    }


def pg_env(dbname: str | None = None) -> dict[str, str]:
    """Environment for pg_dump/pg_restore: the password never hits argv."""
    params = database_params(dbname)
    return {
        "PATH": os.environ.get("PATH", ""),
        "PGHOST": params["host"],
        "PGPORT": params["port"],
        "PGUSER": params["user"],
        "PGPASSWORD": params["password"],
        "PGDATABASE": params["dbname"],
    }


def table_counts(cursor: Any, schema: str) -> dict[str, int]:
    """Exact row count of every table in ``schema``."""
    cursor.execute(
        "SELECT tablename FROM pg_tables WHERE schemaname = %s ORDER BY 1", [schema]
    )
    counts: dict[str, int] = {}
    for (table,) in cursor.fetchall():
        cursor.execute(
            sql.SQL("SELECT count(*) FROM {}").format(sql.Identifier(schema, table))
        )
        counts[table] = int(cursor.fetchone()[0])
    return counts


# ---------------------------------------------------------------------------
# Producing encrypted files
# ---------------------------------------------------------------------------


def _encrypt(target: Path, produce: Callable[[IO[bytes]], None]) -> None:
    """Run ``produce`` with a stream that ends up encrypted in ``target``."""
    with tempfile.TemporaryFile() as errors:
        age = subprocess.Popen(
            ["age", "--recipient", settings.AGE_RECIPIENT_BACKUP, "-o", str(target)],
            stdin=subprocess.PIPE,
            stderr=errors,
            env={"PATH": os.environ.get("PATH", "")},
        )
        assert age.stdin is not None
        try:
            produce(age.stdin)
            age.stdin.close()
        except BaseException:
            age.kill()
            age.wait()
            raise
        if age.wait() != 0:
            errors.seek(0)
            detail = errors.read(500).decode(errors="replace")
            raise BackupError(f"age failed: {detail}")
    with target.open("rb") as handle:
        if handle.read(len(_AGE_HEADER)) != _AGE_HEADER:
            raise BackupError(f"{target.name} is not an age file")


def _dump_schema(schema: str, target: Path) -> dict[str, int]:
    """Dump one schema; return its row counts from the very same snapshot."""
    if not _SCHEMA.match(schema):
        raise BackupError(f"Unsafe schema name {schema!r}")
    with psycopg.connect(**database_params()) as conn, conn.cursor() as cursor:
        cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        cursor.execute("SELECT pg_export_snapshot()")
        row = cursor.fetchone()
        assert row is not None
        counts = table_counts(cursor, schema)
        if not counts:
            raise BackupError(f"Schema {schema} has no tables")
        command = [
            "pg_dump",
            "--no-password",
            "--format=custom",
            f"--schema={schema}",
            f"--snapshot={row[0]}",
        ]
        if schema == "public":
            # A per-schema dump leaves extensions out unless asked.
            command.append("--extension=*")

        def produce(stream: IO[bytes]) -> None:
            with tempfile.TemporaryFile() as errors:
                result = subprocess.run(
                    command, stdout=stream, stderr=errors, env=pg_env(), check=False
                )
                if result.returncode != 0:
                    errors.seek(0)
                    raise BackupError(
                        f"pg_dump {schema} failed: "
                        f"{errors.read(500).decode(errors='replace')}"
                    )

        _encrypt(target, produce)
    return counts


def _stored_files(prefix: str = "") -> Iterator[str]:
    try:
        folders, files = default_storage.listdir(prefix or ".")
    except FileNotFoundError:  # nothing has been stored yet
        return
    for name in files:
        yield f"{prefix}{name}"
    for folder in folders:
        path = f"{prefix}{folder}/"
        if not path.startswith(SKIPPED_FILE_PREFIXES):
            yield from _stored_files(path)


def _archive_report_files(target: Path) -> int:
    """Pack every stored report file; return how many went in."""
    count = 0

    def produce(stream: IO[bytes]) -> None:
        nonlocal count
        with tarfile.open(fileobj=stream, mode="w|") as archive:
            for name in _stored_files():
                info = tarfile.TarInfo(name)
                info.size = default_storage.size(name)
                with default_storage.open(name, "rb") as source:
                    archive.addfile(info, source)
                count += 1

    _encrypt(target, produce)
    return count


# ---------------------------------------------------------------------------
# Storing
# ---------------------------------------------------------------------------


def _store(storage: Storage, source: Path, *folders: str) -> StoredObject:
    """Upload ``source`` and confirm the stored copy has the same size."""
    digest = hashlib.sha256()
    with source.open("rb") as handle:
        while chunk := handle.read(1024 * 1024):
            digest.update(chunk)
    size = source.stat().st_size
    for folder in folders:
        key = f"{folder}/{source.name}"
        if storage.exists(key):
            storage.delete(key)
        with source.open("rb") as handle:
            storage.save(key, File(handle))
        if size == 0 or storage.size(key) != size:
            raise BackupError(f"{key} was not stored completely")
    return StoredObject(source.name, size, digest.hexdigest())


def _write_manifest(
    storage: Storage, folder: str, stored: list[StoredObject], failed: list[str]
) -> None:
    status = "partial" if failed else "complete"
    lines = [f"status: {status}", *(f"FAILED {name}" for name in failed)]
    lines += [f"{o.sha256}  {o.size}  {o.name}" for o in stored]
    key = f"{folder}/{MANIFEST}"
    if storage.exists(key):
        storage.delete(key)
    storage.save(key, ContentFile(("\n".join(lines) + "\n").encode()))


def _prune(storage: Storage, today: date) -> list[str]:
    """Delete backup days past their keep limit; return what went."""
    pruned: list[str] = []
    for kind, keep in KEEP_DAYS.items():
        try:
            days, _files = storage.listdir(f"{ROOT}/{kind}")
        except FileNotFoundError:
            continue
        for day in days:
            try:
                age_days = (today - date.fromisoformat(day)).days
            except ValueError:
                continue
            if age_days < keep:
                continue
            folder = f"{ROOT}/{kind}/{day}"
            for name in storage.listdir(folder)[1]:
                storage.delete(f"{folder}/{name}")
            with suppress(Exception):
                storage.delete(folder)  # the empty directory, on a filesystem
            pruned.append(f"{kind}/{day}")
            logger.info("backup: pruned %s", folder)
    return pruned


# ---------------------------------------------------------------------------
# The two jobs
# ---------------------------------------------------------------------------


def _audit(action: str, after: dict[str, Any], entity_id: Any = None) -> None:
    PlatformAudit.objects.create(
        actor_id=None,
        action=action,
        entity_type="backup",
        entity_id=entity_id,
        after_jsonb=after,
    )


def _lab_schemas() -> list[str]:
    """Every lab that must be in tonight's set.

    A lab still being provisioned may have no schema yet. A live lab without
    one is a fault, so it stays in the list and fails loudly.
    """
    live = (Tenant.Status.ACTIVE, Tenant.Status.SUSPENDED)
    return [
        lab.schema_name
        for lab in Tenant.labs().order_by("schema_name")
        if lab.status in live or schema_exists(lab.schema_name)
    ]


def run_backup() -> dict[str, Any]:
    """Back up every schema and the report files. Raises unless all of it worked."""
    today = timezone.localdate()
    try:
        storage = backup_storage()
    except BackupNotConfigured as exc:
        _audit("backup.failed", {"date": today.isoformat(), "reason": str(exc)})
        raise
    folders = [f"{ROOT}/daily/{today.isoformat()}"]
    if today.isoweekday() == 7:
        folders.append(f"{ROOT}/weekly/{today.isoformat()}")

    schemas = ["public", *_lab_schemas()]
    stored: list[StoredObject] = []
    failed: list[str] = []
    row_counts: dict[str, Any] = {"schemas": {}}

    with tempfile.TemporaryDirectory(prefix="labflow-backup-") as tmp:

        def attempt(name: str, build: Callable[[Path], None]) -> None:
            path = Path(tmp) / name
            try:
                build(path)
                stored.append(_store(storage, path, *folders))
            except Exception:
                logger.exception("backup: %s failed", name)
                failed.append(name)
            finally:
                path.unlink(missing_ok=True)

        def dump(schema: str) -> Callable[[Path], None]:
            def build(path: Path) -> None:
                row_counts["schemas"][schema] = _dump_schema(schema, path)

            return build

        def archive(path: Path) -> None:
            count = _archive_report_files(path)
            labs = row_counts["schemas"].values()
            if count == 0 and any(lab.get("report_version") for lab in labs):
                raise BackupError("Labs have reports but no report file was found")
            row_counts["report_files"] = count

        def counts(path: Path) -> None:
            def produce(stream: IO[bytes]) -> None:
                stream.write(json.dumps(row_counts, sort_keys=True).encode())

            _encrypt(path, produce)

        for schema in schemas:
            attempt(f"{schema}.dump.age", dump(schema))
        attempt(REPORT_FILES, archive)
        attempt(ROW_COUNTS, counts)

    for folder in folders:
        _write_manifest(storage, folder, stored, failed)

    summary: dict[str, Any] = {
        "date": today.isoformat(),
        "folders": folders,
        "objects": len(stored),
        "bytes": sum(o.size for o in stored),
    }
    if failed:
        _audit("backup.failed", {**summary, "failed": failed})
        raise BackupError(f"Backup {today} is partial. Failed: {', '.join(failed)}")
    summary["pruned"] = _prune(storage, today)
    _audit("backup.completed", summary)
    return summary


def store_final_dump(schema: str) -> str:
    """Dump one lab for the last time before it is dropped (Doc 04 §4.3).

    Returns the storage key, only once the encrypted copy is confirmed stored.
    """
    storage = backup_storage()
    folder = f"{ROOT}/offboarding/{timezone.localdate().isoformat()}"
    with tempfile.TemporaryDirectory(prefix="labflow-final-") as tmp:
        path = Path(tmp) / f"{schema}.dump.age"
        _dump_schema(schema, path)
        _store(storage, path, folder)
    return f"{folder}/{schema}.dump.age"
