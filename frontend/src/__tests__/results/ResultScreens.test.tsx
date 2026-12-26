/**
 * Vitest tests for Results Management Suite (Screens 21–25).
 * TDD: RED -> GREEN.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { useAuthStore } from "../../features/auth/authStore";
import { resultsService } from "../../features/results/resultsService";
import type { WorklistItem } from "../../features/results/types";
import { sampleService } from "../../features/samples/sampleService";
import { settingsService } from "../../features/settings/settingsService";
import type { Branch } from "../../features/settings/types";
import i18n from "../../i18n";
import {
  peekNotifications,
  resetResultsNotifications,
} from "../../features/results/resultsNotifications";
import { ResultsNotificationBell } from "../../features/results/ResultsNotificationBell";
import {
  WorklistScreen,
  ResultEntryScreen,
  ApprovalsQueueScreen,
  ResultDetailScreen,
  AmendResultScreen,
} from "../../features/results";

// Mock dependencies
vi.mock("../../features/results/resultsService", () => ({
  resultsService: {
    getWorklist: vi.fn(),
    getApprovalsQueue: vi.fn(),
    getResultDetail: vi.fn(),
    getSampleResults: vi.fn().mockResolvedValue([]),
    getPreviousResults: vi.fn().mockResolvedValue([]),
    submitResults: vi.fn(),
    approveResult: vi.fn(),
    amendResult: vi.fn(),
    withdrawResult: vi.fn(),
    recordCriticalNotification: vi.fn(),
  },
}));

vi.mock("../../features/samples/sampleService", () => ({
  sampleService: {
    getSample: vi.fn(),
    listSamples: vi.fn(),
  },
}));

// Only WorklistScreen reads branches; a stable empty default keeps every other
// screen in this file unaffected.
vi.mock("../../features/settings/settingsService", () => ({
  settingsService: {
    getBranches: vi.fn().mockResolvedValue([]),
  },
}));

const read = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");

/** Body of the first CSS block whose selector starts at `selector`. */
function cssBlock(css: string, selector: string): string {
  const start = css.indexOf(selector);
  if (start === -1) return "";
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  return css.slice(open + 1, close);
}

const worklistCss = read("../../features/results/WorklistScreen.module.css");
const worklistSource = read("../../features/results/WorklistScreen.tsx");
const amendCss = read("../../features/results/AmendResultScreen.module.css");
const amendSource = read("../../features/results/AmendResultScreen.tsx");
const detailCss = read("../../features/results/ResultDetailScreen.module.css");
const detailSource = read("../../features/results/ResultDetailScreen.tsx");
const deskCss = read("../../features/results/ui/desk.module.css");
const gaugeCss = read("../../features/results/ui/RangeGauge.module.css");
const approvalsCss = read(
  "../../features/results/ApprovalsQueueScreen.module.css",
);
const approvalsSource = read("../../features/results/ApprovalsQueueScreen.tsx");

/** Raw colour utilities that must never appear in the three desk screens. */
const RAW_COLOUR =
  /\b(?:bg|text|border|ring|from|to|accent|fill|shadow)-(?:slate|teal|red|emerald|green|amber|sky|gray|zinc|white|black|orange|rose|blue|cyan)-\d{2,4}\b/;

/**
 * The notification store is module-level so the header bell and the screens can
 * share it. Every test therefore starts from an empty store and English.
 */
afterEach(() => {
  resetResultsNotifications();
  i18n.changeLanguage("en");
  document.documentElement.removeAttribute("data-theme");
});

describe("Screen 21: Technician Worklist (/worklist)", () => {
  const hoursAgo = (hours: number): string =>
    new Date(Date.now() - hours * 3600000).toISOString();

  /** One sample per worklist status, plus a second pending-entry row. */
  const mixedWorklist: WorklistItem[] = [
    {
      sample_id: "smp-101",
      accession_id: "ACC-101",
      patient_id: "pat-101",
      patient_name: "Ali Hasan",
      patient_mrn: "MRN-101",
      branch_id: "br-01",
      tests: ["Complete Blood Count (CBC)"],
      collected_at: hoursAgo(3),
      waiting_time: "3h 0m",
      status: "awaiting_receipt",
    },
    {
      sample_id: "smp-102",
      accession_id: "ACC-102",
      patient_id: "pat-102",
      patient_name: "Sana Mir",
      patient_mrn: "MRN-102",
      branch_id: "br-01",
      tests: ["Lipid Profile"],
      collected_at: hoursAgo(1.2),
      waiting_time: "1h 10m",
      status: "pending_entry",
    },
    {
      sample_id: "smp-103",
      accession_id: "ACC-103",
      patient_id: "pat-103",
      patient_name: "Bilal Ahmed",
      patient_mrn: "MRN-103",
      branch_id: "br-02",
      tests: ["HbA1c"],
      collected_at: hoursAgo(0.75),
      waiting_time: "45m",
      status: "pending_entry",
    },
    {
      sample_id: "smp-104",
      accession_id: "ACC-104",
      patient_id: "pat-104",
      patient_name: "Hira Shah",
      patient_mrn: "MRN-104",
      branch_id: "br-01",
      tests: ["TSH"],
      collected_at: hoursAgo(2.1),
      waiting_time: "2h 5m",
      status: "in_process",
    },
    {
      sample_id: "smp-105",
      accession_id: "ACC-105",
      patient_id: "pat-105",
      patient_name: "Imran Khalil",
      patient_mrn: "MRN-105",
      branch_id: "br-02",
      tests: ["Vitamin D"],
      collected_at: hoursAgo(5),
      waiting_time: "5h 0m",
      status: "rejected",
    },
  ];

  const deadBranch: Branch = {
    id: "br-99",
    code: "CIV",
    name: "Civility Branch",
    address: null,
    phone: null,
    is_collection_centre: false,
    result_entry_enabled: true,
    deleted_at: null,
  };

  function renderWorklist(): void {
    render(
      <MemoryRouter initialEntries={["/worklist"]}>
        <Routes>
          <Route path="/worklist" element={<WorklistScreen />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    // These tests read the table; the board is the default view.
    localStorage.setItem("labflow.worklist.view", "list");
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: "usr-tech-01",
        email: "tech@labflow.pk",
        name: "Usman Tariq",
        role: "technician",
        branch_ids: ["br-01"],
      },
    });
  });

  afterEach(() => localStorage.removeItem("labflow.worklist.view"));

  /** The next specimen also shows in the focus card, so read the table. */
  const findTable = async (): Promise<ReturnType<typeof within>> =>
    within(await screen.findByRole("table"));

  it("renders header, telemetry badge, and populated worklist table", async () => {
    vi.mocked(resultsService.getWorklist).mockResolvedValueOnce([
      {
        sample_id: "smp-001",
        accession_id: "CDL20261020000041",
        patient_id: "pat-001",
        patient_name: "Muhammad Imran",
        patient_mrn: "MRN-2026-00417",
        tests: ["Complete Blood Count (CBC)"],
        collected_at: new Date(Date.now() - 7500000).toISOString(),
        waiting_time: "2h 5m",
        status: "pending_entry",
      },
      {
        sample_id: "smp-002",
        accession_id: "CDL20261020000038",
        patient_id: "pat-002",
        patient_name: "Fatima Noor",
        patient_mrn: "MRN-2026-00389",
        tests: ["Lipid Profile"],
        collected_at: new Date(Date.now() - 6000000).toISOString(),
        waiting_time: "1h 40m",
        status: "in_process",
      },
    ]);

    render(
      <MemoryRouter initialEntries={["/worklist"]}>
        <Routes>
          <Route path="/worklist" element={<WorklistScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.queryByText(/Live Telemetry Synchronized/i),
    ).not.toBeInTheDocument();
    const list = await findTable();
    expect(list.getByText("CDL20261020000041")).toBeInTheDocument();
    expect(list.getByText("Muhammad Imran")).toBeInTheDocument();
    expect(list.getByText("2h 5m")).toBeInTheDocument();

    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row");
    // header + 2 data rows
    expect(rows).toHaveLength(3);
    expect(
      within(rows[1] as HTMLElement).getByText("Pending Entry"),
    ).toBeInTheDocument();
    expect(
      within(rows[2] as HTMLElement).getByText("In process"),
    ).toBeInTheDocument();

    // A started sample is opened, a received one is entered.
    expect(list.getAllByRole("link", { name: /Enter results/i })).toHaveLength(
      1,
    );
    expect(list.getAllByRole("link", { name: /Open results/i })).toHaveLength(
      1,
    );
  });

  it("renders an honest empty state when worklist contains 0 items", async () => {
    vi.mocked(resultsService.getWorklist).mockResolvedValueOnce([]);

    render(
      <MemoryRouter initialEntries={["/worklist"]}>
        <Routes>
          <Route path="/worklist" element={<WorklistScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(/No pending specimens in the worklist/i),
    ).toBeInTheDocument();
  });

  it("renders error state with retry when service call fails", async () => {
    vi.mocked(resultsService.getWorklist).mockRejectedValueOnce(
      new Error("Failed to load clinical worklist."),
    );

    renderWorklist();

    expect(
      await screen.findByText(/Failed to load clinical worklist/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();
  });

  it("offers Receive to the technician but not the pathologist the API refuses", async () => {
    vi.mocked(resultsService.getWorklist).mockResolvedValue(mixedWorklist);
    renderWorklist();
    const list = await findTable();
    expect(
      list.getByRole("button", { name: /Receive sample/ }),
    ).toBeInTheDocument();
    cleanup();

    const user = useAuthStore.getState().user!;
    useAuthStore.setState({ user: { ...user, role: "pathologist" } });
    renderWorklist();
    await findTable();
    expect(
      screen.queryByRole("button", { name: /Receive sample/ }),
    ).not.toBeInTheDocument();
  });

  it("keeps full-queue KPI and tab counts when a status tab is selected", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getWorklist).mockResolvedValue(mixedWorklist);

    renderWorklist();
    await findTable();

    const totalCard = screen.getByText("Total Pending").parentElement;
    expect(totalCard).not.toBeNull();
    // Task 21: the rejected sample is not pending work.
    expect(within(totalCard as HTMLElement).getByText("4")).toBeInTheDocument();

    // Awaiting Receipt 1 · Pending Entry 2 · In Process 1 · Rejected 1
    const tabFor = (name: RegExp) => screen.getByRole("tab", { name });
    expect(within(tabFor(/^All/)).getByText("5")).toBeInTheDocument();
    expect(
      within(tabFor(/^Awaiting Receipt/)).getByText("1"),
    ).toBeInTheDocument();
    expect(within(tabFor(/^Pending Entry/)).getByText("2")).toBeInTheDocument();
    expect(within(tabFor(/^In Process/)).getByText("1")).toBeInTheDocument();
    expect(within(tabFor(/^Rejected/)).getByText("1")).toBeInTheDocument();

    await user.click(tabFor(/^Pending Entry/));

    // Only the two pending-entry rows are displayed now.
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).queryByText("ACC-101")).not.toBeInTheDocument();

    // ...but the counts still describe the full queue, not the visible slice.
    // Task 21: the rejected sample is not pending work.
    expect(within(totalCard as HTMLElement).getByText("4")).toBeInTheDocument();
    expect(within(tabFor(/^All/)).getByText("5")).toBeInTheDocument();
    expect(
      within(tabFor(/^Awaiting Receipt/)).getByText("1"),
    ).toBeInTheDocument();
    expect(within(tabFor(/^In Process/)).getByText("1")).toBeInTheDocument();
    expect(within(tabFor(/^Rejected/)).getByText("1")).toBeInTheDocument();
    expect(within(tabFor(/^Pending Entry/)).getByText("2")).toBeInTheDocument();

    // Switching tabs never refetches and never shows the loading spinner.
    expect(resultsService.getWorklist).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByText(/Loading clinical worklist/i),
    ).not.toBeInTheDocument();
  });

  it("renders a visible status dot with a token background per status", async () => {
    vi.mocked(resultsService.getWorklist).mockResolvedValue(mixedWorklist);

    renderWorklist();
    await findTable();

    // Every status pill renders its dot element.
    const awaitingRow = (await findTable()).getByText("ACC-101").closest("tr");
    expect(awaitingRow).not.toBeNull();
    const dot = awaitingRow!.querySelector('[class*="statusDot"]');
    expect(dot).not.toBeNull();

    // Static check: the dot has a token background, per status tone.
    expect(cssBlock(worklistCss, ".statusDot {")).toContain(
      "background-color: var(--color-text-muted)",
    );
    expect(
      cssBlock(worklistCss, ".statusAwaitingReceipt .statusDot {"),
    ).toContain("background-color: var(--color-warning)");
    expect(cssBlock(worklistCss, ".statusPendingEntry .statusDot,")).toContain(
      "background-color: var(--color-info)",
    );
    expect(cssBlock(worklistCss, ".statusInProcess .statusDot {")).toContain(
      "background-color: var(--color-accent-text)",
    );
    expect(cssBlock(worklistCss, ".statusRejected .statusDot {")).toContain(
      "background-color: var(--color-danger)",
    );
  });

  it("uses the shared token banner for load errors", async () => {
    vi.mocked(resultsService.getWorklist).mockRejectedValueOnce(
      new Error("Failed to load clinical worklist."),
    );

    renderWorklist();

    const banner = await screen.findByRole("alert");
    expect(banner.className).toContain("banner");
    expect(banner.className).toContain("errorBanner");
    expect(banner.textContent).toContain("Failed to load clinical worklist.");
    expect(within(banner).getByRole("button", { name: /Retry/i })).toBeTruthy();

    // No raw Tailwind red utilities survive anywhere in the screen.
    expect(worklistSource).not.toMatch(/bg-red-50|border-red-200|text-red-700/);
    expect(worklistSource).not.toMatch(/text-red-600/);
  });

  it("distinguishes a filtered-empty queue and clears filters back to all", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getWorklist).mockResolvedValue(mixedWorklist);
    vi.mocked(settingsService.getBranches).mockResolvedValueOnce([deadBranch]);

    renderWorklist();
    await findTable();
    await waitFor(() =>
      expect(screen.getByLabelText(/Branch filter/i)).toHaveTextContent(
        "Civility Branch",
      ),
    );

    await user.selectOptions(screen.getByLabelText(/Branch filter/i), "br-99");

    expect(
      screen.getByText("No specimens match your filters"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("No pending specimens in the worklist"),
    ).not.toBeInTheDocument();

    const clear = screen.getByRole("button", { name: /Clear filters/i });
    await user.click(clear);

    // Rows restored, branch back to all, tab unchanged.
    expect((await findTable()).getByText("ACC-101")).toBeInTheDocument();
    expect(screen.getByLabelText(/Branch filter/i)).toHaveValue("all");
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(
      6,
    );
  });
});

