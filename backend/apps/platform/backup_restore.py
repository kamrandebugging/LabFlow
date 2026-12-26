"""Restore a backup set into a scratch database and prove it is complete.

Doc 08 §12.3. Never touches the live database: the target must be a new name.
The private key is handed to ``age`` through a pipe and never written to disk.
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import tarfile
import tempfile
from collections.abc import Callable
from functools import partial
from pathlib import Path
from typing import IO, Any, Final

import psycopg
from psycopg import sql

from apps.core.models import PlatformAudit
from apps.platform.backups import (
    MANIFEST,
    REPORT_FILES,
    ROOT,
    ROW_COUNTS,
    BackupError,
    backup_storage,
    database_params,
    pg_env,
    table_counts,
)

_DATABASE = re.compile(r"^[a-z][a-z0-9_]{2,62}$")
_SET: Final = re.compile(r"^(daily|weekly)/\d{4}-\d{2}-\d{2}$")


def _read_manifest(folder: str) -> dict[str, str]:
    """File name → SHA-256 of a complete set. A partial set is refused."""
    storage = backup_storage()
    key = f"{folder}/{MANIFEST}"
    if not storage.exists(key):
        raise BackupError(f"No backup found at {folder}")
    with storage.open(key, "rb") as handle:
        lines = handle.read().decode().splitlines()
    if not lines or lines[0] != "status: complete":
        raise BackupError(f"{folder} is not a complete backup")
    return {name: digest for digest, _size, name in (x.split("  ") for x in lines[1:])}


def _download(folder: str, name: str, digest: str, target: Path) -> None:
    with (
        backup_storage().open(f"{folder}/{name}", "rb") as source,
        target.open("wb") as handle,
    ):
        shutil.copyfileobj(source, handle, 1024 * 1024)
    with target.open("rb") as handle:
        if hashlib.file_digest(handle, "sha256").hexdigest() != digest:
            raise BackupError(f"{name} does not match its checksum")


def _decrypt(source: Path, identity: bytes, consume: Callable[[IO[bytes]], Any]) -> Any:
    """Stream the decrypted content of ``source`` into ``consume``."""
    with tempfile.TemporaryFile() as errors:
        age = subprocess.Popen(
            ["age", "--decrypt", "--identity", "-", str(source)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=errors,
        )
        assert age.stdin is not None and age.stdout is not None
        try:
            age.stdin.write(identity)
            age.stdin.close()
            result = consume(age.stdout)
            age.stdout.read()  # let age finish checking the last chunk
        except BaseException:
            age.kill()
            age.wait()
            raise
        if age.wait() != 0:
            errors.seek(0)
            raise BackupError(
                f"Could not decrypt {source.name}: "
                f"{errors.read(300).decode(errors='replace')}"
            )
    return result


def _admin_connection() -> psycopg.Connection[Any]:
    return psycopg.connect(**database_params("postgres"), autocommit=True)


def _create_database(name: str) -> None:
    if not _DATABASE.match(name):
        raise BackupError("Use a simple lower-case name for the scratch database")
    if name in (database_params()["dbname"], "postgres"):
        raise BackupError("Refusing to restore over the live database")
    with _admin_connection() as conn:
        if conn.execute(
            "SELECT 1 FROM pg_database WHERE datname = %s", [name]
        ).fetchone():
            raise BackupError(f"Database {name} already exists. Choose a new name")
        conn.execute(
            sql.SQL("CREATE DATABASE {} TEMPLATE template0").format(
                sql.Identifier(name)
            )
        )
    with psycopg.connect(**database_params(name), autocommit=True) as conn:
        conn.execute("DROP SCHEMA public")  # the dump brings its own


def drop_scratch_database(name: str) -> None:
    if name in (database_params()["dbname"], "postgres"):
        raise BackupError("Refusing to drop the live database")
    with _admin_connection() as conn:
        conn.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(name)))


def _pg_restore(database: str, name: str, stream: IO[bytes]) -> None:
    with tempfile.TemporaryFile() as errors:
        restore = subprocess.Popen(
            ["pg_restore", "--no-password", "--exit-on-error", f"--dbname={database}"],
            stdin=subprocess.PIPE,
            stderr=errors,
            env=pg_env(database),
        )
        assert restore.stdin is not None
        try:
            shutil.copyfileobj(stream, restore.stdin, 1024 * 1024)
            restore.stdin.close()
        except BrokenPipeError:
            pass  # pg_restore stopped early; its exit code says why
        if restore.wait() != 0:
            errors.seek(0)
            raise BackupError(
                f"pg_restore {name} failed: {errors.read(500).decode(errors='replace')}"
            )


def _archived_files(stream: IO[bytes]) -> set[str]:
    with tarfile.open(fileobj=stream, mode="r|") as archive:
        return {member.name for member in archive if member.isfile()}


def restore_and_check(backup: str, database: str, identity: bytes) -> dict[str, Any]:
    """Restore ``daily/<date>`` or ``weekly/<date>`` and compare every table.

    Raises on any difference. Returns the restored row counts per schema.
    """
    if not _SET.match(backup):
        raise BackupError("Name the backup as daily/YYYY-MM-DD or weekly/YYYY-MM-DD")
    folder = f"{ROOT}/{backup}"
    files = _read_manifest(folder)

    with tempfile.TemporaryDirectory(prefix="labflow-restore-") as tmp:
        for name, digest in files.items():
            _download(folder, name, digest, Path(tmp) / name)
        expected = json.loads(
            _decrypt(Path(tmp) / ROW_COUNTS, identity, lambda stream: stream.read())
        )
        _create_database(database)
        # The registry first, then the labs.
        schemas = sorted(expected["schemas"], key=lambda name: (name != "public", name))
        for schema in schemas:
            name = f"{schema}.dump.age"
            _decrypt(Path(tmp) / name, identity, partial(_pg_restore, database, name))
        archived = _decrypt(Path(tmp) / REPORT_FILES, identity, _archived_files)

    wrong: list[str] = []
    restored: dict[str, dict[str, int]] = {}
    with psycopg.connect(**database_params(database)) as conn, conn.cursor() as cursor:
        for schema in schemas:
            restored[schema] = table_counts(cursor, schema)
            if restored[schema] != expected["schemas"][schema]:
                wrong.append(f"{schema}: row counts differ")
            if "report_version" in restored[schema]:
                cursor.execute(
                    sql.SQL("SELECT pdf_key FROM {}").format(
                        sql.Identifier(schema, "report_version")
                    )
                )
                missing = {key for (key,) in cursor.fetchall()} - archived
                if missing:
                    wrong.append(f"{schema}: {len(missing)} report files missing")
    if len(archived) != expected["report_files"]:
        wrong.append("report file archive: file count differs")

    result = {
        "backup": backup,
        "database": database,
        "schemas": len(schemas),
        "tables": sum(len(tables) for tables in restored.values()),
        "rows": sum(sum(tables.values()) for tables in restored.values()),
        "report_files": len(archived),
    }
    PlatformAudit.objects.create(
        actor_id=None,
        action="backup.restore_failed" if wrong else "backup.restore_verified",
        entity_type="backup",
        entity_id=None,
        after_jsonb={**result, "problems": wrong},
    )
    if wrong:
        raise BackupError("Restore check failed. " + "; ".join(wrong))
    return {**result, "counts": restored}
