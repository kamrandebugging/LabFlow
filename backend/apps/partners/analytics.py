"""Settlements Analytics aggregation (Admin Foundation / Prompt 2, Phase 2).

Aggregates real Settlement rows (Decimal, PKR) by calendar month (YYYY-MM)
for the last 6 months + previous 6 months. Never invents numbers.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any

from django.db.models import Count, Q, Sum
from django.utils import timezone

from apps.partners.models import Settlement

VALID_METRICS = ("loaded", "pending", "paid", "outstanding")


def _shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    idx = (year * 12 + (month - 1)) + delta
    y, m0 = divmod(idx, 12)
    return y, m0 + 1


def _month_label(ym: str) -> str:
    y, m = map(int, ym.split("-"))
    return date(y, m, 1).strftime("%b %Y")


def next_scheduled_draft_iso(today: date | None = None) -> str:
    """Next 1st-of-month 01:00 Asia/Karachi from Celery Beat schedule."""
    today = today or timezone.localdate()
    if today.day == 1:
        # Beat fires at 01:00 on the 1st; if we're already on the 1st, next is next month
        ny, nm = _shift_month(today.year, today.month, 1)
    else:
        ny, nm = _shift_month(today.year, today.month, 1)
    return f"{ny:04d}-{nm:02d}-01T01:00:00+05:00"


def compute_settlements_analytics(
    metric: str = "loaded",
    months: int = 6,
    compare: bool = True,
) -> dict[str, Any]:
    if metric not in VALID_METRICS:
        metric = "loaded"
    months = max(1, min(int(months), 12))

    today = timezone.localdate()
    cur_months = [
        f"{y:04d}-{m:02d}"
        for y, m in (
            _shift_month(today.year, today.month, -i)
            for i in range(months - 1, -1, -1)
        )
    ]
    prev_months = [
        f"{y:04d}-{m:02d}"
        for y, m in (
            _shift_month(today.year, today.month, -i)
            for i in range(months * 2 - 1, months - 1, -1)
        )
    ]

    all_periods = set(cur_months + prev_months)
    agg_rows = (
        Settlement.objects.filter(period__in=all_periods)
        .exclude(status=Settlement.Status.CANCELLED)
        .values("period")
        .annotate(
            partners=Count("referral_partner_id", distinct=True),
            batches=Count("id"),
            loaded=Sum("total"),
            pending=Sum("total", filter=Q(status=Settlement.Status.DRAFT)),
            approved=Sum(
                "total",
                filter=Q(
                    status__in=[
                        Settlement.Status.APPROVED,
                        Settlement.Status.SENT,
                        Settlement.Status.PAID,
                    ]
                ),
            ),
            paid=Sum("total", filter=Q(status=Settlement.Status.PAID)),
        )
    )
    by_period: dict[str, dict[str, Any]] = {}
    for r in agg_rows:
        loaded = r["loaded"] or Decimal("0.00")
        paid = r["paid"] or Decimal("0.00")
        by_period[r["period"]] = {
            "partners": int(r["partners"] or 0),
            "batches": int(r["batches"] or 0),
            "loaded": loaded,
            "pending": r["pending"] or Decimal("0.00"),
            "approved": r["approved"] or Decimal("0.00"),
            "paid": paid,
            "outstanding": loaded - paid,
        }

    def row_for(ym: str) -> dict[str, Any]:
        d = by_period.get(ym)
        if d is None:
            return {
                "period": ym,
                "label": _month_label(ym),
                "partners": 0,
                "batches": 0,
                "loaded": "0.00",
                "pending": "0.00",
                "approved": "0.00",
                "paid": "0.00",
                "outstanding": "0.00",
            }
        return {
            "period": ym,
            "label": _month_label(ym),
            "partners": d["partners"],
            "batches": d["batches"],
            "loaded": f"{d['loaded']:.2f}",
            "pending": f"{d['pending']:.2f}",
            "approved": f"{d['approved']:.2f}",
            "paid": f"{d['paid']:.2f}",
            "outstanding": f"{d['outstanding']:.2f}",
        }

    cur_rows = [row_for(ym) for ym in cur_months]
    prev_rows = [row_for(ym) for ym in prev_months]

    def val_dec(row: dict[str, Any]) -> Decimal:
        return Decimal(row[metric])

    total = sum((val_dec(r) for r in cur_rows), Decimal("0.00"))
    prev_total = sum((val_dec(r) for r in prev_rows), Decimal("0.00"))
    delta_pct: float | None = None
    if prev_total > Decimal("0.00"):
        delta_pct = float(
            round(((total - prev_total) / prev_total) * Decimal("100"), 1)
        )
    # G-06 rule: a bare dash only when the previous window is genuinely 0.
    previous_has_data = prev_total > Decimal("0.00")

    series = [
        {"period": r["period"], "label": r["label"], "value": float(val_dec(r))}
        for r in cur_rows
    ]
    previous_series = (
        [
            {"period": r["period"], "label": r["label"], "value": float(val_dec(r))}
            for r in prev_rows
        ]
        if compare
        else []
    )

    best_month: dict[str, Any] | None = None
    hardest_month: dict[str, Any] | None = None
    has_any = any(r["batches"] > 0 for r in cur_rows)
    if has_any:
        if metric in ("loaded", "paid"):
            best_key: Any = max
            hard_key: Any = min
        else:
            # pending / outstanding: lowest is best, highest is hardest
            best_key = min
            hard_key = max

        def pick(
            key: Any, rows: list[dict[str, Any]]
        ) -> dict[str, Any]:
            extreme = key(val_dec(r) for r in rows)
            matched = [r for r in rows if val_dec(r) == extreme]
            # Earliest month wins ties; the UI lists the tied months (G-07).
            return {
                "period": matched[0]["period"],
                "label": matched[0]["label"],
                "value": matched[0][metric],
                "ties": [
                    {"period": r["period"], "label": r["label"]}
                    for r in matched[1:]
                ],
            }

        best_month = pick(best_key, cur_rows)
        hardest_month = pick(hard_key, cur_rows)

    return {
        "metric": metric,
        "months": months,
        "series": series,
        "previous_series": previous_series,
        "total": f"{total:.2f}",
        "previous_total": f"{prev_total:.2f}",
        "previous_has_data": previous_has_data,
        "delta_pct": delta_pct,
        "best_month": best_month,
        "hardest_month": hardest_month,
        "by_month": list(reversed(cur_rows)),
        "next_draft_at": next_scheduled_draft_iso(today),
    }