describe("Screen 22: Result Entry (/results/entry/:sampleId)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: "usr-tech-01",
        email: "tech@labflow.pk",
        name: "Usman Tariq",
        role: "technician",
        branch_ids: ["br-01"],
      },
    });

    vi.mocked(sampleService.getSample).mockResolvedValue({
      id: "smp-001",
      accession_id: "CDL20261020000041",
      invoice_id: "inv-001",
      patient_id: "pat-001",
      patient_name: "Muhammad Imran",
      patient_mrn: "MRN-2026-00417",
      patient_sex: "M",
      patient_age_years: 34,
      branch_id: "br-01",
      branch_name: "Gulberg Branch",
      status: "received",
      tests: ["Hemoglobin (Hb)", "WBC", "Platelets"],
      collected_at: "2026-10-20T09:15:00Z",
      collected_by: "usr-tech-01",
      sample_tests: [
        {
          id: "st-1",
          test_id: "test-hb",
          test_name: "Hemoglobin (Hb)",
          test_code: "HB",
          invoice_item_id: "item-1",
          category: "Complete Blood Count",
          unit: "g/dL",
          reference_range: {
            low: "13.0",
            high: "17.0",
            unit: "g/dL",
          },
          panel_codes: ["CBC"],
        },
        {
          id: "st-2",
          test_id: "test-wbc",
          test_name: "WBC",
          test_code: "WBC",
          invoice_item_id: "item-1",
          category: "Complete Blood Count",
          unit: "×10⁹/L",
          reference_range: {
            low: "4.0",
            high: "11.0",
            unit: "×10⁹/L",
          },
          panel_codes: ["CBC"],
        },
        {
          id: "st-3",
          test_id: "test-plt",
          test_name: "Platelets",
          test_code: "PLT",
          invoice_item_id: "item-1",
          category: "Complete Blood Count",
          unit: "×10⁹/L",
          reference_range: {
            low: "150",
            high: "410",
            unit: "×10⁹/L",
          },
          panel_codes: ["CBC"],
        },
      ],
    });
  });

  it("renders patient demographics, test parameters, and validates reference ranges", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findAllByText("Muhammad Imran")).not.toHaveLength(0);
    expect(screen.getAllByText("MRN-2026-00417").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Hemoglobin \(Hb\)/i).length).toBeGreaterThan(0);

    // Find input for Hemoglobin
    const hbInput = screen.getByLabelText(/Hemoglobin.*value/i);
    await user.clear(hbInput);
    await user.type(hbInput, "18.5"); // High: reference is 13.0 - 17.0

    // High flag badge should appear
    expect(await screen.findByText(/High/i)).toBeInTheDocument();
    expect(hbInput.closest('[data-flag="high"]')).not.toBeNull();

    // Type low value
    await user.clear(hbInput);
    await user.type(hbInput, "10.2"); // Low
    expect(await screen.findByText(/^Low$/i)).toBeInTheDocument();
    expect(hbInput.closest('[data-flag="low"]')).not.toBeNull();
  });

  it("shows Age not recorded and a visible no-range note (task 21)", async () => {
    const base = await sampleService.getSample("smp-001");
    vi.mocked(sampleService.getSample).mockResolvedValueOnce({
      ...base,
      patient_age_years: null as unknown as number,
      sample_tests: [{ ...base.sample_tests![0]!, reference_range: null }],
    } as never);

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Age not recorded/)).toBeInTheDocument();
    expect(screen.queryByText(/\b0y\b/)).not.toBeInTheDocument();
    expect(
      screen.getAllByText("No reference range configured").length,
    ).toBeGreaterThan(0);
  });

  it("submits valid results payload and triggers success callback", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.submitResults).mockResolvedValueOnce({
      sample_id: "smp-001",
      sample_status: "in_process",
      results: [
        {
          id: "res-001",
          test_id: "test-hb",
          value: "14.2",
          unit: "g/dL",
          flag: "normal",
          status: "entered",
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText("Muhammad Imran");

    // Fill in values for tests
    const inputs = screen.getAllByRole("textbox");
    for (const input of inputs) {
      await user.clear(input);
      await user.type(input, "14.2");
    }

    const saveBtn = screen.getByRole("button", { name: /Save results/i });
    await user.click(saveBtn);

    await waitFor(() => {
      expect(resultsService.submitResults).toHaveBeenCalledWith(
        "smp-001",
        expect.arrayContaining([
          expect.objectContaining({
            value: "14.2",
          }),
        ]),
      );
    });
  });

  it("hides the comment and recollect controls instead of silently dropping them (task 6)", async () => {
    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText("Muhammad Imran");

    expect(screen.queryByLabelText(/add comment/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/recollect/i)).not.toBeInTheDocument();
  });

  it("blocks submission and shows error if required values are missing", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText("Muhammad Imran");

    const saveBtn = screen.getByRole("button", { name: /Save results/i });
    await user.click(saveBtn);

    expect(
      await screen.findByText(/Please enter values for all ordered tests/i),
    ).toBeInTheDocument();
    expect(resultsService.submitResults).not.toHaveBeenCalled();
  });

  it("renders 403 Role Denied when user is Receptionist", async () => {
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: "usr-rec-01",
        email: "rec@labflow.pk",
        name: "Bilal Ahmed",
        role: "reception",
        branch_ids: ["br-01"],
      },
    });

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(/Access Denied · Role Restricted/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Only Technician, Pathologist, or Owner may enter results/i,
      ),
    ).toBeInTheDocument();
  });

  it("allows owner superrole to access result entry", async () => {
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: "usr-owner-01",
        email: "owner@labflow.pk",
        name: "Lab Owner",
        role: "owner",
        branch_ids: ["br-01"],
      },
    });

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findAllByText("Muhammad Imran")).not.toHaveLength(0);
  });

  it("groups ordered tests into category cards with counts and collection timestamp", async () => {
    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText("Muhammad Imran");

    expect(screen.getByText("Complete Blood Count")).toBeInTheDocument();
    expect(screen.getByText("3 tests")).toBeInTheDocument();
    expect(screen.getByTestId("accession-id")).toHaveTextContent(
      "CDL20261020000041",
    );
    expect(screen.getByTestId("collection-timestamp")).toHaveTextContent(
      /2026/,
    );
  });

  it("moves focus only between value inputs with Tab and Enter", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText("Muhammad Imran");

    const hbInput = screen.getByLabelText(/Hemoglobin.*value/i);
    const wbcInput = screen.getByLabelText(/^WBC value$/i);
    const pltInput = screen.getByLabelText(/^Platelets value$/i);

    hbInput.focus();
    expect(hbInput).toHaveFocus();

    await user.keyboard("{Tab}");
    expect(wbcInput).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(pltInput).toHaveFocus();
  });

  it("saves with Ctrl+S when every value is present", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.submitResults).mockResolvedValueOnce({
      sample_id: "smp-001",
      sample_status: "in_process",
      results: [],
    });

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText("Muhammad Imran");

    const inputs = screen.getAllByRole("textbox");
    for (const input of inputs) {
      await user.clear(input);
      await user.type(input, "14.2");
    }

    await user.keyboard("{Control>}s{/Control}");

    await waitFor(() => {
      expect(resultsService.submitResults).toHaveBeenCalledWith(
        "smp-001",
        expect.any(Array),
      );
    });
  });

  it("shows a Normal flag and styling for an in-range value", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText("Muhammad Imran");

    const hbInput = screen.getByLabelText(/Hemoglobin.*value/i);
    await user.type(hbInput, "14.2");

    expect(await screen.findByText(/^Normal$/i)).toBeInTheDocument();
    expect(hbInput.closest('[data-flag="normal"]')).not.toBeNull();
  });

  it("disables the value input when a test is marked unable to perform", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText("Muhammad Imran");

    const hbInput = screen.getByLabelText(/Hemoglobin.*value/i);
    const unableButton = screen.getByRole("button", {
      name: /Mark Hemoglobin \(Hb\) unable to perform/i,
    });

    await user.click(unableButton);

    expect(hbInput).toBeDisabled();
    expect(screen.getByText(/Unable to perform/i)).toBeInTheDocument();
  });

  it("requires critical-value confirmation before submitting a panic value", async () => {
    const user = userEvent.setup();

    vi.mocked(sampleService.getSample).mockResolvedValueOnce({
      id: "smp-001",
      accession_id: "CDL20261020000041",
      invoice_id: "inv-001",
      patient_id: "pat-001",
      patient_name: "Muhammad Imran",
      patient_mrn: "MRN-2026-00417",
      patient_sex: "M",
      patient_age_years: 34,
      branch_id: "br-01",
      branch_name: "Gulberg Branch",
      status: "received",
      tests: ["Hemoglobin (Hb)", "WBC", "Platelets"],
      collected_at: "2026-10-20T09:15:00Z",
      collected_by: "usr-tech-01",
      sample_tests: [
        {
          id: "st-1",
          test_id: "test-hb",
          test_name: "Hemoglobin (Hb)",
          test_code: "HB",
          invoice_item_id: "item-1",
          category: "Complete Blood Count",
          unit: "g/dL",
          reference_range: {
            low: "13.0",
            high: "17.0",
            unit: "g/dL",
            critical_low: "8.0",
            critical_high: "20.0",
          },
          panel_codes: ["CBC"],
        },
        {
          id: "st-2",
          test_id: "test-wbc",
          test_name: "WBC",
          test_code: "WBC",
          invoice_item_id: "item-1",
          category: "Complete Blood Count",
          unit: "×10⁹/L",
          reference_range: {
            low: "4.0",
            high: "11.0",
            unit: "×10⁹/L",
          },
          panel_codes: ["CBC"],
        },
        {
          id: "st-3",
          test_id: "test-plt",
          test_name: "Platelets",
          test_code: "PLT",
          invoice_item_id: "item-1",
          category: "Complete Blood Count",
          unit: "×10⁹/L",
          reference_range: {
            low: "150",
            high: "410",
            unit: "×10⁹/L",
          },
          panel_codes: ["CBC"],
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText("Muhammad Imran");

    await user.type(screen.getByLabelText(/Hemoglobin.*value/i), "22");
    await user.type(screen.getByLabelText(/^WBC value$/i), "6.0");
    await user.type(screen.getByLabelText(/^Platelets value$/i), "200");

    await user.click(screen.getByRole("button", { name: /Save results/i }));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/Critical values require verification/i),
    ).toBeInTheDocument();
    // Blind double entry: the first value is not there to be copied.
    expect(within(dialog).queryByText(/22/)).not.toBeInTheDocument();
    expect(resultsService.submitResults).not.toHaveBeenCalled();

    const confirmButton = within(dialog).getByRole("button", {
      name: /Confirm and Submit/i,
    });
    expect(confirmButton).toBeDisabled();

    const again = within(dialog).getByLabelText(/Type Hemoglobin.*again/i);
    await user.type(again, "2.2");
    await user.tab();
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      /not the value you entered first/i,
    );
    expect(confirmButton).toBeDisabled();

    await user.clear(again);
    await user.type(again, "22.0");
    expect(confirmButton).toBeEnabled();
    await user.click(confirmButton);

    await waitFor(() => {
      expect(resultsService.submitResults).toHaveBeenCalledWith(
        "smp-001",
        expect.any(Array),
      );
    });
  });

  it("toggles compact and comfortable density without losing entry state", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/results/entry/smp-001"]}>
        <Routes>
          <Route
            path="/results/entry/:sampleId"
            element={<ResultEntryScreen />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText("Muhammad Imran");

    const hbInput = screen.getByLabelText(/Hemoglobin.*value/i);
    await user.type(hbInput, "14.2");

    const compact = screen.getByRole("button", { name: /^Compact$/i });
    await user.click(compact);
    expect(compact).toHaveAttribute("aria-pressed", "true");
    expect(hbInput).toHaveValue("14.2");

    const comfortable = screen.getByRole("button", {
      name: /^Comfortable$/i,
    });
    await user.click(comfortable);
    expect(comfortable).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Screen 23: Approvals Queue (/results/approvals)", () => {
  const criticalApproval = {
    result_id: "res-001",
    sample_id: "smp-001",
    accession_id: "CDL20261020000041",
    patient_id: "pat-001",
    patient_name: "Muhammad Imran",
    patient_mrn: "MRN-2026-00417",
    test_id: "test-k",
    test_name: "Potassium (K+)",
    specimen_type: "Serum",
    value: "6.8",
    unit: "mmol/L",
    flag: "critical_high" as const,
    is_critical: true,
    entered_by_name: "Usman Tariq",
    entered_at: "2026-10-20T09:40:00Z",
    waiting_time: "3h 20m",
  };

  const standardApproval = {
    result_id: "res-002",
    sample_id: "smp-002",
    accession_id: "CDL20261020000038",
    patient_id: "pat-002",
    patient_name: "Ahmed Raza",
    patient_mrn: "MRN-2026-00419",
    test_id: "test-cbc",
    test_name: "Complete Blood Count (CBC)",
    specimen_type: "Whole Blood",
    value: "Normal",
    unit: "",
    flag: "normal" as const,
    is_critical: false,
    entered_by_name: "Usman Tariq",
    entered_at: "2026-10-20T10:30:00Z",
    waiting_time: "2h 30m",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: "usr-path-01",
        email: "ayesha@labflow.pk",
        name: "Dr. Ayesha Khan",
        role: "pathologist",
        branch_ids: ["br-01"],
      },
    });
  });

  it("renders critical banners, items pending sign-off, and quick stats", async () => {
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      {
        result_id: "res-001",
        sample_id: "smp-001",
        accession_id: "CDL20261020000041",
        patient_id: "pat-001",
        patient_name: "Muhammad Imran",
        patient_mrn: "MRN-2026-00417",
        test_id: "test-k",
        test_name: "Potassium (K+)",
        specimen_type: "Serum",
        value: "6.8",
        unit: "mmol/L",
        flag: "critical_high",
        is_critical: true,
        entered_by_name: "Usman Tariq · 09:40",
        entered_at: new Date(Date.now() - 12000000).toISOString(),
        waiting_time: "3h 20m",
      },
      {
        result_id: "res-002",
        sample_id: "smp-002",
        accession_id: "CDL20261020000038",
        patient_id: "pat-002",
        patient_name: "Ahmed Raza",
        patient_mrn: "MRN-2026-00419",
        test_id: "test-cbc",
        test_name: "Complete Blood Count (CBC)",
        specimen_type: "Whole Blood",
        value: "Normal",
        unit: "",
        flag: "normal",
        is_critical: false,
        entered_by_name: "Usman Tariq · 10:30",
        entered_at: new Date(Date.now() - 9000000).toISOString(),
        waiting_time: "2h 30m",
      },
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Approvals queue/i)).toBeInTheDocument();
    expect(
      within(screen.getByTestId("approval-row-res-001")).getByText(
        /^Critical$/i,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/6.8 mmol\/L/i)).toBeInTheDocument();
    expect(screen.getByText(/^High$/i)).toBeInTheDocument();
    expect(screen.getByText("Muhammad Imran")).toBeInTheDocument();
    expect(screen.getByText("Ahmed Raza")).toBeInTheDocument();
  });

  it("queue exposes no one-click approval and links to the range-review detail page", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      {
        result_id: "res-002",
        sample_id: "smp-002",
        accession_id: "CDL20261020000038",
        patient_id: "pat-002",
        patient_name: "Ahmed Raza",
        patient_mrn: "MRN-2026-00419",
        test_id: "test-cbc",
        test_name: "Complete Blood Count (CBC)",
        specimen_type: "Whole Blood",
        value: "Normal",
        unit: "",
        flag: "normal",
        is_critical: false,
        entered_by_name: "Usman Tariq · 10:30",
        entered_at: new Date().toISOString(),
        waiting_time: "1h 15m",
      },
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
          <Route
            path="/results/:id"
            element={<div>Result detail with reference range</div>}
          />
        </Routes>
      </MemoryRouter>,
    );

    const patientCell = await screen.findByText("Ahmed Raza");
    const row = patientCell.closest("tr");
    expect(row).not.toBeNull();

    // The row exposes only the Reject action; approval is a navigation step.
    expect(within(row as HTMLElement).getAllByRole("button")).toHaveLength(1);
    expect(
      within(row as HTMLElement).getByRole("button", { name: /Reject/i }),
    ).toBeInTheDocument();
    expect(resultsService.approveResult).not.toHaveBeenCalled();

    const reviewLink = within(row as HTMLElement).getByRole("link", {
      name: /Review and approve/i,
    });
    expect(reviewLink).toHaveAttribute("href", "/results/res-002");
    await user.click(reviewLink);

    expect(
      await screen.findByText("Result detail with reference range"),
    ).toBeInTheDocument();
  });

  it("enforces mandatory note when rejecting a result", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      {
        result_id: "res-002",
        sample_id: "smp-002",
        accession_id: "CDL20261020000038",
        patient_id: "pat-002",
        patient_name: "Ahmed Raza",
        patient_mrn: "MRN-2026-00419",
        test_id: "test-cbc",
        test_name: "Complete Blood Count (CBC)",
        specimen_type: "Whole Blood",
        value: "Unparseable",
        unit: "",
        flag: "abnormal",
        is_critical: false,
        entered_by_name: "Usman Tariq",
        entered_at: new Date().toISOString(),
        waiting_time: "45m",
      },
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Ahmed Raza");
    const rejectBtn = screen.getByRole("button", { name: /Reject/i });
    await user.click(rejectBtn);

    // Modal or note prompt appears
    expect(
      await screen.findByText(/Rejection Note Required/i),
    ).toBeInTheDocument();

    const confirmReject = screen.getByRole("button", {
      name: /Confirm Rejection/i,
    });
    await user.click(confirmReject);

    // Should not call service without note
    expect(resultsService.approveResult).not.toHaveBeenCalled();

    // Type note
    const noteInput = screen.getByPlaceholderText(
      /Enter clinical reason for rejection/i,
    );
    await user.type(noteInput, "Specimen clotted. Recollect required.");

    vi.mocked(resultsService.approveResult).mockResolvedValueOnce({
      id: "res-002",
      status: "rejected",
      decision: "rejected",
      note: "Specimen clotted. Recollect required.",
      range_override: false,
      approved_by: "usr-path-01",
    });

    await user.click(confirmReject);

    await waitFor(() => {
      expect(resultsService.approveResult).toHaveBeenCalledWith("res-002", {
        decision: "rejected",
        note: "Specimen clotted. Recollect required.",
      });
    });
  });

  it("allows owner superrole to access approvals queue", async () => {
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: "usr-owner-01",
        email: "owner@labflow.pk",
        name: "Lab Owner",
        role: "owner",
        branch_ids: ["br-01"],
      },
    });

    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Approvals queue/i)).toBeInTheDocument();
    expect(screen.queryByText(/Access Denied/i)).not.toBeInTheDocument();
  });

  it("renders KPI counts, queue tabs, and approval rows", async () => {
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      criticalApproval,
      standardApproval,
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Muhammad Imran");

    const triage = (id: string): HTMLElement => screen.getByTestId(id);
    expect(within(triage("risk-all")).getByText("2")).toBeInTheDocument();
    expect(within(triage("risk-critical")).getByText("1")).toBeInTheDocument();
    expect(within(triage("risk-standard")).getByText("1")).toBeInTheDocument();
    expect(within(triage("risk-tat")).getByText("2")).toBeInTheDocument();
    expect(triage("risk-all")).toHaveAttribute("aria-pressed", "true");
    expect(triage("risk-critical")).toHaveAttribute("aria-pressed", "false");

    expect(screen.getByText("Potassium (K+)")).toBeInTheDocument();
    expect(screen.getByText("Complete Blood Count (CBC)")).toBeInTheDocument();
  });

  it("filters the queue by triage, specimen, and search", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      criticalApproval,
      standardApproval,
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Muhammad Imran");

    await user.click(screen.getByTestId("risk-critical"));
    expect(screen.getByText("Muhammad Imran")).toBeInTheDocument();
    expect(screen.queryByText("Ahmed Raza")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("risk-all"));
    expect(screen.getByText("Ahmed Raza")).toBeInTheDocument();

    const search = screen.getByRole("searchbox", {
      name: /Search patient, MRN, test, or accession/i,
    });
    await user.type(search, "MRN-2026-00419");
    expect(screen.getByText("Ahmed Raza")).toBeInTheDocument();
    expect(screen.queryByText("Muhammad Imran")).not.toBeInTheDocument();

    await user.clear(search);
    expect(screen.getByText("Muhammad Imran")).toBeInTheDocument();

    await user.click(screen.getByTestId("risk-standard"));
    expect(screen.getByText("Ahmed Raza")).toBeInTheDocument();
    expect(screen.queryByText("Muhammad Imran")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("risk-all"));
    const specimen = screen.getByLabelText(/Specimen type filter/i);
    await user.selectOptions(specimen, "Serum");
    expect(screen.getByText("Muhammad Imran")).toBeInTheDocument();
    expect(screen.queryByText("Ahmed Raza")).not.toBeInTheDocument();
  });

  it("shows the search-empty card when filters match nothing", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      criticalApproval,
      standardApproval,
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Muhammad Imran");

    const search = screen.getByRole("searchbox", {
      name: /Search patient, MRN, test, or accession/i,
    });
    await user.type(search, "zzzz");

    expect(
      screen.getByText("No approvals match your filters"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Try clearing the search or changing the priority filter/i,
      ),
    ).toBeInTheDocument();
  });

  it("shows the critical banner only when critical items exist", async () => {
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      criticalApproval,
      standardApproval,
    ]);

    const { unmount } = render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Muhammad Imran");
    const banner = screen.getByTestId("critical-banner");
    expect(banner).toHaveTextContent("1");
    expect(banner).toHaveTextContent(
      /1 critical result needs immediate clinical sign-off/i,
    );

    unmount();

    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      standardApproval,
    ]);
    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Ahmed Raza");
    expect(screen.queryByTestId("critical-banner")).not.toBeInTheDocument();
  });

  it("links the rejection error to the note field", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      standardApproval,
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Ahmed Raza");
    await user.click(screen.getByRole("button", { name: /Reject/i }));

    const note = screen.getByPlaceholderText(
      /Enter clinical reason for rejection/i,
    );
    await user.click(
      screen.getByRole("button", { name: /Confirm Rejection/i }),
    );

    expect(
      screen.getByText(/A clinical reason note is strictly required/i),
    ).toBeInTheDocument();
    expect(note).toHaveAttribute("aria-invalid", "true");
    const describedBy = note.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy as string)).toHaveTextContent(
      /strictly required/i,
    );
  });

  it("removes a rejected result and shows the success banner", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      standardApproval,
    ]);
    vi.mocked(resultsService.approveResult).mockResolvedValueOnce({
      id: "res-002",
      status: "rejected",
      decision: "rejected",
      note: "Specimen clotted.",
      range_override: false,
      approved_by: "usr-path-01",
    });

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Ahmed Raza");
    await user.click(screen.getByRole("button", { name: /Reject/i }));
    await user.type(
      screen.getByPlaceholderText(/Enter clinical reason for rejection/i),
      "Specimen clotted.",
    );
    await user.click(
      screen.getByRole("button", { name: /Confirm Rejection/i }),
    );

    await waitFor(() => {
      expect(resultsService.approveResult).toHaveBeenCalledWith("res-002", {
        decision: "rejected",
        note: "Specimen clotted.",
      });
    });

    expect(
      await screen.findByText("Approvals queue is clear!"),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/rejected/i);
  });

  it("blocks technicians with the restyled access-denied card", async () => {
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: "usr-tech-01",
        email: "tech@labflow.pk",
        name: "Usman Tariq",
        role: "technician",
        branch_ids: ["br-01"],
      },
    });

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(/Access Denied · Role Restricted/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Go to Worklist/i }),
    ).toHaveAttribute("href", "/worklist");
  });
  it("resets the specimen constraint when the triage choice changes", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      criticalApproval,
      standardApproval,
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Muhammad Imran");

    const specimen = screen.getByLabelText(/Specimen type filter/i);
    await user.selectOptions(specimen, "Whole Blood");
    expect(screen.getByText("Ahmed Raza")).toBeInTheDocument();
    expect(screen.queryByText("Muhammad Imran")).not.toBeInTheDocument();

    // Critical + a stale "Whole Blood" constraint would yield zero rows.
    await user.click(screen.getByTestId("risk-critical"));

    expect(screen.getByLabelText(/Specimen type filter/i)).toHaveValue("all");
    expect(screen.getByText("Muhammad Imran")).toBeInTheDocument();
    expect(screen.queryByText("Ahmed Raza")).not.toBeInTheDocument();
  });

  it("keeps the reject dialog open when the backdrop is clicked", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      standardApproval,
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Ahmed Raza");
    await user.click(screen.getByRole("button", { name: /Reject/i }));

    const dialog = await screen.findByRole("dialog");
    const backdrop = dialog.parentElement as HTMLElement;
    expect(backdrop.className).toContain("modalBackdrop");

    // A stray click outside the panel must not discard the draft note.
    await user.type(
      within(dialog).getByPlaceholderText(/Enter clinical reason/i),
      "Half-written note",
    );
    await user.click(backdrop);

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      within(screen.getByRole("dialog")).getByPlaceholderText(
        /Enter clinical reason/i,
      ),
    ).toHaveValue("Half-written note");
    expect(resultsService.approveResult).not.toHaveBeenCalled();
  });
  it("pops the critical alert only when a new critical enters the queue", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      standardApproval,
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    // Criticals already waiting on arrival are seeded, not shouted about.
    await screen.findByText("Ahmed Raza");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    // A critical that enters on the next refresh raises the blocking pop-up.
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      criticalApproval,
      standardApproval,
    ]);
    await user.click(screen.getByRole("button", { name: /Refresh/i }));

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(/6\.8/);
    expect(dialog).toHaveTextContent(/Muhammad Imran/);
    expect(dialog).toHaveTextContent(/High/);

    // Backdrop click must not hide an unacknowledged clinical alert.
    await user.click(dialog.parentElement as HTMLElement);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    // The single action opens the verdict page for that result.
    await user.click(
      within(dialog).getByRole("button", { name: /Review result/i }),
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(resultsService.approveResult).not.toHaveBeenCalled();
  });

  it("lists the loaded queue in the header bell", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      criticalApproval,
      standardApproval,
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <ResultsNotificationBell />
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
          <Route path="/results/:id" element={<div>verdict page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Muhammad Imran");

    // Both queue members are published: critical + a >2h turnaround breach.
    const items = peekNotifications();
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items.some((item) => item.kind === "critical")).toBe(true);
    expect(items.some((item) => item.kind === "tat_breach")).toBe(true);

    await user.click(
      screen.getByRole("button", { name: /Open notifications/i }),
    );
    const panel = await screen.findByRole("dialog", {
      name: "Notifications",
    });
    // One link per desk alert.
    const desk = within(panel).getByRole("region", {
      name: "New on this desk",
    });
    expect(within(desk).getAllByRole("link")).toHaveLength(items.length);

    // Clicking an item navigates to that result.
    await user.click(
      within(panel).getByRole("link", { name: /Critical result/i }),
    );
    expect(await screen.findByText("verdict page")).toBeInTheDocument();
  });

  it("surfaces a load failure as a toast instead of an inline banner", async () => {
    vi.mocked(resultsService.getApprovalsQueue).mockRejectedValueOnce(
      new Error("queue unavailable"),
    );

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    // Non-ApiError falls back to the screen text, same message as before.
    const toast = await screen.findByRole("alert");
    expect(toast).toHaveTextContent(/Failed to load approvals queue/i);
    expect(toast.className).toContain("toast");
    // No inline banner survives alongside the toast.
    expect(approvalsSource).not.toMatch(/styles\.errorBanner/);
  });

  it("orders the triage strip all, critical, standard, then turnaround breach", async () => {
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      criticalApproval,
      standardApproval,
    ]);

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Muhammad Imran");
    const strip = screen.getByRole("group", { name: /Triage risk order/i });
    const order = within(strip)
      .getAllByRole("button")
      .map((button) => button.dataset.testid);
    expect(order).toEqual([
      "risk-all",
      "risk-critical",
      "risk-standard",
      "risk-tat",
    ]);
  });

  it("renders the queue in Urdu and keeps dark mode token-clean", async () => {
    vi.mocked(resultsService.getApprovalsQueue).mockResolvedValueOnce([
      standardApproval,
    ]);
    document.documentElement.setAttribute("data-theme", "dark");
    await i18n.changeLanguage("ur");

    render(
      <MemoryRouter initialEntries={["/results/approvals"]}>
        <Routes>
          <Route path="/results/approvals" element={<ApprovalsQueueScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/منظوریوں کی قطار/i);
    expect(
      screen.getByRole("group", { name: /ترجیحی درجہ بندی/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Specimens for Sign-off/i),
    ).not.toBeInTheDocument();

    expect(approvalsCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(approvalsSource).not.toMatch(RAW_COLOUR);
  });
});

describe("Screen 24: Result Detail (/results/:id)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: "usr-path-01",
        email: "ayesha@labflow.pk",
        name: "Dr. Ayesha Khan",
        role: "pathologist",
        branch_ids: ["br-01"],
      },
    });
  });

  it("renders quantitative metrics, visual gauge, telemetry, and critical notification card", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      id: "res-001",
      sample_id: "smp-001",
      accession_id: "CDL20261020000041",
      patient_id: "pat-001",
      patient_name: "Muhammad Imran",
      patient_mrn: "MRN-2026-00417",
      patient_sex: "M",
      patient_age_years: 34,
      test_id: "test-k",
      test_name: "Potassium (K+)",
      method: "Ion-Selective Electrode (ISE)",
      specimen_type: "Serum (Gold top)",
      analyzer: "Roche Cobas c501",
      value: "6.8",
      unit: "mmol/L",
      flag: "critical_high",
      is_critical: true,
      status: "entered",
      matched_range: "3.5 – 5.1 mmol/L",
      critical_threshold: "> 6.2 mmol/L",
      entered_by_name: "Usman Tariq",
      entered_at: "2026-10-20T09:38:00Z",
      previous_result: {
        result_id: "res-000",
        test_id: "test-k",
        value: "4.2",
        unit: "mmol/L",
        flag: "normal",
        collected_at: "2026-09-14T09:00:00Z",
        delta_absolute: "2.6",
        delta_percent: "61.9",
      },
      critical_notification: {
        notified_name: "Dr. Tariq Niazi",
        notified_at: "2026-10-20T10:15:00Z",
        read_back: true,
        recipient_role: "Ward Medical Officer",
      },
    });

    render(
      <MemoryRouter initialEntries={["/results/res-001"]}>
        <Routes>
          <Route path="/results/:id" element={<ResultDetailScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    // A critical result raises the blocking alert first; acknowledge it.
    const alert = await screen.findByRole("alertdialog");
    await userEvent.click(
      within(alert).getByRole("button", { name: /Dismiss/i }),
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    expect(
      await screen.findByRole("heading", { name: /Potassium \(K\+\)/i }),
    ).toBeInTheDocument();
    const history = within(screen.getByTestId("previous-result"));
    expect(history.getByText(/4\.2 mmol\/L/)).toBeInTheDocument();
    expect(history.getByText("+2.6 (+61.9%)")).toBeInTheDocument();
    expect(history.getByRole("link")).toHaveAttribute(
      "href",
      "/results/res-000",
    );
    expect(screen.getByText("6.8")).toBeInTheDocument();
    expect(screen.getByText("mmol/L")).toBeInTheDocument();
    expect(screen.getByText(/3.5 – 5.1 mmol\/L/i)).toBeInTheDocument();
    expect(screen.getByText(/Dr. Tariq Niazi/i)).toBeInTheDocument();
    expect(screen.getByText(/Read-back: Yes/i)).toBeInTheDocument();
  });

  it("allows pathologist to approve result with clinical justification note", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      id: "res-001",
      sample_id: "smp-001",
      accession_id: "CDL20261020000041",
      patient_id: "pat-001",
      patient_name: "Muhammad Imran",
      patient_mrn: "MRN-2026-00417",
      test_id: "test-k",
      test_name: "Potassium (K+)",
      value: "6.8",
      unit: "mmol/L",
      flag: "critical_high",
      is_critical: true,
      status: "entered",
      matched_range: "3.5 – 5.1 mmol/L",
      entered_by_name: "Usman Tariq",
      entered_at: "2026-10-20T09:38:00Z",
    });

    vi.mocked(resultsService.approveResult).mockResolvedValueOnce({
      id: "res-001",
      status: "approved",
      decision: "approved",
      note: "Panic value verified with ward on-duty consultant.",
      range_override: false,
      approved_by: "usr-path-01",
    });

    render(
      <MemoryRouter initialEntries={["/results/res-001"]}>
        <Routes>
          <Route path="/results/:id" element={<ResultDetailScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    const alert = await screen.findByRole("alertdialog");
    await user.click(within(alert).getByRole("button", { name: /Dismiss/i }));
    await screen.findByText("6.8");
    const noteArea = screen.getByPlaceholderText(
      /Document clinical review rationale/i,
    );
    await user.type(
      noteArea,
      "Panic value verified with ward on-duty consultant.",
    );

    const submitBtn = screen.getByRole("button", { name: /Submit decision/i });
    expect(submitBtn).toBeDisabled();
    expect(resultsService.approveResult).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("checkbox", {
        name: /I reviewed the reference range and critical thresholds/i,
      }),
    );
    expect(submitBtn).toBeEnabled();
    await user.click(submitBtn);

    await waitFor(() => {
      expect(resultsService.approveResult).toHaveBeenCalledWith("res-001", {
        decision: "approved",
        note: "Panic value verified with ward on-duty consultant.",
        range_override: false,
        attestation: true,
      });
    });
  });

  const detailFixture = {
    id: "res-001",
    sample_id: "smp-001",
    accession_id: "CDL20261020000041",
    patient_id: "pat-001",
    patient_name: "Muhammad Imran",
    patient_mrn: "MRN-2026-00417",
    test_id: "test-acth",
    test_name: "ACTH",
    value: "5",
    unit: "pg/mL",
    flag: null as null,
    is_critical: false,
    status: "entered" as const,
    matched_range: "7.2 – 63.3 pg/mL",
    entered_by_name: "Usman Tariq",
    entered_at: "2026-10-20T09:38:00Z",
  };

  function renderDetail(): void {
    render(
      <MemoryRouter initialEntries={["/results/res-001"]}>
        <Routes>
          <Route path="/results/:id" element={<ResultDetailScreen />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it("colours the verdict value by the flag, never red by default", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      detailFixture,
    );

    renderDetail();
    await screen.findByTestId("verdict-value");

    // No flag: the big number sits in default ink.
    const value = screen.getByTestId("verdict-value");
    expect(value.className).toContain("heroValue");
    expect(value.className).toContain("heroValueNormal");
    expect(value.className).not.toContain("heroValueCritical");
    expect(value.className).not.toContain("heroValueHigh");
    expect(within(value).getByText("5")).toBeInTheDocument();
    expect(screen.getByText(/no flag/i)).toBeInTheDocument();

    // The default-ink rule is real, not just a class name.
    const block = cssBlock(detailCss, ".heroValue {");
    expect(block).toContain("color: var(--color-text)");
    expect(block).not.toContain("danger");
    expect(cssBlock(detailCss, ".heroValueNormal {")).toContain(
      "color: var(--color-text)",
    );
    expect(cssBlock(detailCss, ".heroValueCritical {")).toContain(
      "var(--color-danger",
    );
  });

  it("paints a critical verdict in the danger tone", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      ...detailFixture,
      test_name: "Potassium (K+)",
      value: "6.8",
      unit: "mmol/L",
      flag: "critical_high",
      is_critical: true,
    });

    renderDetail();
    await screen.findByRole("alertdialog");

    const value = screen.getByTestId("verdict-value");
    expect(value.className).toContain("heroValueCritical");
  });

  it("renders a missing range and panic threshold in the warning tone", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      ...detailFixture,
      matched_range: "",
      critical_threshold: undefined,
    });

    renderDetail();
    await screen.findByTestId("verdict-value");

    const missing = screen.getByTestId("range-missing");
    expect(missing.className).toContain("refMissing");
    expect(
      screen.getByText(/No reference range configured/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/cannot be judged against an interval/i),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("range-bar")).not.toBeInTheDocument();

    const block = cssBlock(detailCss, ".refMissing {");
    expect(block).toContain("var(--color-warning-tint)");
    expect(block).toContain("var(--color-warning-border)");
    expect(block).toContain("color: var(--color-warning)");
    expect(block).not.toContain("danger");

    // A missing panic threshold is the same amber, not red.
    expect(
      screen.getByText(/No panic threshold configured/i),
    ).toBeInTheDocument();
  });

  it("draws a range bar only when the interval can be parsed", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      detailFixture,
    );

    renderDetail();
    await screen.findByTestId("verdict-value");

    const bar = screen.getByTestId("range-bar");
    expect(bar).toHaveAccessibleName(/Value 5 against the reference interval/i);
    const marker = bar.querySelector('[class*="rangeMarker"]') as HTMLElement;
    const band = bar.querySelector('[class*="rangeBand"]') as HTMLElement;
    expect(marker).toBeTruthy();
    expect(band).toBeTruthy();
    // Positioning is inline and logical (RTL-safe), never a physical left/right.
    for (const css of [detailCss, gaugeCss]) {
      expect(css).not.toMatch(/[^-]\bleft:\s/);
      expect(css).not.toMatch(/[^-]\bright:\s/);
    }
    // A configured interval stays default ink and mono.
    expect(screen.getByText(/7\.2 – 63\.3 pg\/mL/).tagName).toBe("BDI");
    expect(cssBlock(detailCss, ".refValue {")).toContain(
      "color: var(--color-text)",
    );
  });

  it("shows no blocking alert for a non-critical result", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      detailFixture,
    );

    renderDetail();
    await screen.findByTestId("verdict-value");

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("shows no decision form once a result has been decided", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      ...detailFixture,
      status: "approved",
    });

    renderDetail();
    await screen.findByTestId("verdict-value");

    expect(
      screen.queryByRole("button", { name: /Submit decision/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/already has a decision/i)).toBeInTheDocument();
  });

  it("keeps the decision rules: attestation gates approve, note gates reject", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      detailFixture,
    );

    renderDetail();
    await screen.findByTestId("verdict-value");

    const submitBtn = screen.getByRole("button", { name: /Submit decision/i });
    // Approve is selected and attestation starts unchecked.
    expect(submitBtn).toBeDisabled();
    await user.click(submitBtn);
    expect(resultsService.approveResult).not.toHaveBeenCalled();

    // Switch to reject: the note becomes the requirement.
    await user.click(screen.getByRole("radio", { name: /Reject/i }));
    expect(submitBtn).toBeEnabled();
    await user.click(submitBtn);
    expect(resultsService.approveResult).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /rejection note is mandatory/i,
    );

    // With a note the decision submits with the unchanged payload.
    vi.mocked(resultsService.approveResult).mockResolvedValueOnce({
      id: "res-001",
      status: "rejected",
      decision: "rejected",
      note: "Recollect: haemolysed specimen.",
      range_override: false,
      approved_by: "usr-path-01",
    });
    await user.type(
      screen.getByLabelText(/Decision note/i),
      "Recollect: haemolysed specimen.",
    );
    await user.click(submitBtn);
    await waitFor(() =>
      expect(resultsService.approveResult).toHaveBeenCalledWith("res-001", {
        decision: "rejected",
        note: "Recollect: haemolysed specimen.",
        range_override: false,
        attestation: false,
      }),
    );
  });

  describe("record critical notification (Doc 03 §8.5)", () => {
    const criticalFixture = {
      ...detailFixture,
      is_critical: true,
      flag: "critical" as const,
      status: "approved" as const,
      approved_at: new Date(Date.now() - 72 * 60_000).toISOString(),
    };
    const signInAs = (role: string) =>
      useAuthStore.setState({
        user: { id: "u-1", email: "u@lab.test", name: "U", role },
      } as never);
    const open = async (detail: object = criticalFixture) => {
      vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
        detail as never,
      );
      renderDetail();
      await screen.findByTestId("verdict-value");
      const alert = screen.queryByRole("alertdialog");
      if (alert) {
        await userEvent.click(
          within(alert).getByRole("button", { name: /Dismiss/i }),
        );
      }
    };
    const form = () =>
      screen.queryByRole("form", { name: "Record critical notification" });

    it.each([
      ["manager", true],
      ["pathologist", true],
      ["reception", false],
      ["technician", false],
      ["owner", false],
    ])("form for %s: %s", async (role, shown) => {
      signInAs(role);
      await open();
      expect(Boolean(form())).toBe(shown);
      expect(screen.getByText(/No critical notification/i)).toBeInTheDocument();
    });

    it("shows no panel on a result that is not critical", async () => {
      signInAs("manager");
      await open(detailFixture);
      expect(form()).toBeNull();
      expect(screen.queryByText("Critical Notification")).toBeNull();
    });

    it("validates, sends Pakistan time once, then shows the read-only record", async () => {
      const user = userEvent.setup();
      signInAs("manager");
      await open();
      expect(screen.getByText(/Approved 1 h 12 min ago/)).toBeInTheDocument();
      const save = screen.getByRole("button", { name: "Record notification" });
      const name = screen.getByLabelText(/Who was notified/);
      const when = screen.getByLabelText(/When \(Pakistan time\)/);

      await user.type(name, "Tariq");
      await user.click(save);
      expect(screen.getByText(/first name alone/)).toBeInTheDocument();
      expect(name).toHaveAttribute("aria-invalid", "true");

      await user.type(name, " Niazi");
      fireEvent.change(when, { target: { value: "2999-01-01T10:00" } });
      await user.click(save);
      expect(screen.getByText(/cannot be in the future/)).toBeInTheDocument();

      fireEvent.change(when, { target: { value: "2026-10-20T15:15" } });
      await user.click(save);
      expect(screen.getByText(/Choose whether/)).toBeInTheDocument();
      expect(resultsService.recordCriticalNotification).not.toHaveBeenCalled();

      vi.mocked(
        resultsService.recordCriticalNotification,
      ).mockResolvedValueOnce({
        id: "n-1",
        result_id: criticalFixture.id,
        notified_name: "Tariq Niazi",
        notified_at: "2026-10-20T10:15:00+00:00",
        read_back: true,
        recorded_by: "u-1",
      });
      await user.click(screen.getByRole("radio", { name: "Yes" }));
      await user.click(save);

      expect(await screen.findByText(/Tariq Niazi/)).toBeInTheDocument();
      expect(screen.getByText(/Notified at .*2026.*15:15/)).toBeInTheDocument();
      expect(screen.getByText(/Read-back: Yes/)).toBeInTheDocument();
      expect(form()).toBeNull();
      expect(
        resultsService.recordCriticalNotification,
      ).toHaveBeenCalledExactlyOnceWith(criticalFixture.id, {
        notified_name: "Tariq Niazi",
        notified_at: "2026-10-20T15:15:00+05:00",
        read_back: true,
      });
    });

    it("keeps the typed form when the API refuses", async () => {
      const user = userEvent.setup();
      signInAs("pathologist");
      await open();
      vi.mocked(
        resultsService.recordCriticalNotification,
      ).mockRejectedValueOnce(new Error("network"));
      await user.type(screen.getByLabelText(/Who was notified/), "Tariq Niazi");
      await user.click(screen.getByRole("radio", { name: "No" }));
      await user.click(
        screen.getByRole("button", { name: "Record notification" }),
      );
      expect(await screen.findByText(/could not be saved/)).toBeInTheDocument();
      expect(screen.getByLabelText(/Who was notified/)).toHaveValue(
        "Tariq Niazi",
      );
    });
  });

  it("renders the desk in Urdu with no English-only string", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      ...detailFixture,
      matched_range: "",
      critical_threshold: undefined,
    });
    await i18n.changeLanguage("ur");
    document.documentElement.setAttribute("dir", "rtl");

    renderDetail();
    await screen.findByTestId("verdict-value");

    // New strings from this redesign resolve in UR, not to their EN text.
    expect(screen.getByText(/درج کردہ قدر/i)).toBeInTheDocument();
    expect(screen.getByText(/کوئی حوالہ رینج مقرر نہیں/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /فیصلہ جمع کریں/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Reported value/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/No reference range configured/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Submit decision/i)).not.toBeInTheDocument();
  });

  it("ships dark mode with no light-only colour in the stylesheet", async () => {
    document.documentElement.setAttribute("data-theme", "dark");
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      detailFixture,
    );

    renderDetail();
    await screen.findByTestId("verdict-value");

    expect(screen.getByTestId("verdict-value")).toBeInTheDocument();
    expect(detailCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(detailCss).not.toMatch(/\bhsla?\(/);
    expect(detailSource).not.toMatch(RAW_COLOUR);
    // Dark mode keeps its semantic flips, and the decline zone uses the
    // worst-state token rather than an inverted surface.
    expect(detailCss).toContain("--color-veyla-worst-bg");
    expect(detailCss).toContain("prefers-reduced-motion");
  });

  it("stays open after approving a critical result nobody was told about", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      ...detailFixture,
      flag: "critical_high",
      is_critical: true,
    });
    vi.mocked(resultsService.approveResult).mockResolvedValueOnce({} as never);
    renderDetail();
    await user.click(await screen.findByRole("button", { name: /Dismiss/i }));

    // A half-typed notification must survive the approval.
    const name = screen.getByLabelText(/Who was notified/i);
    await user.type(name, "Dr. Sara");
    await user.click(screen.getByRole("checkbox", { name: /I reviewed/i }));
    await user.click(screen.getByRole("button", { name: /Submit decision/i }));

    expect(await screen.findByText("Approved")).toBeInTheDocument();
    expect(name).toBeInTheDocument();
    expect(name).toHaveValue("Dr. Sara");
    expect(
      screen.queryByRole("button", { name: /Submit decision/i }),
    ).not.toBeInTheDocument();
  });

  it("shows a technician why a result was rejected", async () => {
    const me = useAuthStore.getState().user!;
    useAuthStore.setState({ user: { ...me, role: "technician" } });
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      ...detailFixture,
      status: "rejected",
      audit_history: [
        {
          version: "v1",
          value: "5",
          status: "rejected",
          timestamp: "2026-10-20T10:12:00Z",
          actor_name: "path@demo.pk",
          note: "Specimen haemolysed",
        },
      ],
    });
    renderDetail();
    const record = within(await screen.findByTestId("decision-record"));
    expect(record.getByText("Rejected")).toBeInTheDocument();
    expect(record.getByText("Specimen haemolysed")).toBeInTheDocument();
  });

  it("says when a result is an amendment, and why", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      ...detailFixture,
      supersedes: "res-000",
      amend_reason: "Repeat run after recalibration",
    });
    renderDetail();
    await screen.findByTestId("verdict-value");
    expect(screen.getByText("Amendment")).toBeInTheDocument();
    expect(
      screen.getByText("Repeat run after recalibration"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Open original/i }),
    ).toHaveAttribute("href", "/results/res-000");
  });

  it("asks before withdrawing and sends the technician back to the worklist", async () => {
    const user = userEvent.setup();
    const me = useAuthStore.getState().user!;
    useAuthStore.setState({ user: { ...me, role: "technician" } });
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      ...detailFixture,
      entered_by_name: me.email ?? "",
    });
    vi.mocked(resultsService.withdrawResult).mockResolvedValueOnce(
      undefined as never,
    );
    render(
      <MemoryRouter initialEntries={["/results/res-001"]}>
        <Routes>
          <Route path="/results/:id" element={<ResultDetailScreen />} />
          <Route path="/worklist" element={<p>worklist page</p>} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByTestId("verdict-value");

    await user.click(screen.getByRole("button", { name: /^Withdraw/i }));
    expect(resultsService.withdrawResult).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: /^Withdraw/i }),
    );
    expect(resultsService.withdrawResult).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText("worklist page", {}, { timeout: 4000 }),
    ).toBeInTheDocument();
  });

  it.each([
    ["approved", 1],
    ["entered", 0],
    ["rejected", 0],
  ] as const)(
    "offers Amend on a result that is %s: %i link",
    async (status, links) => {
      vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
        ...detailFixture,
        status,
      });
      renderDetail();
      await screen.findByTestId("verdict-value");
      expect(screen.queryAllByRole("link", { name: /Amend/i })).toHaveLength(
        links,
      );
    },
  );
});

