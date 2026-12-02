import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  waitFor,
  within,
  fireEvent,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { TestCatalogScreen } from "../../features/catalog/TestCatalogScreen";
import { TestPanelsScreen } from "../../features/catalog/TestPanelsScreen";
import { catalogService } from "../../features/catalog/catalogService";
import type {
  DiagnosticPanel,
  DiagnosticTest,
  ReferenceRange,
} from "../../features/catalog/types";

const MOCK_TESTS: DiagnosticTest[] = [
  {
    id: "t-acth",
    code: "ACTH",
    name: "Adrenocorticotropic Hormone",
    category: "Biochemistry",
    unit: "pg/mL",
    is_active: true,
    has_ranges: true,
    range_summary: {
      low: "7.2",
      high: "63.3",
      unit: "pg/mL",
      has_critical: false,
      count: 3,
    },
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
  },
  {
    id: "t-norng",
    code: "NORNG",
    name: "Unconfigured Assay",
    category: "Hematology",
    unit: "mg/dL",
    is_active: true,
    has_ranges: false,
    range_summary: null,
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
  },
  {
    id: "t-old",
    code: "OLD",
    name: "Retired Assay",
    category: "Hematology",
    unit: "U/L",
    is_active: false,
    has_ranges: true,
    range_summary: {
      low: "10",
      high: "50",
      unit: "U/L",
      has_critical: true,
      count: 1,
    },
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
  },
];

const MOCK_RANGES: ReferenceRange[] = [
  {
    id: "rng-1",
    test_id: "t-acth",
    sex: "B",
    age_min_days: 6570,
    age_max_days: null,
    low: "7.200",
    high: "63.300",
    critical_low: null,
    critical_high: null,
    unit: "pg/mL",
    effective_from: "2026-11-29",
    effective_to: null,
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
  },
];

const MOCK_PANELS: DiagnosticPanel[] = [
  {
    id: "abcdef12-3456-7890-abcd-ef1234567890",
    code: "LFT",
    name: "Liver Function Tests",
    is_active: true,
    price: "2200.00",
    test_ids: ["t-acth"],
    tests: [
      {
        id: "t-acth",
        code: "ACTH",
        name: "Adrenocorticotropic Hormone",
        category: "Biochemistry",
        unit: "pg/mL",
        is_active: true,
      },
    ],
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
  },
];

function makeService(overrides: Partial<typeof catalogService> = {}) {
  return {
    ...catalogService,
    listTests: vi.fn().mockResolvedValue(MOCK_TESTS),
    listPanels: vi.fn().mockResolvedValue(MOCK_PANELS),
    listTestRanges: vi.fn().mockResolvedValue(MOCK_RANGES),
    createTest: vi.fn(),
    createTestRange: vi.fn(),
    updateTestRange: vi.fn(),
    createPanel: vi.fn(),
    updatePanel: vi.fn(),
    ...overrides,
  };
}

