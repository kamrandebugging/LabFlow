"""Idempotent critical-value backfill for EXISTING tenants (Dec 2026 research).

New tenants get critical bounds directly from ``CRITICAL_VALUES`` during
``seed_tenant_p6_data``, but tenants provisioned before that table existed
still carry ``critical_low IS NULL`` on every adult range row — the P-6 seed
uses ``get_or_create`` and never touches existing rows. This command backfills
those rows using the same supersede mechanics as
``PATCH /api/v1/tests/{id}/ranges/{range_id}`` (Doc 03 §5.2): the active adult
row is closed via ``effective_to`` and a successor with identical reference
bounds plus the seeded critical values is opened, audit-logged, history
preserved. Nothing is ever deleted or rewritten.

Why cohort-atomic instead of one service call per row: where the male and
female intervals are identical the P-6 seed wrote M, F *and* B rows, and the
overlap guard treats B as overlapping M/F — superseding a single row would
fail with ``OverlappingRangeError`` against its still-open sibling. So the
whole active adult cohort of a test (age_min_days=6570, open-ended age and
effective window) is closed and re-opened in one transaction with a common
successor ``effective_from``. The successor rows intentionally reproduce the
seeded M/F/B overlap shape; ``select_range`` resolves it deterministically
(sex-specific row beats B).

Rows that already equal the seed target are skipped. Rows carrying locally
customised critical values are skipped unless ``--force`` (a local value is a
deliberate pathologist decision; do not silently overwrite it).

Usage:
    python manage.py seed_critical_values --dry-run
    python manage.py seed_critical_values [--tenant=<slug_or_schema>]
        [--actor=<email>] [--force]

``--actor`` selects the Owner/Pathologist recorded in the audit trail
(Mirrors the API's RANGE_WRITE_ROLES rule); by default the tenant's oldest
active Owner, else oldest active Pathologist, is used.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from typing import Any

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.models import AuditLog, Role, StaffUser
from apps.catalog.models import ReferenceRange, Test
from apps.catalog.services import _range_snapshot
from apps.core.models import Tenant
from apps.platform.seeds import ADULT_MIN_DAYS, CRITICAL_VALUES


class Command(BaseCommand):
    help = (
        "Backfill CRITICAL_VALUES into existing tenants' adult reference "
        "ranges via supersede (idempotent; supports --dry-run)."
    )

    def add_arguments(self, parser: Any) -> None:
        parser.add_argument(
            "--tenant",
            type=str,
            default=None,
            help="Tenant slug or schema name. If omitted, processes all tenants.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report what would change; write nothing.",
        )
        parser.add_argument(
            "--force",
            action="store_true",
            help="Also supersede rows whose critical bounds were locally customised.",
        )
        parser.add_argument(
            "--actor",
            type=str,
            default=None,
            help="Email of the Owner/Pathologist to record in the audit log.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        tenant_ident: str | None = options.get("tenant")
        dry_run: bool = bool(options.get("dry_run"))
        force: bool = bool(options.get("force"))
        actor_email: str | None = options.get("actor")

        if tenant_ident:
            tenants = list(
                Tenant.objects.filter(schema_name=tenant_ident)
                | Tenant.objects.filter(slug=tenant_ident)
            )
            if not tenants:
                raise CommandError(f"Tenant not found for identifier: {tenant_ident!r}")
        else:
            tenants = list(Tenant.objects.exclude(schema_name="public").all())

        if not tenants:
            self.stdout.write(self.style.WARNING("No tenant schemas found."))
            return

        totals: dict[str, int] = {
            "updated": 0,
            "already_set": 0,
            "customized_skipped": 0,
            "missing_test": 0,
            "no_active_rows": 0,
            "rows_superseded": 0,
        }
        for tenant in tenants:
            label = f"'{tenant.name}' ({tenant.schema_name})"
            with schema_context(tenant.schema_name):
                actor: StaffUser | None = self._resolve_actor(actor_email)
                if actor is None and not dry_run:
                    raise CommandError(
                        f"No active Owner/Pathologist found in {label}; pass "
                        "--actor=<email> of one, or create the lab owner first."
                    )
                counts, customized = self._seed_tenant(
                    actor=actor, dry_run=dry_run, force=force
                )
            for key, value in counts.items():
                totals[key] = totals.get(key, 0) + value
            verb = "would backfill" if dry_run else "backfilled"
            self.stdout.write(
                f"{label}: {verb} {counts['updated']} tests "
                f"({counts['rows_superseded']} rows), "
                f"{counts['already_set']} already set, "
                f"{counts['customized_skipped']} locally customised skipped, "
                f"{counts['missing_test']} tests missing, "
                f"{counts['no_active_rows']} without active adult rows."
            )
            if customized:
                self.stdout.write(
                    self.style.WARNING(
                        "  customised (use --force to overwrite): "
                        + ", ".join(customized)
                    )
                )

        style = self.style.WARNING if dry_run else self.style.SUCCESS
        self.stdout.write(
            style(
                f"{'DRY-RUN: would ' if dry_run else ''}done — "
                f"{totals['updated']} tests updated, "
                f"{totals['rows_superseded']} range rows superseded, "
                f"{totals['already_set']} already set, "
                f"{totals['customized_skipped']} customised skipped."
            )
        )

    # ------------------------------------------------------------------ helpers

    @staticmethod
    def _resolve_actor(email: str | None) -> StaffUser | None:
        if email:
            return StaffUser.objects.filter(email__iexact=email, is_active=True).first()
        for role in (Role.OWNER, Role.PATHOLOGIST):
            user = (
                StaffUser.objects.filter(is_active=True, role=role)
                .order_by("created_at")
                .first()
            )
            if user is not None:
                return user
        return None

    def _seed_tenant(
        self, *, actor: StaffUser | None, dry_run: bool, force: bool
    ) -> tuple[dict[str, int], list[str]]:
        counts: dict[str, int] = {
            "updated": 0,
            "already_set": 0,
            "customized_skipped": 0,
            "missing_test": 0,
            "no_active_rows": 0,
            "rows_superseded": 0,
        }
        customized_codes: list[str] = []
        tests_by_code = {
            test.code: test for test in Test.objects.filter(code__in=CRITICAL_VALUES)
        }
        for code, (crit_low, crit_high) in sorted(CRITICAL_VALUES.items()):
            test_obj = tests_by_code.get(code)
            if test_obj is None:
                counts["missing_test"] += 1
                continue
            rows = list(
                ReferenceRange.objects.filter(
                    test=test_obj,
                    effective_to__isnull=True,
                    age_min_days=ADULT_MIN_DAYS,
                    age_max_days__isnull=True,
                ).order_by("sex", "effective_from")
            )
            if not rows:
                counts["no_active_rows"] += 1
                continue

            target = (crit_low, crit_high)
            if all((row.critical_low, row.critical_high) == target for row in rows):
                counts["already_set"] += 1
                continue
            if not force and any(
                row.critical_low is not None or row.critical_high is not None
                for row in rows
            ):
                counts["customized_skipped"] += 1
                customized_codes.append(code)
                continue

            if dry_run:
                counts["updated"] += 1
                counts["rows_superseded"] += len(rows)
                continue
            assert actor is not None  # guarded in handle(); dry_run handled above
            counts["rows_superseded"] += self._apply_cohort(
                rows, crit_low, crit_high, actor
            )
            counts["updated"] += 1
        return counts, customized_codes

    @staticmethod
    def _apply_cohort(
        rows: list[ReferenceRange],
        critical_low: Decimal | None,
        critical_high: Decimal | None,
        actor: StaffUser,
    ) -> int:
        """Close-and-reopen one test's active adult cohort atomically.

        Returns the number of rows touched. Rows that already start on the
        successor date (tenant provisioned today under the old code — no
        history to preserve) are updated in place; older rows are closed the
        day before and succeeded by a copy carrying the critical bounds.
        """
        today = timezone.localdate()
        new_from = max([today, *(row.effective_from for row in rows)])
        closing_to = new_from - timedelta(days=1)
        touched = 0
        with transaction.atomic():
            for row in rows:
                before = _range_snapshot(row)
                if row.effective_from >= new_from:
                    row.critical_low = critical_low
                    row.critical_high = critical_high
                    row.save(
                        update_fields=["critical_low", "critical_high", "updated_at"]
                    )
                    AuditLog.objects.create(
                        actor_id=actor.id,
                        action="catalog.range_updated",
                        entity_type="reference_range",
                        entity_id=row.id,
                        before_jsonb=before,
                        after_jsonb=_range_snapshot(row),
                    )
                    touched += 1
                    continue

                row.effective_to = closing_to
                row.save(update_fields=["effective_to", "updated_at"])
                successor = ReferenceRange.objects.create(
                    test_id=row.test_id,
                    sex=row.sex,
                    age_min_days=row.age_min_days,
                    age_max_days=row.age_max_days,
                    low=row.low,
                    high=row.high,
                    critical_low=critical_low,
                    critical_high=critical_high,
                    unit=row.unit,
                    effective_from=new_from,
                    effective_to=None,
                )
                after = _range_snapshot(successor)
                after["supersedes"] = str(row.id)
                AuditLog.objects.create(
                    actor_id=actor.id,
                    action="catalog.range_updated",
                    entity_type="reference_range",
                    entity_id=successor.id,
                    before_jsonb=before,
                    after_jsonb=after,
                )
                touched += 1
        return touched
