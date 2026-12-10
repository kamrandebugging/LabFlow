import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchSampleDayBuckets } from "../../features/dashboard/sampleDayBuckets";
import { reportsService } from "../../features/reports/reportsService";
import { sampleService } from "../../features/samples/sampleService";

vi.mock("../../features/reports/reportsService", () => ({
  reportsService: { getAnalytics: vi.fn() },
}));
vi.mock("../../features/samples/sampleService", () => ({
  sampleService: { listSamples: vi.fn() },
}));

// Task 18: the Overview waffle must show the same per-day numbers as the
// Reports day-by-day table, so both read GET /reports/analytics.
describe("fetchSampleDayBuckets (task 18)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses the reports analytics aggregate, not client-side sample paging", async () => {
    vi.mocked(reportsService.getAnalytics).mockResolvedValue({
      by_day: [
        {
          date: "2026-12-07",
          label: "Mon 7",
          checks: 21,
          passed: 15,
          passed_pct: 78.9,
          review: 2,
          declined: 4,
          median_seconds: null,
          median_label: "",
        },
      ],
    } as never);

    const buckets = await fetchSampleDayBuckets(14);

    expect(reportsService.getAnalytics).toHaveBeenCalledWith({
      metric: "checks",
      period: "14d",
      compare: false,
    });
    expect(sampleService.listSamples).not.toHaveBeenCalled();
    expect(buckets).toEqual([
      {
        date: "2026-12-07",
        label: "Mon 7",
        total: 21,
        ready: 15,
        review: 2,
        declined: 4,
      },
    ]);
  });

  it("orders days oldest to newest for the waffle", async () => {
    const row = {
      passed_pct: null,
      review: 0,
      declined: 0,
      median_seconds: null,
      median_label: "",
    };
    vi.mocked(reportsService.getAnalytics).mockResolvedValue({
      by_day: [
        { ...row, date: "2026-12-08", label: "Tue 8", checks: 2, passed: 2 },
        { ...row, date: "2026-12-07", label: "Mon 7", checks: 1, passed: 1 },
      ],
    } as never);
    const buckets = await fetchSampleDayBuckets(7);
    expect(buckets.map((b) => b.date)).toEqual(["2026-12-07", "2026-12-08"]);
  });

  it("asks the server for the 30-day window too", async () => {
    vi.mocked(reportsService.getAnalytics).mockResolvedValue({
      by_day: [],
    } as never);
    await fetchSampleDayBuckets(30);
    expect(reportsService.getAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({ period: "30d" }),
    );
  });
});
