"""Nightly backup rules: what is kept, what is refused, what fails loudly.

The encrypted round trip (pg_dump, age, restore, row counts) needs both tools,
which CI does not have; there it is skipped and proven by the monthly drill.
"""

from __future__ import annotations

import io
import shutil
import subprocess
from datetime import date, timedelta
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage, default_storage
from django.core.management import CommandError, call_command

from apps.core.models import PlatformAudit
from apps.platform import backup_restore, backups
from apps.platform.backups import BackupError, BackupNotConfigured
from apps.platform.tasks import nightly_backup_task

TODAY = date(2026, 12, 27)  # a Sunday
pytestmark = pytest.mark.django_db


@pytest.fixture
def bucket(settings: Any, tmp_path: Path) -> FileSystemStorage:
    settings.MEDIA_ROOT = str(tmp_path / "media")
    settings.AGE_RECIPIENT_BACKUP = "age1test"
    settings.STORAGES = {
        **settings.STORAGES,
        "backups": {
            "BACKEND": "django.core.files.storage.FileSystemStorage",
            "OPTIONS": {"location": str(tmp_path / "bucket")},
        },
    }
    storage = backups.backup_storage()
    assert isinstance(storage, FileSystemStorage)
    return storage


@pytest.fixture
def fake_tools() -> Any:
    """Stand-ins for pg_dump and age that keep the file flow real."""

    def dump(schema: str, target: Path) -> dict[str, int]:
        target.write_bytes(f"dump of {schema}".encode())
        return {"some_table": 3}

    def encrypt(target: Path, produce: Any) -> None:
        plain = io.BytesIO()
        produce(plain)
        target.write_bytes(b"encrypted" + plain.getvalue())

    with (
        patch.object(backups, "_dump_schema", side_effect=dump) as dumps,
        patch.object(backups, "_encrypt", side_effect=encrypt),
        patch.object(backups, "_lab_schemas", return_value=["tenant_one"]),
        patch.object(backups.timezone, "localdate", return_value=TODAY),
    ):
        yield dumps


def _put(bucket: FileSystemStorage, kind: str, days_ago: int) -> str:
    folder = f"backups/{kind}/{(TODAY - timedelta(days=days_ago)).isoformat()}"
    bucket.save(f"{folder}/public.dump.age", ContentFile(b"old"))
    return folder


def _kept(bucket: FileSystemStorage, folder: str) -> bool:
    return bucket.exists(f"{folder}/public.dump.age")


def test_a_run_stores_every_lab_and_keeps_seven_daily_and_four_weekly(
    bucket: FileSystemStorage, fake_tools: Any
) -> None:
    default_storage.save("reports/a/1.pdf", ContentFile(b"%PDF"))
    default_storage.save("exports/a/export.zip", ContentFile(b"copy"))
    keep = [_put(bucket, "daily", 6), _put(bucket, "weekly", 21)]
    keep.append(_put(bucket, "offboarding", 34))
    drop = [_put(bucket, "daily", 7), _put(bucket, "weekly", 28)]
    drop.append(_put(bucket, "offboarding", 35))

    summary = backups.run_backup()

    for kind in ("daily", "weekly"):
        folder = f"backups/{kind}/{TODAY.isoformat()}"
        assert folder in summary["folders"]
        assert set(bucket.listdir(folder)[1]) == {
            "public.dump.age",
            "tenant_one.dump.age",
            "report-files.tar.age",
            "rowcounts.json.age",
            "manifest.txt",
        }
        with bucket.open(f"{folder}/manifest.txt") as manifest:
            assert manifest.read().startswith(b"status: complete")
        with bucket.open(f"{folder}/report-files.tar.age") as archive:
            packed = archive.read()
        assert b"reports/a/1.pdf" in packed and b"export.zip" not in packed
    assert all(_kept(bucket, folder) for folder in keep)
    assert not any(_kept(bucket, folder) for folder in drop)
    assert PlatformAudit.objects.filter(action="backup.completed").count() == 1


