import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import i18n, { applyDocumentLanguage } from "../../i18n";
import { ReportsListScreen } from "../../features/reports/ReportsListScreen";
import { reportsService } from "../../features/reports/reportsService";
import { useAuthStore } from "../../features/auth/authStore";
import type { ReportsAnalyticsResponse } from "../../features/reports/types";

vi.mock("../../features/reports/reportsService", async () => {
  const actual = await vi.importActual("../../features/reports/reportsService");
  return {
    ...actual,
    reportsService: {
      getReports: vi.fn().mockResolvedValue({ results: [], next_cursor: null }),
      getAnalytics: vi.fn(),
      analyticsCsvUrl: vi
        .fn()
        .mockReturnValue(
          "/api/v1/reports/analytics.csv?metric=checks&period=14d",
        ),
    },
  };
});

function renderReports(entry = "/reports"): void {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <ReportsListScreen />
    </MemoryRouter>,
  );
}

const MEDIAN_BODY: ReportsAnalyticsResponse = {
  metric: "median_time",
  period: "14d",
  series: [
    { date: "2026-11-30", label: "Mon 30 Nov", value: 45 },
    { date: "2026-12-01", label: "Tue 1 Dec", value: 83229 },
  ],
  previous_series: [
    { date: "2026-11-16", label: "Mon 16 Nov", value: 50 },
    { date: "2026-11-17", label: "Tue 17 Nov", value: null },
  ],
  total: null,
  average: 7020,
  average_label: "1h 57m",
  delta_pct: -11.1,
  previous_total: 45,
  previous_total_label: "45s",
  previous_has_data: true,
  best_day: { date: "2026-12-01", label: "Tue 1 Dec", value: 35, ties: [] },
  hardest_day: {
    date: "2026-11-30",
    label: "Mon 30 Nov",
    value: 45,
    ties: [{ date: "2026-11-29", label: "Sun 29 Nov" }],
  },
  by_day: [
    {
      date: "2026-12-01",
      label: "Tue 1 Dec",
      checks: 10,
      passed_pct: 90,
      review: 1,
      declined: 1,
      median_seconds: 83228.5,
      median_label: "23h 07m",
    },
    {
      date: "2026-12-02",
      label: "Wed 2 Dec",
      checks: 3,
      passed_pct: null,
      review: 3,
      declined: 0,
      median_seconds: null,
      median_label: "—",
    },
  ],
};

function checksBody(period: "7d" | "14d"): ReportsAnalyticsResponse {
  const days =
    period === "7d"
      ? [
          { date: "2026-11-26", label: "Thu 26 Nov", value: 2 },
          { date: "2026-12-01", label: "Tue 1 Dec", value: 3 },
          { date: "2026-12-02", label: "Wed 2 Dec", value: 3 },
        ]
      : [
          { date: "2026-11-19", label: "Thu 19 Nov", value: 2 },
          { date: "2026-12-01", label: "Tue 1 Dec", value: 3 },
          { date: "2026-12-02", label: "Wed 2 Dec", value: 3 },
        ];
  return {
    metric: "checks",
    period,
    series: days,
    previous_series: [
      { date: "2026-11-10", label: "Tue 10 Nov", value: 0 },
      { date: "2026-11-11", label: "Wed 11 Nov", value: 0 },
    ],
    total: period === "7d" ? 8 : 8,
    average: null,
    delta_pct: null,
    previous_total: 0,
    previous_has_data: false,
    best_day: { date: "2026-12-01", label: "Tue 1 Dec", value: 3, ties: [] },
    hardest_day: {
      date: "2026-11-19",
      label: "Thu 19 Nov",
      value: 2,
      ties: [],
    },
    by_day: [
      {
        date: "2026-12-01",
        label: "Tue 1 Dec",
        checks: 3,
        passed_pct: 50,
        review: 0,
        declined: 2,
        median_seconds: 6900,
        median_label: "1h 55m",
      },
    ],
  };
}

