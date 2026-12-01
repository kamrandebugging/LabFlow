import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import i18n, { applyDocumentLanguage } from "../../i18n";
import { ReportsListScreen } from "../../features/reports/ReportsListScreen";
import { reportsService } from "../../features/reports/reportsService";
import { useAuthStore } from "../../features/auth/authStore";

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
          return {
            metric: "median_time",
            period: p,
            series: [
              { date: "2026-11-30", label: "Mon 30 Nov", value: 45 },
              { date: "2026-12-01", label: "Tue 1 Dec", value: 35 },
            ],
            previous_series: [
              { date: "2026-11-16", label: "Mon 16 Nov", value: 50 },
              { date: "2026-11-17", label: "Tue 17 Nov", value: 40 },
            ],
            total: null,
            average: 40,
            delta_pct: -11.1,
            previous_total: 45,
            best_day: { date: "2026-12-01", label: "Tue 1 Dec", value: 35 },
            hardest_day: { date: "2026-11-30", label: "Mon 30 Nov", value: 45 },
            by_day: [
              {
                date: "2026-12-01",
                label: "Tue 1 Dec",
                checks: 10,
                passed_pct: 90,
                review: 1,
                declined: 1,
                median_seconds: 35,
              },
            ],
          };
        }
        return {
          metric: m,
          period: p,
          series: [
            { date: "2026-11-30", label: "Mon 30 Nov", value: 12 },
            { date: "2026-12-01", label: "Tue 1 Dec", value: 18 },
          ],
          previous_series: [
            { date: "2026-11-16", label: "Mon 16 Nov", value: 10 },
            { date: "2026-11-17", label: "Tue 17 Nov", value: 15 },
          ],
          total: 30,
          average: null,
          delta_pct: 20,
          previous_total: 25,
          best_day: { date: "2026-12-01", label: "Tue 1 Dec", value: 18 },
          hardest_day: { date: "2026-11-30", label: "Mon 30 Nov", value: 12 },
          by_day: [
            {
              date: "2026-12-01",
              label: "Tue 1 Dec",
              checks: 18,
              passed_pct: null,
              review: 2,
              declined: 0,
              median_seconds: null,
            },
          ],
        };
      },
    );
  });

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
    void i18n.changeLanguage("en");
    applyDocumentLanguage("en");
  });

  it("renders analytics default view, switches metric to Median time, 7d, and toggles compare", async () => {
    renderReports();

    expect(await screen.findByText("30")).toBeInTheDocument();
    expect(screen.getByText("Total · 14 days")).toBeInTheDocument();
    expect(screen.getByText("Best day")).toBeInTheDocument();
    expect(screen.getByText("Hardest day")).toBeInTheDocument();
    expect(screen.getByTestId("trend-previous-line")).toBeInTheDocument();

    // Switch metric to Median time
    fireEvent.click(screen.getByRole("button", { name: "Median time" }));
    await waitFor(() => {
      expect(screen.getByText("Average · 14 days")).toBeInTheDocument();
      expect(screen.getByText("40s")).toBeInTheDocument();
    });

    // Switch period to 7d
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
