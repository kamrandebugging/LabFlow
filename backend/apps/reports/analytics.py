"""Reports Analytics aggregation (Admin Foundation / Prompt 2, Phase 1).

Computes real daily series for Checks, Pass rate, Median time (TAT), and
Declined (rejected + amended) from the Result, ResultApproval, and Report
tables in Asia/Karachi local time. Never invents data: days with zero
decisions have passed_pct=None, days with no finalised reports have
median_seconds=None, and delta_pct is None when the previous period is 0.
"""

from __future__ import annotations

from datetime import datetime, time, timedelta
from typing import Any

from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.utils import timezone

from apps.reports.metrics import EXCLUDED_STATUSES, median_seconds, tat_seconds
from apps.reports.models import Report
from apps.results.models import Result, ResultApproval

VALID_METRICS = ("checks", "pass_rate", "median_time", "declined")
VALID_PERIODS = ("7d", "14d")


def _day_label(d: Any) -> str:
    return d.strftime("%a %d %b").replace(" 0", " ")


def compute_reports_analytics(
    metric: str = "checks",
    period: str = "14d",
    compare: bool = True,
) -> dict[str, Any]:
    if metric not in VALID_METRICS:
        metric = "checks"
    if period not in VALID_PERIODS:
        period = "14d"

    days = 7 if period == "7d" else 14
    tz = timezone.get_current_timezone()
    today = timezone.localdate()

    cur_start_date = today - timedelta(days=days - 1)
    prev_start_date = cur_start_date - timedelta(days=days)

    range_start = timezone.make_aware(datetime.combine(prev_start_date, time.min), tz)
    range_end = timezone.make_aware(
        datetime.combine(today + timedelta(days=1), time.min), tz
    )

    # 1. Result counts per day (checks, in-review, amendments)
    result_rows = (
        Result.objects.filter(created_at__gte=range_start, created_at__lt=range_end)
        .annotate(day=TruncDate("created_at", tzinfo=tz))
        .values("day")
        .annotate(
            checks=Count("id"),
            review=Count("id", filter=Q(status=Result.Status.ENTERED)),
            amended=Count("id", filter=Q(supersedes__isnull=False)),
        )
    )
    checks_by_day: dict[Any, int] = {}
    review_by_day: dict[Any, int] = {}
    amended_by_day: dict[Any, int] = {}
    for row in result_rows:
        d = row["day"]
        checks_by_day[d] = int(row["checks"] or 0)
        review_by_day[d] = int(row["review"] or 0)
        amended_by_day[d] = int(row["amended"] or 0)

    # 2. Approval decisions per day (approved, rejected)
    approval_rows = (
        ResultApproval.objects.filter(
            created_at__gte=range_start, created_at__lt=range_end
        )
        .annotate(day=TruncDate("created_at", tzinfo=tz))
        .values("day")
        .annotate(
            approved=Count("id", filter=Q(decision=ResultApproval.Decision.APPROVED)),
            rejected=Count("id", filter=Q(decision=ResultApproval.Decision.REJECTED)),
        )
    )
    approved_by_day: dict[Any, int] = {}
    rejected_by_day: dict[Any, int] = {}
    for a_row in approval_rows:
        d = a_row["day"]
        approved_by_day[d] = int(a_row["approved"] or 0)
        rejected_by_day[d] = int(a_row["rejected"] or 0)

    # 3. Turnaround time (TAT) from finalised reports
    report_rows = (
        Report.objects.filter(
            finalised_at__gte=range_start,
            finalised_at__lt=range_end,
            sample__collected_at__isnull=False,
        )
        .exclude(sample__status__in=EXCLUDED_STATUSES)
        .values_list("finalised_at", "sample__collected_at")
    )
    tats_by_day: dict[Any, list[float]] = {}
    for finalised_at, collected_at in report_rows:
        sec = tat_seconds(collected_at, finalised_at)
        if sec is None or sec < 0:
            continue
        local_day = timezone.localtime(finalised_at, tz).date()
        tats_by_day.setdefault(local_day, []).append(sec)

    def build_day(d: Any) -> dict[str, Any]:
        checks = checks_by_day.get(d, 0)
        review = review_by_day.get(d, 0)
        approved = approved_by_day.get(d, 0)
        rejected = rejected_by_day.get(d, 0)
        amended = amended_by_day.get(d, 0)
        decided = approved + rejected
        passed_pct = round((approved / decided) * 100.0, 1) if decided > 0 else None
        declined = rejected + amended
        med = median_seconds(tats_by_day.get(d, []))
        median_sec = round(med, 1) if med is not None else None
        return {
            "date": d.isoformat(),
            "label": _day_label(d),
            "checks": checks,
            "passed_pct": passed_pct,
            "review": review,
            "declined": declined,
            "median_seconds": median_sec,
            "_approved": approved,
            "_decided": decided,
            "_tats": tats_by_day.get(d, []),
        }

    cur_days = [build_day(cur_start_date + timedelta(days=i)) for i in range(days)]
    prev_days = [build_day(prev_start_date + timedelta(days=i)) for i in range(days)]

    def metric_val(row: dict[str, Any]) -> float | int | None:
        if metric == "checks":
            return row["checks"]
        if metric == "pass_rate":
            return row["passed_pct"]
        if metric == "median_time":
            return row["median_seconds"]
        return row["declined"]

    series = [
        {"date": r["date"], "label": r["label"], "value": metric_val(r)}
        for r in cur_days
    ]
    previous_series = (
        [
            {"date": r["date"], "label": r["label"], "value": metric_val(r)}
            for r in prev_days
        ]
        if compare
        else []
    )

    total: int | None = None
    average: float | None = None
    previous_total: int | float | None = None
    delta_pct: float | None = None

    if metric in ("checks", "declined"):
        cur_sum = sum(int(metric_val(r) or 0) for r in cur_days)
        prev_sum = sum(int(metric_val(r) or 0) for r in prev_days)
        total = cur_sum
        previous_total = prev_sum
        if prev_sum > 0:
            delta_pct = round(((cur_sum - prev_sum) / prev_sum) * 100.0, 1)
    elif metric == "pass_rate":
        cur_app = sum(r["_approved"] for r in cur_days)
        cur_dec = sum(r["_decided"] for r in cur_days)
        prev_app = sum(r["_approved"] for r in prev_days)
        prev_dec = sum(r["_decided"] for r in prev_days)
        average = round((cur_app / cur_dec) * 100.0, 1) if cur_dec > 0 else None
        prev_avg = round((prev_app / prev_dec) * 100.0, 1) if prev_dec > 0 else None
        previous_total = prev_avg
        if average is not None and prev_avg is not None and prev_avg > 0:
            delta_pct = round(((average - prev_avg) / prev_avg) * 100.0, 1)
    else:  # median_time
        cur_all_tats = [v for r in cur_days for v in r["_tats"]]
        prev_all_tats = [v for r in prev_days for v in r["_tats"]]
        cur_med = median_seconds(cur_all_tats)
        prev_med = median_seconds(prev_all_tats)
        average = round(cur_med, 1) if cur_med is not None else None
        prev_avg = round(prev_med, 1) if prev_med is not None else None
        previous_total = prev_avg
        if average is not None and prev_avg is not None and prev_avg > 0:
            delta_pct = round(((average - prev_avg) / prev_avg) * 100.0, 1)

    # Best / Hardest day
    best_day: dict[str, Any] | None = None
    hardest_day: dict[str, Any] | None = None
    candidates = [
        (r["date"], r["label"], metric_val(r))
        for r in cur_days
        if metric_val(r) is not None
    ]
    if metric in ("checks", "declined") and total == 0:
        candidates = []

    if candidates:
        if metric in ("checks", "pass_rate"):
            best_row = max(candidates, key=lambda x: float(x[2] or 0))
            hard_row = min(candidates, key=lambda x: float(x[2] or 0))
        else:
            # median_time: fastest (min) is best; declined: fewest (min) is best
            best_row = min(candidates, key=lambda x: float(x[2] or 0))
            hard_row = max(candidates, key=lambda x: float(x[2] or 0))
        best_day = {"date": best_row[0], "label": best_row[1], "value": best_row[2]}
        hardest_day = {"date": hard_row[0], "label": hard_row[1], "value": hard_row[2]}

    by_day = [
        {
            "date": r["date"],
            "label": r["label"],
            "checks": r["checks"],
            "passed_pct": r["passed_pct"],
            "review": r["review"],
            "declined": r["declined"],
            "median_seconds": r["median_seconds"],
        }
        for r in reversed(cur_days)
    ]

    return {
        "metric": metric,
        "period": period,
        "series": series,
        "previous_series": previous_series,
        "total": total,
        "average": average,
        "delta_pct": delta_pct,
        "previous_total": previous_total,
        "best_day": best_day,
        "hardest_day": hardest_day,
        "by_day": by_day,
    }
