"""Run tonight's encrypted backup now (Doc 08 §12.1)."""

from typing import Any

from django.core.management.base import BaseCommand, CommandError

from apps.platform.backups import BackupError, run_backup


class Command(BaseCommand):
    help = "Back up every schema and the report files to the backup bucket."

    def handle(self, *args: Any, **options: Any) -> None:
        try:
            summary = run_backup()
        except BackupError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(
            self.style.SUCCESS(
                f"Backup complete: {summary['objects']} encrypted files, "
                f"{summary['bytes']} bytes, in {', '.join(summary['folders'])}"
            )
        )