def test_a_weekday_run_makes_no_weekly_copy(
    bucket: FileSystemStorage, fake_tools: Any
) -> None:
    with patch.object(backups.timezone, "localdate", return_value=date(2026, 12, 28)):
        assert backups.run_backup()["folders"] == ["backups/daily/2026-12-28"]


def test_vanished_report_files_fail_the_run(
    bucket: FileSystemStorage, fake_tools: Any
) -> None:
    good = fake_tools.side_effect

    def with_reports(schema: str, target: Path) -> dict[str, int]:
        return {**good(schema, target), "report_version": 2}

    fake_tools.side_effect = with_reports

    with pytest.raises(BackupError, match="report-files"):
        backups.run_backup()


def test_a_partial_run_fails_loudly_and_prunes_nothing(
    bucket: FileSystemStorage, fake_tools: Any
) -> None:
    old = _put(bucket, "daily", 30)
    good = fake_tools.side_effect

    def one_breaks(schema: str, target: Path) -> dict[str, int]:
        if schema == "tenant_one":
            raise BackupError("pg_dump failed")
        return dict(good(schema, target))

    fake_tools.side_effect = one_breaks
    with (
        patch("apps.platform.auth_service.capture_security_alert") as alert,
        pytest.raises(BackupError, match="tenant_one"),
    ):
        nightly_backup_task()

    alert.assert_called_once()
    assert _kept(bucket, old)
    folder = f"backups/daily/{TODAY.isoformat()}"
    with bucket.open(f"{folder}/manifest.txt") as manifest:
        text = manifest.read().decode()
    assert text.startswith("status: partial") and "FAILED tenant_one" in text
    # A partial set is never accepted as a restore source.
    with pytest.raises(BackupError, match="not a complete backup"):
        backup_restore.restore_and_check(
            f"daily/{TODAY.isoformat()}", "scratch_check", b"key"
        )


@pytest.mark.parametrize("missing", ["recipient", "bucket"])
def test_missing_setup_is_an_error_not_a_silent_skip(
    settings: Any, bucket: FileSystemStorage, missing: str
) -> None:
    if missing == "recipient":
        settings.AGE_RECIPIENT_BACKUP = ""
    else:
        settings.STORAGES = {
            key: value for key, value in settings.STORAGES.items() if key != "backups"
        }

    with pytest.raises(BackupNotConfigured):
        backups.run_backup()
    with pytest.raises(CommandError):
        call_command("run_backup")
    assert PlatformAudit.objects.filter(action="backup.failed").count() == 2


@pytest.mark.parametrize("name", ["live", "postgres", "Bad-Name", "x; DROP DATABASE y"])
def test_a_restore_can_never_target_the_live_database(name: str) -> None:
    if name == "live":
        name = backups.database_params()["dbname"]

    with (
        patch.object(backup_restore, "_admin_connection") as admin,
        pytest.raises(BackupError),
    ):
        backup_restore._create_database(name)

    admin.assert_not_called()


@pytest.mark.django_db(transaction=True)
@pytest.mark.skipif(
    not (shutil.which("age") and shutil.which("pg_dump")),
    reason="needs the age and pg_dump programs",
)
def test_a_real_backup_restores_with_every_row(
    settings: Any, bucket: FileSystemStorage, tmp_path: Path
) -> None:
    keygen = subprocess.run(["age-keygen"], capture_output=True, check=True, text=True)
    settings.AGE_RECIPIENT_BACKUP = keygen.stdout.split("public key: ")[1].split()[0]
    folder = backups.run_backup()["folders"][0].removeprefix("backups/")
    name = "labflow_restore_test"

    result = backup_restore.restore_and_check(folder, name, keygen.stdout.encode())
    backup_restore.drop_scratch_database(name)

    assert result["counts"]["public"]["tenant"] >= 1