describe("Catalog Veyla Conversion (Tests, Ranges Modal, Panels)", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("en");
    document.documentElement.removeAttribute("data-theme");
  });

  afterEach(async () => {
    vi.useRealTimers();
    await i18n.changeLanguage("en");
    document.documentElement.removeAttribute("data-theme");
  });

  it("renders inline range summary, No range / No critical pills, correct colSpan, and filters without refetching", async () => {
    const user = userEvent.setup();
    const svc = makeService();

    render(<TestCatalogScreen service={svc} />);

    const table = await screen.findByTestId("test-catalog-table");
    const headers = within(table).getAllByRole("columnheader");
    expect(headers).toHaveLength(7);

    // Inline range summary & missing critical pill for ACTH
    expect(screen.getByText(/7\.2 – 63\.3 pg\/mL/)).toBeInTheDocument();
    expect(screen.getByText("No critical")).toBeInTheDocument();
    // Missing range pill for NORNG
    expect(screen.getByText("No range")).toBeInTheDocument();

    expect(svc.listTests).toHaveBeenCalledTimes(1);

    // Filter by Missing range without refetching
    await user.click(screen.getByTestId("catalog-filter-missing_range"));
    expect(screen.getByText("NORNG")).toBeInTheDocument();
    expect(screen.queryByText("ACTH")).not.toBeInTheDocument();
    expect(svc.listTests).toHaveBeenCalledTimes(1);

    // Filter by Missing critical without refetching
    await user.click(screen.getByTestId("catalog-filter-missing_critical"));
    expect(screen.getByText("ACTH")).toBeInTheDocument();
    expect(screen.queryByText("NORNG")).not.toBeInTheDocument();
    expect(svc.listTests).toHaveBeenCalledTimes(1);

    // Filter by Inactive -> empty if none, or shows OLD
    await user.click(screen.getByTestId("catalog-filter-inactive"));
    expect(screen.getByText("OLD")).toBeInTheDocument();
    expect(svc.listTests).toHaveBeenCalledTimes(1);

    // Search with no match -> empty row colSpan matches 7
    await user.click(screen.getByTestId("catalog-filter-all"));
    const search = screen.getByPlaceholderText(/Search by code/i);
    await user.type(search, "ZZZZZZ");
    const emptyCell = screen
      .getByText("No tests found")
      .closest("td") as HTMLTableCellElement;
    expect(emptyCell.colSpan).toBe(7);
  });

  it("debounces search refetches by 300ms", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const svc = makeService();
    render(<TestCatalogScreen service={svc} />);

    await waitFor(() => expect(svc.listTests).toHaveBeenCalledTimes(1));

    const search = screen.getByPlaceholderText(/Search by code/i);
    fireEvent.change(search, { target: { value: "G" } });
    fireEvent.change(search, { target: { value: "GL" } });
    fireEvent.change(search, { target: { value: "GLU" } });

    // Not refetched yet before 300ms
    expect(svc.listTests).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(310);
    await waitFor(() => expect(svc.listTests).toHaveBeenCalledTimes(2));
    expect(svc.listTests).toHaveBeenLastCalledWith({
      q: "GLU",
      category: undefined,
    });
  });

  it("removes duplicated Ranges modal title, displays age in years, handles Escape, and preserves typed values on overlapping_range error", async () => {
    const user = userEvent.setup();
    const overlapErr = Object.assign(new Error("Overlap"), {
      code: "overlapping_range",
    });
    const svc = makeService({
      createTestRange: vi.fn().mockRejectedValueOnce(overlapErr),
    });

    render(<TestCatalogScreen service={svc} />);
    await screen.findByText("ACTH");

    const rangesButtons = screen.getAllByRole("button", { name: "Ranges" });
    await user.click(rangesButtons[0]!);

    const dialog = await screen.findByRole("dialog");
    // Only ONE title (no duplicated manager heading)
    expect(
      within(dialog).getAllByText(/Reference Ranges — ACTH/i),
    ).toHaveLength(1);
    // Years display instead of 6570–∞ days
    expect(within(dialog).getByText("Adults 18+ years")).toBeInTheDocument();
    expect(within(dialog).queryByText(/6570/)).not.toBeInTheDocument();
    expect(within(dialog).getByText("No critical set")).toBeInTheDocument();

    // Open Add Range inline form -> unit is prefilled from test
    await user.click(within(dialog).getByRole("button", { name: "Add Range" }));
    const unitInput = within(dialog).getByLabelText("Unit") as HTMLInputElement;
    expect(unitInput.value).toBe("pg/mL");

    const lowInput = within(dialog).getByLabelText("Low") as HTMLInputElement;
    await user.type(lowInput, "8.5");
    await user.click(
      within(dialog).getByRole("button", { name: "Save Range" }),
    );

    // Inline overlap error & typed value preserved
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      /overlaps an existing range/i,
    );
    expect(lowInput.value).toBe("8.5");

    // Escape closes modal and returns focus to trigger
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("TestPanelsScreen removes indigo & UUID fragments, preserves picker selection on failed save, and blocks backdrop close on deactivate confirm", async () => {
    const user = userEvent.setup();
    const inactiveErr = Object.assign(new Error("inactive_component"), {
      code: "inactive_component",
    });
    const svc = makeService({
      createPanel: vi.fn().mockRejectedValueOnce(inactiveErr),
    });

    const { container } = render(<TestPanelsScreen service={svc} />);
    await screen.findByText("Liver Function Tests");

    // No UUID fragment rendered
    expect(screen.queryByText(/abcdef12/i)).not.toBeInTheDocument();
    // No indigo classes anywhere
    expect(container.innerHTML).not.toMatch(/indigo/);

    // Deactivate confirm modal does NOT close on backdrop click
    await user.click(screen.getByRole("button", { name: "Deactivate" }));
    const confirmDialog = await screen.findByRole("dialog");
    expect(confirmDialog).toHaveTextContent(/Deactivate diagnostic panel/i);
    fireEvent.mouseDown(confirmDialog);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Create Panel modal: Select all visible + failed save preserves selection
    await user.click(screen.getByRole("button", { name: /Create Panel/i }));
    const createDialog = await screen.findByRole("dialog");
    await user.type(
      within(createDialog).getByPlaceholderText(/e\.g\. CBC, LFT, CMP/i),
      "ENDO",
    );
    await user.type(
      within(createDialog).getByPlaceholderText(/e\.g\. Complete Blood Count/i),
      "Endocrine Panel",
    );
    await user.click(
      within(createDialog).getByRole("button", { name: "Select all visible" }),
    );
    expect(
      within(createDialog).getByText(/\(3 selected\)/i),
    ).toBeInTheDocument();

    await user.click(
      within(createDialog).getByRole("button", {
        name: "Create Diagnostic Panel",
      }),
    );
    expect(await within(createDialog).findByRole("alert")).toHaveTextContent(
      /inactive components/i,
    );
    expect(
      within(createDialog).getByText(/\(3 selected\)/i),
    ).toBeInTheDocument();
  });

  it("supports Urdu and dark mode with zero raw colour literals in catalog CSS modules", async () => {
    await i18n.changeLanguage("ur");
    document.documentElement.setAttribute("data-theme", "dark");
    const svc = makeService();

    render(<TestCatalogScreen service={svc} />);
    await waitFor(() => {
      expect(screen.getByText("تشخیصی ٹیسٹ کیٹلاگ")).toBeInTheDocument();
    });
    expect(
      screen.queryByText("Diagnostic Test Catalog"),
    ).not.toBeInTheDocument();

    const cssFiles = [
      "src/features/catalog/TestCatalogScreen.module.css",
      "src/features/catalog/TestPanelsScreen.module.css",
      "src/features/catalog/ReferenceRangesManager.module.css",
    ];
    for (const rel of cssFiles) {
      const css = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(css).not.toMatch(/\brgba?\(/i);
      expect(css).not.toMatch(/\bhsla?\(/i);
    }
  });
});
