import { vi } from "vitest";
import { businessTodayIso } from "../../features/billing/dayCloseDefaults";
import { catalogService } from "../../features/catalog/catalogService";
import { addDays } from "../../features/catalog/ui/rangeModel";
import type {
  DiagnosticPanel,
  DiagnosticTest,
  ReferenceRange,
} from "../../features/catalog/types";

/** The lab's own "today", moved by some days. */
export const day = (offset = 0): string => addDays(businessTodayIso(), offset);

export function makeTest(
  overrides: Partial<DiagnosticTest> = {},
): DiagnosticTest {
  return {
    id: "t-acth",
    code: "ACTH",
    name: "Adrenocorticotropic Hormone",
    category: "Biochemistry",
    unit: "pg/mL",
    is_active: true,
    price: "1200.00",
    has_ranges: true,
    range_summary: {
      low: "7.200",
      high: "63.300",
      unit: "pg/mL",
      has_critical: false,
      count: 3,
    },
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
    ...overrides,
  };
}

/** One of each kind: no critical limits, no range at all, and inactive. */
export const TESTS: DiagnosticTest[] = [
  makeTest(),
  makeTest({
    id: "t-norng",
    code: "NORNG",
    name: "Unconfigured Assay",
    category: "Haematology",
    unit: "mg/dL",
    price: null,
    has_ranges: false,
    range_summary: null,
  }),
  makeTest({
    id: "t-old",
    code: "OLD",
    name: "Retired Assay",
    category: "Haematology",
    unit: "U/L",
    is_active: false,
    range_summary: {
      low: "10",
      high: "50",
      unit: "U/L",
      has_critical: true,
      count: 1,
    },
  }),
];

export function makeRange(
  overrides: Partial<ReferenceRange> = {},
): ReferenceRange {
  return {
    id: "range-001",
    test_id: "t-acth",
    sex: "B",
    age_min_days: 6570,
    age_max_days: null,
    low: "7.200",
    high: "63.300",
    critical_low: null,
    critical_high: null,
    unit: "pg/mL",
    effective_from: day(-30),
    effective_to: null,
    created_at: `${day(-30)}T00:00:00Z`,
    updated_at: `${day(-30)}T00:00:00Z`,
    ...overrides,
  };
}

export function makePanel(
  overrides: Partial<DiagnosticPanel> = {},
): DiagnosticPanel {
  const tests = [
    ["t-1", "ALT", "Alanine Transaminase"],
    ["t-2", "AST", "Aspartate Aminotransferase"],
    ["t-3", "ALP", "Alkaline Phosphatase"],
    ["t-4", "BIL-T", "Bilirubin Total"],
  ].map(([id, code, name]) => ({
    id: id as string,
    code: code as string,
    name: name as string,
    category: "Biochemistry",
    unit: "U/L",
    is_active: true,
  }));
  return {
    id: "abcdef12-3456-7890-abcd-ef1234567890",
    code: "LFT",
    name: "Liver Function Tests",
    is_active: true,
    price: "2200.00",
    test_ids: tests.map((test) => test.id),
    tests,
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
    ...overrides,
  };
}

export const codedError = (code: string, message = code): Error =>
  Object.assign(new Error(message), { code });

/** Every call is a mock, so nothing in a test can reach the network. */
export function makeService(
  overrides: Partial<typeof catalogService> = {},
): typeof catalogService {
  const mocked = Object.fromEntries(
    Object.keys(catalogService).map((name) => [name, vi.fn()]),
  ) as unknown as typeof catalogService;
  return {
    ...mocked,
    listTests: vi.fn().mockResolvedValue(TESTS),
    listPanels: vi.fn().mockResolvedValue([makePanel()]),
    listTestRanges: vi.fn().mockResolvedValue([makeRange()]),
    ...overrides,
  };
}