describe("Screen 25: Amend Result (/results/:id/amend)", () => {
  const approvedBaseline = {
    id: "res-001",
    sample_id: "smp-001",
    accession_id: "CDL20261020000041",
    patient_id: "pat-001",
    patient_name: "Muhammad Imran",
    patient_mrn: "MRN-2026-00417",
    test_id: "test-k",
    test_name: "Potassium (K+)",
    value: "6.8",
    unit: "mmol/L",
    flag: "critical_high" as const,
    is_critical: true,
    status: "approved" as const,
    matched_range: "3.5 – 5.1 mmol/L",
    entered_by_name: "Usman Tariq",
    entered_at: "2026-10-20T09:38:00Z",
    approved_by_name: "Dr. Ayesha Khan",
    approved_at: "2026-10-20T10:12:00Z",
    audit_history: [
      {
        version: "v1.0",
        value: "6.8",
        unit: "mmol/L",
        status: "approved",
        timestamp: "2026-10-20T10:12:00Z",
        actor_name: "Dr. Ayesha Khan",
        note: "Initial assay flagged for high potassium.",
      },
    ],
  };

  function renderAmend(): void {
    render(
      <MemoryRouter initialEntries={["/results/res-001/amend"]}>
        <Routes>
          <Route path="/results/:id/amend" element={<AmendResultScreen />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        id: "usr-path-01",
        email: "ayesha@labflow.pk",
        name: "Dr. Ayesha Khan",
        role: "pathologist",
        branch_ids: ["br-01"],
      },
    });
  });

  it("displays immutable baseline, correction form, and audit chain", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      id: "res-001",
      sample_id: "smp-001",
      accession_id: "CDL20261020000041",
      patient_id: "pat-001",
      patient_name: "Muhammad Imran",
      patient_mrn: "MRN-2026-00417",
      test_id: "test-k",
      test_name: "Potassium (K+)",
      value: "6.8",
      unit: "mmol/L",
      flag: "critical_high",
      is_critical: true,
      status: "approved",
      matched_range: "3.5 – 5.1 mmol/L",
      entered_by_name: "Usman Tariq",
      entered_at: "2026-10-20T09:38:00Z",
      audit_history: [
        {
          version: "v1.0",
          value: "6.8",
          unit: "mmol/L",
          status: "approved",
          timestamp: "2026-10-20T10:12:00Z",
          actor_name: "Dr. Ayesha Khan",
          note: "Initial assay flagged for high potassium.",
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={["/results/res-001/amend"]}>
        <Routes>
          <Route path="/results/:id/amend" element={<AmendResultScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Amend result/i)).toBeInTheDocument();
    expect(screen.getByText(/Approved value — read-only/i)).toBeInTheDocument();
    expect(
      screen.getByText(/The original is never edited/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Amendment chain")).toBeInTheDocument();
    expect(screen.getByText("v1.0")).toBeInTheDocument();
  });

  it("submits amendment with mandatory reason and certification", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      id: "res-001",
      sample_id: "smp-001",
      accession_id: "CDL20261020000041",
      patient_id: "pat-001",
      patient_name: "Muhammad Imran",
      patient_mrn: "MRN-2026-00417",
      test_id: "test-k",
      test_name: "Potassium (K+)",
      value: "6.8",
      unit: "mmol/L",
      flag: "critical_high",
      is_critical: true,
      status: "approved",
      matched_range: "3.5 – 5.1 mmol/L",
      entered_by_name: "Usman Tariq",
      entered_at: "2026-10-20T09:38:00Z",
    });

    vi.mocked(resultsService.amendResult).mockResolvedValueOnce({
      id: "res-new-002",
      test_id: "test-k",
      value: "5.9",
      unit: "mmol/L",
      flag: "high",
      status: "entered",
      entered_by: "usr-path-01",
      supersedes: "res-001",
      amend_reason:
        "Sample rerun confirmed analyzer drift on electrode cell 3B.",
    });

    render(
      <MemoryRouter initialEntries={["/results/res-001/amend"]}>
        <Routes>
          <Route path="/results/:id/amend" element={<AmendResultScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Approved value — read-only/i);

    const valueInput = screen.getByLabelText(/Corrected value/i);
    await user.clear(valueInput);
    await user.type(valueInput, "5.9");

    const reasonInput = screen.getByLabelText(/Reason for amendment/i);
    await user.type(
      reasonInput,
      "Sample rerun confirmed analyzer drift on electrode cell 3B.",
    );

    const submitBtn = screen.getByRole("button", {
      name: /Submit amendment/i,
    });
    await user.click(submitBtn);

    await waitFor(() => {
      expect(resultsService.amendResult).toHaveBeenCalledWith("res-001", {
        value: "5.9",
        unit: "mmol/L",
        reason: "Sample rerun confirmed analyzer drift on electrode cell 3B.",
      });
    });
  });

  it("keeps the approved baseline read-only and in default ink", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      approvedBaseline,
    );

    renderAmend();
    await screen.findByText(/Approved value — read-only/i);

    const baseline = screen.getByTestId("baseline-card");

    // Read-only by construction: the card holds no form control at all.
    expect(baseline.querySelectorAll("input, textarea, select")).toHaveLength(
      0,
    );
    expect(within(baseline).queryAllByRole("textbox")).toHaveLength(0);
    expect(
      within(baseline).getByText(/The original is never edited/i),
    ).toBeInTheDocument();
    expect(within(baseline).getByText("6.8")).toBeInTheDocument();
    expect(within(baseline).queryByText("mmol/L")).toBeInTheDocument();

    // The value sits in the baselineValue element, which is default ink.
    const valueBlock = within(baseline)
      .getByText("6.8")
      .closest('[class*="baselineValue"]');
    expect(valueBlock).not.toBeNull();
    const block = cssBlock(amendCss, ".baselineValue {");
    expect(block).toContain("color: var(--color-text)");
    expect(block).not.toContain("danger");
  });

  it("shows a missing reference range in the warning tone, not danger", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      ...approvedBaseline,
      matched_range: "",
      specimen_type: undefined,
      approved_at: undefined,
    });

    renderAmend();
    await screen.findByText(/Approved value — read-only/i);

    const title = screen.getByText(/No reference range configured/i);
    const note = title.closest('[class*="rangeMissing"]');
    expect(note).not.toBeNull();
    expect(note!.className).toContain("rangeMissing");
    expect(note!.className).not.toContain("errorBanner");
    expect(
      screen.getByText(/cannot be flagged as high or low/i),
    ).toBeInTheDocument();

    // A configuration gap is amber: warning tokens, never danger tokens.
    const block = cssBlock(amendCss, ".rangeMissing {");
    expect(block).toContain("var(--color-warning-tint)");
    expect(block).toContain("var(--color-warning-border)");
    expect(block).toContain("color: var(--color-warning)");
    expect(block).not.toContain("danger");

    // Bare dashes are gone: missing metadata reads "Not recorded".
    expect(
      within(screen.getByTestId("baseline-card")).getAllByText("Not recorded"),
    ).toHaveLength(3);
  });

  it("renders a configured reference range in mono default ink", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      approvedBaseline,
    );

    renderAmend();
    await screen.findByText(/Biological reference range/i);

    const range = screen.getByText(/3\.5 – 5\.1 mmol\/L/);
    expect(range.className).toContain("rangeMono");
    expect(range.getAttribute("dir")).toBe("ltr");
    expect(
      screen.queryByText(/No reference range configured/i),
    ).not.toBeInTheDocument();
  });

  it("flags a critical correction as critical and never prints raw codes", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce({
      ...approvedBaseline,
      critical_threshold: "< 2.5 mmol/L / > 6 mmol/L",
      audit_history: [
        "result.entered",
        "approved",
        "result.amendment_created",
      ].map((status, index) => ({
        version: `v${index + 1}`,
        value: "",
        status,
        timestamp: "2026-10-20T10:12:00Z",
        actor_name: "x",
      })),
    });
    renderAmend();
    const form = within(await screen.findByTestId("correction-card"));
    expect(form.getByText("Critical")).toBeInTheDocument();
    await user.clear(form.getByLabelText(/Corrected value/i));
    await user.type(form.getByLabelText(/Corrected value/i), "5.9");
    expect(form.getByText("High")).toBeInTheDocument();

    for (const label of ["Entered", "Approved", "Amendment created"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.queryByText(/status[ .]result/i)).not.toBeInTheDocument();
  });

  it("keeps the amendment validation rules unchanged", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      approvedBaseline,
    );
    vi.mocked(resultsService.amendResult).mockResolvedValue({
      id: "res-new-002",
      test_id: "test-k",
      value: "5.9",
      unit: "mmol/L",
      flag: "high",
      status: "entered",
      entered_by: "usr-path-01",
      supersedes: "res-001",
      amend_reason: "Rerun confirmed analyzer drift.",
    });

    renderAmend();
    await screen.findByText(/Approved value — read-only/i);

    const valueInput = screen.getByLabelText(/Corrected value/i);
    const reasonInput = screen.getByLabelText(/Reason for amendment/i);
    const submitBtn = screen.getByRole("button", { name: /Submit amendment/i });

    // Rules unchanged: both fields required, certification checked by default.
    expect(valueInput).toBeRequired();
    expect(reasonInput).toBeRequired();
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(screen.getByRole("checkbox")).toBeRequired();

    // Value present, reason empty -> blocked, no request.
    await user.clear(valueInput);
    await user.type(valueInput, "5.9");
    await user.click(submitBtn);
    expect(resultsService.amendResult).not.toHaveBeenCalled();

    // Reason present, value empty -> also blocked.
    await user.type(reasonInput, "Rerun confirmed analyzer drift.");
    await user.clear(valueInput);
    await user.click(submitBtn);
    expect(resultsService.amendResult).not.toHaveBeenCalled();

    // Both present -> submits with the existing payload shape.
    await user.type(valueInput, "5.9");
    await user.click(submitBtn);
    await waitFor(() =>
      expect(resultsService.amendResult).toHaveBeenCalledWith("res-001", {
        value: "5.9",
        unit: "mmol/L",
        reason: "Rerun confirmed analyzer drift.",
      }),
    );
    expect(await screen.findByText(/Amendment submitted/i)).toBeInTheDocument();
  });

  it("shows the old value, the new value and the change", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      approvedBaseline,
    );

    renderAmend();
    await screen.findByTestId("amend-diff");

    // Prefilled from the baseline: nothing has changed yet.
    const strip = screen.getByTestId("amend-diff");
    expect(within(strip).getByText("Approved baseline")).toBeInTheDocument();
    expect(within(strip).getByText("Corrected value")).toBeInTheDocument();
    expect(within(strip).getByText(/No change yet/i)).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/Corrected value/i));
    await user.type(screen.getByLabelText(/Corrected value/i), "5.9");

    expect(within(strip).getByText("5.9")).toBeInTheDocument();
    expect(within(strip).getByText("-0.9")).toBeInTheDocument();
    expect(within(strip).queryByText(/No change yet/i)).not.toBeInTheDocument();
  });

  it("raises a toast when the amendment fails and keeps the typed note", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      approvedBaseline,
    );
    vi.mocked(resultsService.amendResult).mockRejectedValueOnce(
      new Error("amend rejected by server"),
    );

    renderAmend();
    await screen.findByText(/Approved value — read-only/i);

    await user.type(
      screen.getByLabelText(/Reason for amendment/i),
      "Rerun confirmed analyzer drift.",
    );
    await user.click(screen.getByRole("button", { name: /Submit amendment/i }));

    const toast = await screen.findByRole("alert");
    expect(toast).toHaveTextContent(/Failed to submit amendment/i);
    expect(toast.className).toContain("toast");
    // The operator does not lose their work.
    expect(screen.getByLabelText(/Reason for amendment/i)).toHaveValue(
      "Rerun confirmed analyzer drift.",
    );
  });

  it("records the amendment in the bell after a successful submit", async () => {
    const user = userEvent.setup();
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      approvedBaseline,
    );
    vi.mocked(resultsService.amendResult).mockResolvedValueOnce({
      id: "res-new-002",
      test_id: "test-k",
      value: "5.9",
      unit: "mmol/L",
      flag: "high",
      status: "entered",
      entered_by: "usr-path-01",
      supersedes: "res-001",
      amend_reason: "Rerun confirmed analyzer drift.",
    });

    renderAmend();
    await screen.findByText(/Approved value — read-only/i);

    await user.type(
      screen.getByLabelText(/Reason for amendment/i),
      "Rerun confirmed analyzer drift.",
    );
    await user.click(screen.getByRole("button", { name: /Submit amendment/i }));

    await waitFor(() => expect(resultsService.amendResult).toHaveBeenCalled());
    const items = peekNotifications();
    expect(items.some((item) => item.kind === "amendment")).toBe(true);
  });

  it("renders the amendment desk in Urdu without English-only strings", async () => {
    vi.mocked(resultsService.getResultDetail).mockResolvedValueOnce(
      approvedBaseline,
    );
    await i18n.changeLanguage("ur");
    document.documentElement.setAttribute("dir", "rtl");

    renderAmend();
    await screen.findByTestId("amend-diff");

    expect(screen.getByText(/منظور شدہ بنیادی قدر/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /ترمیم جمع کریں/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Approved value — read-only/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/^Corrected value$/i)).not.toBeInTheDocument();
  });

  it("routes the whole screen through tokens with no raw colour classes", () => {
    expect(amendSource).not.toMatch(
      /\b(?:bg|text|border|ring|from|to|accent)-(?:slate|teal|red|emerald|green|amber|sky|gray|zinc)-\d{2,4}\b/,
    );
    expect(amendCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(amendCss).not.toMatch(/\brgba?\(|\bhsla?\(/);
    expect(deskCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(deskCss).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
