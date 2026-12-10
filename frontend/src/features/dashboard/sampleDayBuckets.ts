import { reportsService } from "../reports/reportsService";
import type { ReportsAnalyticsPeriod } from "../reports/types";

export interface SampleDayBucket {
  date: string;
  label: string;
  /** Real checks (results) that day. Never fabricated. */
  total: number;
  /** Passed -> Veyla "Passed" (teal). */
  ready: number;
  /** Awaiting review -> Veyla "Review" (grey). */
  review: number;
  /** Declined -> Veyla "Declined" (near-black). */
  declined: number;
}

const PERIOD_BY_DAYS: Record<number, ReportsAnalyticsPeriod> = {
  7: "7d",
  14: "14d",
  30: "30d",
};

/**
 * Per-day buckets for the "Checks per day" waffle.
 *
 * Task 18: the Overview waffle and the Reports day-by-day table must show the
 * same number for the same day, so both read the one server aggregate
 * (GET /reports/analytics). The old version paged /samples in the browser,
 * counted samples (not checks) and stopped at 20 pages, which is why the two
 * screens disagreed and a range could come back empty.
 */
export async function fetchSampleDayBuckets(
  days: number,
  signal?: AbortSignal,
): Promise<SampleDayBucket[]> {
  const period = PERIOD_BY_DAYS[days] ?? "14d";
  const data = await reportsService.getAnalytics({
    metric: "checks",
    period,
    compare: false,
  });
  if (signal?.aborted) return [];
  // by_day comes newest first; the waffle draws oldest -> newest.
  return [...data.by_day].reverse().map((row) => ({
    date: row.date,
    label: row.label,
    total: row.checks,
    ready: row.passed ?? 0,
    review: row.review,
    declined: row.declined,
  }));
}
