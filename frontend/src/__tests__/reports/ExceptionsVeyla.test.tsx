import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { ExceptionsScreen } from "../../features/reports/ExceptionsScreen";
import { resetExceptionsFeed } from "../../features/reports/exceptionsFeed";
import { reportsService } from "../../features/reports/reportsService";

vi.mock("../../features/reports/reportsService", () => ({
  reportsService: {
    getExceptions: vi.fn(),
  },
}));

const MIXED_EXCEPTIONS = {
  results: [
    {
      id: "stk-1",
      kind: "stuck_sample" as const,
      title: "Stuck sample ACC-105",
      severity: "warning" as const,
      reference_id: "smp-105",
      reference_code: "ACC-105",
      patient_name: "Bilal Ahmed",
      branch_name: "Main Lab",
      created_at: new Date(Date.now() - 5 * 3600_000).toISOString(),
      details: { sample_status: "in_process", patient_mrn: "MRN-105" },
    },
    {
      id: "del-1",
      kind: "failed_delivery" as const,
      title: "WhatsApp delivery failed",
      severity: "warning" as const,
      reference_id: "rep-103",
      reference_code: "ACC-103",
      patient_name: "Sana Tariq",
      branch_name: "Main Lab",
      created_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
      details: {
        contact: "+923001234567",
        last_error: "Gateway timeout",
        patient_mrn: "MRN-103",
      },
    },
    {
      id: "crit-1",
      kind: "critical_unacknowledged" as const,
      title: "Serum Potassium 6.9 mmol/L",
      severity: "critical" as const,
      reference_id: "res-101",
      reference_code: "ACC-101",
      patient_name: "Ayesha Khan",
      branch_name: "Gulberg",
      created_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
      details: { result_id: "res-101", patient_mrn: "MRN-101" },
    },
  ],
  counts: {
    total: 3,
    critical_unacknowledged: 1,
    failed_generation: 0,
    failed_delivery: 1,
    late_transfer: 0,
    stuck_sample: 1,
  },
};

describe("ExceptionsScreen — Veyla Triage Desk", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    resetExceptionsFeed();
    await i18n.changeLanguage("en");
    document.documentElement.removeAttribute("data-theme");
  });

  afterEach(async () => {
    await i18n.changeLanguage("en");
    document.documentElement.removeAttribute("data-theme");
  });

  it("renders groups in triage order (critical first), links critical to /results/:id, and labels failed delivery honestly as Open report", async () => {
    vi.mocked(reportsService.getExceptions).mockResolvedValueOnce(
      MIXED_EXCEPTIONS,
    );

    render(
      <MemoryRouter initialEntries={["/exceptions"]}>
        <ExceptionsScreen />
      </MemoryRouter>,
    );

    const critGroup = await screen.findByTestId(
      "exception-group-critical_unacknowledged",
    );
    const delGroup = screen.getByTestId("exception-group-failed_delivery");
    const stuckGroup = screen.getByTestId("exception-group-stuck_sample");

    // Critical appears before failed_delivery and stuck_sample in DOM order
    expect(
      critGroup.compareDocumentPosition(delGroup) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      delGroup.compareDocumentPosition(stuckGroup) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Critical row links to /results/res-101
    const reviewLink = within(critGroup).getByRole("link", {
      name: /Review result/i,
    });
    expect(reviewLink).toHaveAttribute("href", "/results/res-101");

    // Failed delivery uses honest "Open report" label, never "Retry delivery"
    expect(
      within(delGroup).getByRole("link", { name: /Open report/i }),
    ).toHaveAttribute("href", "/reports/rep-103");
    expect(screen.queryByText(/Retry delivery/i)).not.toBeInTheDocument();
  });

  it("filters loaded exceptions by triage strip and search without refetching", async () => {
    const user = userEvent.setup();
    vi.mocked(reportsService.getExceptions).mockResolvedValueOnce(
      MIXED_EXCEPTIONS,
    );

    render(
      <MemoryRouter initialEntries={["/exceptions"]}>
        <ExceptionsScreen />
      </MemoryRouter>,
    );

    await screen.findByTestId("exception-group-critical_unacknowledged");
    expect(reportsService.getExceptions).toHaveBeenCalledTimes(1);

    // Filter strip counts match
    const critPill = screen.getByTestId(
      "triage-filter-critical_unacknowledged",
    );
    expect(critPill).toHaveTextContent("1");
    await user.click(critPill);

    expect(
      screen.getByTestId("exception-group-critical_unacknowledged"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("exception-group-failed_delivery"),
    ).not.toBeInTheDocument();
    expect(reportsService.getExceptions).toHaveBeenCalledTimes(1);

    // Back to all, then search by MRN
    await user.click(screen.getByTestId("triage-filter-all"));
    const search = screen.getByPlaceholderText(/Search patient, MRN/i);
    await user.type(search, "MRN-103");

    expect(
      screen.getByTestId("exception-group-failed_delivery"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("exception-group-critical_unacknowledged"),
    ).not.toBeInTheDocument();
    expect(reportsService.getExceptions).toHaveBeenCalledTimes(1);
  });

  it("renders an intentional empty state and the last-checked time", async () => {
    vi.mocked(reportsService.getExceptions).mockResolvedValueOnce({
      results: [],
      counts: {
        total: 0,
        critical_unacknowledged: 0,
        failed_generation: 0,
        failed_delivery: 0,
        late_transfer: 0,
        stuck_sample: 0,
      },
    });

    render(
      <MemoryRouter initialEntries={["/exceptions"]}>
        <ExceptionsScreen />
      </MemoryRouter>,
    );

    const empty = await screen.findByTestId("exceptions-empty-state");
    expect(empty).toHaveTextContent("No active exceptions");
    expect(screen.getByText(/Last checked at/i)).toBeInTheDocument();
    // A clear bench shows no filters over nothing.
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("renders Urdu translations and dark mode without raw colour literals in CSS", async () => {
    await i18n.changeLanguage("ur");
    document.documentElement.setAttribute("data-theme", "dark");
    vi.mocked(reportsService.getExceptions).mockResolvedValueOnce(
      MIXED_EXCEPTIONS,
    );

    render(
      <MemoryRouter initialEntries={["/exceptions"]}>
        <ExceptionsScreen />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("استثناءات")).toBeInTheDocument();
    });
    expect(screen.queryByText("Exceptions")).not.toBeInTheDocument();

    const cssPath = path.resolve(
      process.cwd(),
      "src/features/reports/ExceptionsScreen.module.css",
    );
    const css = fs.readFileSync(cssPath, "utf8");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(/i);
    expect(css).not.toMatch(/\bhsla?\(/i);
  });
});