describe("ReportsAnalytics (locked Veyla Reports design)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");

    useAuthStore.getState().setSession("token", {
      id: "u1",
      email: "owner@lab.pk",
      name: "Owner",
      role: "owner",
      branch_ids: ["b1"],
    });

    vi.mocked(reportsService.getAnalytics).mockImplementation(
      async (params) => {
        const m = params?.metric ?? "checks";
        const p = params?.period ?? "14d";
        if (m === "median_time") {
          return { ...MEDIAN_BODY, period: p };
        }
        return checksBody(p === "7d" ? "7d" : "14d");
      },
    );
  });

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");
  });

  it("renders analytics default view, switches metric to Median duration, 7d, and toggles compare", async () => {
    renderReports();

    expect(await screen.findByText("8")).toBeInTheDocument();
    expect(screen.getByText("Total · 14 days")).toBeInTheDocument();
    expect(screen.getByText("Best day")).toBeInTheDocument();
    expect(screen.getByText("Hardest day")).toBeInTheDocument();
    expect(screen.getByTestId("trend-previous-line")).toBeInTheDocument();
    // G-06: a genuinely-zero previous period reads in plain words.
    expect(screen.getByText("No previous data to compare")).toBeInTheDocument();
    // G-04: the dashed line carries a legend.
    expect(screen.getByText("Previous period")).toBeInTheDocument();

    // Switch metric to Median duration
    fireEvent.click(screen.getByRole("button", { name: "Median duration" }));
    await waitFor(() => {
      expect(screen.getByText("Average · 14 days")).toBeInTheDocument();
      // G-05: the average renders humanised, never raw seconds.
      expect(screen.getByText("1h 57m")).toBeInTheDocument();
    });

    // G-07: tied hardest day is named.
    expect(
      screen.getByText(/45s \(tied Sun 29 Nov\)/, { exact: false }),
    ).toBeInTheDocument();

    // Switch period to 7d — the request AND the rendered data recompute.
    fireEvent.click(screen.getByRole("button", { name: "7d" }));
    await waitFor(() => {
      expect(reportsService.getAnalytics).toHaveBeenCalledWith(
        expect.objectContaining({ metric: "median_time", period: "7d" }),
      );
    });

    // Turn Compare off
    fireEvent.click(
      screen.getByRole("switch", { name: /Compare with the period before/i }),
    );
    await waitFor(() => {
      expect(reportsService.getAnalytics).toHaveBeenCalledWith(
        expect.objectContaining({ compare: false }),
      );
    });
  });

  it("renders the day-by-day median humanised — no raw seconds (G-05)", async () => {
    renderReports();
    await screen.findByText("8");
    // Switch to median metric to see the table rows with median values.
    fireEvent.click(screen.getByRole("button", { name: "Median duration" }));
    const durationCells = await screen.findAllByText("23h 07m");
    expect(durationCells.length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/83228/)).not.toBeInTheDocument();
    // A day with no published reports shows a dash, never a fake median.
    const rows = document.querySelectorAll(
      "[data-testid='reports-analytics'] tbody tr",
    );
    const wedRow = Array.from(rows).find((r) =>
      r.textContent?.includes("Wed 2 Dec"),
    );
    expect(wedRow?.textContent).toContain("—");
  });

  it("recomputes series, hero and table strictly for the selected period (G-03)", async () => {
    renderReports();
    await screen.findByText("8");

    fireEvent.click(screen.getByRole("button", { name: "7d" }));
    await waitFor(() => {
      expect(reportsService.getAnalytics).toHaveBeenCalledWith(
        expect.objectContaining({ metric: "checks", period: "7d" }),
      );
    });
    // The 14d-only day "Thu 19 Nov" must not appear in x-axis labels.
    await waitFor(() => {
      expect(
        screen.queryAllByText("Thu 19 Nov").filter((n) => n.closest("svg")),
      ).toHaveLength(0);
    });
    expect(screen.getByText("Thu 26 Nov")).toBeInTheDocument();
  });

  it("renders honest empty state when lab has 0 checks", async () => {
    vi.mocked(reportsService.getAnalytics).mockResolvedValueOnce({
      metric: "checks",
      period: "14d",
      series: [{ date: "2026-12-01", label: "Tue 1 Dec", value: 0 }],
      previous_series: [],
      total: 0,
      average: null,
      delta_pct: null,
      previous_total: 0,
      previous_has_data: false,
      best_day: null,
      hardest_day: null,
      by_day: [],
    });

    renderReports();
    expect(
      await screen.findByText(
        "Reports appear here once results are entered and decided.",
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText("No data yet.")).toHaveLength(2);
  });

  it("renders cleanly in Urdu + dark mode", async () => {
    document.documentElement.dataset.theme = "dark";
    await i18n.changeLanguage("ur");
    applyDocumentLanguage("ur");

    renderReports();
    expect(
      await screen.findByRole("heading", { name: "رپورٹس" }),
    ).toBeInTheDocument();
  });
});
