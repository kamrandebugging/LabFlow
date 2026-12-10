"""Reports Analytics aggregation (Admin Foundation / Prompt 2, Phase 1).

Computes real daily series for Checks, Pass rate, Median time (TAT), and
Declined (rejected + amended) from the Result, ResultApproval, and Report
tables in Asia/Karachi local time. Never invents data: days with zero
decisions have passed_pct=None, days with no published (first-finalised)
reports have median_seconds=None, and delta_pct is None when the previous
period is genuinely empty.

Locked rules (G-01/G-02/G-07):
- Every day-by-day row is internally consistent: a check is attributed to
  the day its RESULT was created, and its decision status is that result's
  CURRENT status. passed + review + declined == checks for every day.
- Pass rate definition (one definition everywhere): passed / decided, where
  decided = passed + declined (the locked spec's reference row: 2 checks,
  2 passed, 0 review, 0 declined -> 100%).
- Median time counts only published reports, measured from the report's
  FIRST finalisation (its first PDF version). An amendment re-finalises a
  report and must NOT create a second turnaround data point — otherwise a
  day with zero published results shows a bogus median (G-01).
- Best/Hardest tie-break: the EARLIEST day wins; tied days are listed in
  ``ties`` so the UI can say "tied Wed 2 Dec".
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from typing import Any

from django.db.models import Count, F, OuterRef, Q, Subquery
from django.db.models.functions import Coalesce, Least, TruncDate
from django.utils import timezone

from apps.reports.metrics import EXCLUDED_STATUSES, median_seconds, tat_seconds
from apps.reports.models import Report, ReportVersion
from apps.results.models import Result

VALID_METRICS = ("checks", "pass_rate", "median_time", "declined")
VALID_PERIODS = ("7d", "14d", "30d")

# Result status buckets (G-02): every status maps to exactly one bucket so
# passed + review + declined always accounts for every check of the day.
REVIEW_STATUSES = (Result.Status.ENTERED,)
PASSED_STATUSES = (Result.Status.APPROVED, Result.Status.AMENDED)
DECLINED_STATUSES = (Result.Status.REJECTED, Result.Status.WITHDRAWN)

# Only reports that actually reached a published state count for TAT.
PUBLISHED_REPORT_STATUSES = (Report.Status.FINAL, Report.Status.AMENDED)


def _day_label(d: date) -> str:
    return d.strftime("%a %d %b").replace(" 0", " ")


def humanize_duration(seconds: float | None) -> str:
    """Plain-English duration: 40s, 12m 5s, 1h 55m, 23h 7m (G-05)."""
    if seconds is None:
        return "—"
    total = int(round(seconds))
    if total < 60:
        return f"{total}s"
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours:
        return f"{hours}h {minutes:02d}m"
    if minutes < 60:
        return f"{minutes}m {secs:02d}s"
    return f"{total}s"


def _first_published_expr() -> Subquery:
    """Correlated subquery: a report's first PDF version timestamp (its first
    publication). Amendment re-finalisation bumps ``finalised_at`` and must not
    feed the TAT series a second time (G-01)."""
    return Subquery(
        ReportVersion.objects.filter(report=OuterRef("pk"))
        .order_by("created_at")
        .values("created_at")[:1]
    )


def compute_reports_analytics(
    metric: str = "checks",
    period: str = "14d",
    compare: bool = True,
) -> dict[str, Any]:
    if metric not in VALID_METRICS:
        metric = "checks"
    if period not in VALID_PERIODS:
        period = "14d"

    days = {"7d": 7, "14d": 14, "30d": 30}[period]
    tz = timezone.get_current_timezone()
    today = timezone.localdate()

    cur_start_date = today - timedelta(days=days - 1)
    prev_start_date = cur_start_date - timedelta(days=days)

    range_start = timezone.make_aware(datetime.combine(prev_start_date, time.min), tz)
    range_end = timezone.make_aware(
        datetime.combine(today + timedelta(days=1), time.min), tz
    )

    # 1. Result counts per day — anchored on the day the RESULT was created.
    # Buckets use the result's CURRENT status so passed+review+declined == checks.
    result_rows = (
        Result.objects.filter(created_at__gte=range_start, created_at__lt=range_end)
        .annotate(day=TruncDate("created_at", tzinfo=tz))
        .values("day")
        .annotate(
            checks=Count("id"),
            review=Count("id", filter=Q(status__in=REVIEW_STATUSES)),
            passed=Count("id", filter=Q(status__in=PASSED_STATUSES)),
            declined_status=Count("id", filter=Q(status__in=DECLINED_STATUSES)),
        )
    )
    checks_by_day: dict[Any, int] = {}
    review_by_day: dict[Any, int] = {}
    passed_by_day: dict[Any, int] = {}
    declined_by_day: dict[Any, int] = {}
    for row in result_rows:
        d = row["day"]
        checks_by_day[d] = int(row["checks"] or 0)
        review_by_day[d] = int(row["review"] or 0)
        passed_by_day[d] = int(row["passed"] or 0)
        declined_by_day[d] = int(row["declined_status"] or 0)

    # 2. Turnaround time (TAT) per day — bucketed on the day the report was
    # FIRST published (earliest ReportVersion, falling back to finalised_at),
    # computed only from published/finalised reports (G-01).
    report_rows = (
        Report.objects.filter(
            finalised_at__gte=range_start,
            finalised_at__lt=range_end,
            finalised_at__isnull=False,
            sample__collected_at__isnull=False,
            status__in=PUBLISHED_REPORT_STATUSES,
        )
        .exclude(sample__status__in=EXCLUDED_STATUSES)
        .annotate(
            first_published=Least(
                Coalesce(_first_published_expr(), F("finalised_at")),
                F("finalised_at"),
            )
        )
        .values_list("finalised_at", "sample__collected_at", "first_published")
    )
    tats_by_day: dict[Any, list[float]] = {}
    for finalised_at, collected_at, first_published in report_rows:
        effective = first_published or finalised_at
        # A re-finalisation (amendment) can fall inside the window while the
        # first publication sits outside it — bucket on first publication.
        sec = tat_seconds(collected_at, effective)
        if sec is None or sec < 0:
            continue
        local_day = timezone.localtime(effective, tz).date()
        tats_by_day.setdefault(local_day, []).append(sec)

    def build_day(d: date) -> dict[str, Any]:
        checks = checks_by_day.get(d, 0)
        review = review_by_day.get(d, 0)
        passed = passed_by_day.get(d, 0)
        declined = declined_by_day.get(d, 0)
        decided = passed + declined
        passed_pct = round((passed / decided) * 100.0, 1) if decided > 0 else None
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
            "_passed": passed,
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
    previous_has_data = False

    if metric in ("checks", "declined"):
        cur_sum = sum(int(metric_val(r) or 0) for r in cur_days)
        prev_sum = sum(int(metric_val(r) or 0) for r in prev_days)
        total = cur_sum
        previous_total = prev_sum
        previous_has_data = prev_sum > 0
        if prev_sum > 0:
            delta_pct = round(((cur_sum - prev_sum) / prev_sum) * 100.0, 1)
    elif metric == "pass_rate":
        cur_app = sum(r["_passed"] for r in cur_days)
        cur_dec = sum(r["_decided"] for r in cur_days)
        prev_app = sum(r["_passed"] for r in prev_days)
        prev_dec = sum(r["_decided"] for r in prev_days)
        average = round((cur_app / cur_dec) * 100.0, 1) if cur_dec > 0 else None
        prev_avg = round((prev_app / prev_dec) * 100.0, 1) if prev_dec > 0 else None
        previous_total = prev_avg
        previous_has_data = prev_avg is not None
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
        previous_has_data = prev_avg is not None
        if average is not None and prev_avg is not None and prev_avg > 0:
            delta_pct = round(((average - prev_avg) / prev_avg) * 100.0, 1)

    # Best / Hardest day — earliest day wins ties; tied days are reported
    # so the UI can name them (G-07).
    best_day: dict[str, Any] | None = None
    hardest_day: dict[str, Any] | None = None
    candidates = [
        (r["date"], r["label"], metric_val(r))
        for r in cur_days
        if metric_val(r) is not None
    ]
    if metric in ("checks", "declined") and total == 0:
        candidates = []

    def pick_extreme(
        rows: list[tuple[str, str, float | int | None]],
        key: Any,
    ) -> dict[str, Any] | None:
        decided = [r for r in rows if r[2] is not None]
        if not decided:
            return None
        values: list[float] = [float(r[2] or 0) for r in decided]
        extreme = key(values)
        matched = [r for r in decided if float(r[2] or 0) == extreme]
        winner = matched[0]  # cur_days is chronological -> earliest wins
        return {
            "date": winner[0],
            "label": winner[1],
            "value": winner[2],
            "ties": [{"date": r[0], "label": r[1]} for r in matched[1:]],
        }

    lower_is_better = metric in ("median_time", "declined")
    if candidates:
        best_key = min if lower_is_better else max
        hard_key = max if lower_is_better else min
        best_day = pick_extreme(candidates, best_key)
        hardest_day = pick_extreme(candidates, hard_key)

    by_day = [
        {
            "date": r["date"],
            "label": r["label"],
            "checks": r["checks"],
            "passed": r["_passed"],
            "passed_pct": r["passed_pct"],
            "review": r["review"],
            "declined": r["declined"],
            "median_seconds": r["median_seconds"],
            "median_label": humanize_duration(r["median_seconds"]),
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
        "average_label": (
            humanize_duration(average)
            if metric == "median_time" and average is not None
            else None
        ),
        "delta_pct": delta_pct,
        "previous_total": previous_total,
        "previous_total_label": (
            humanize_duration(previous_total)
            if metric == "median_time" and previous_total is not None
            else None
        ),
        "previous_has_data": previous_has_data,
        "best_day": best_day,
        "hardest_day": hardest_day,
        "by_day": by_day,
    }
