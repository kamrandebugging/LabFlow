"""Monthly restore test (Doc 08 §12.3): restore into a new scratch database.

    python manage.py restore_backup daily/2026-12-26 --into restore_check < key.txt

The age private key is read from standard input. It is never stored.
"""

import sys
from typing import Any

from django.core.management.base import BaseCommand, CommandError, CommandParser

from apps.platform.backup_restore import drop_scratch_database, restore_and_check
from apps.platform.backups import BackupError


class Command(BaseCommand):
    help = "Restore a backup into a new database and compare every table."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("backup", help="daily/YYYY-MM-DD or weekly/YYYY-MM-DD")
        parser.add_argument("--into", required=True, help="New database name")
        parser.add_argument(
            "--drop",
            action="store_true",
            help="Delete the scratch database after a successful check",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        if sys.stdin.isatty():
            raise CommandError("Pipe the age private key in: ... < key.txt")
        identity = sys.stdin.buffer.read()
        if b"AGE-SECRET-KEY-" not in identity:
            raise CommandError("Standard input does not hold an age private key")
        try:
            result = restore_and_check(options["backup"], options["into"], identity)
            for schema, tables in result["counts"].items():
                self.stdout.write(
                    f"{schema}: {len(tables)} tables, {sum(tables.values())} rows"
                )
            if options["drop"]:
                drop_scratch_database(options["into"])
        except BackupError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(
            self.style.SUCCESS(
                f"Restore verified: {result['tables']} tables and {result['rows']} "
                f"rows match, {result['report_files']} report files present"
            )
        )
