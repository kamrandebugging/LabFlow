/** Pure rules behind Result Entry, kept out of the components. */

import type { SampleTestItem } from "../../samples/types";
import type {
  PreviousResult,
  ResultDetailRecord,
  ResultRowInput,
} from "../types";
import { flagTone, type FlagTone } from "../ui/flags";
import { parseNumber } from "../ui/gauge";

export interface SavedResult {
  id: string;
  value: string;
  unit: string;
  tone: FlagTone | null;
  approved: boolean;
}

export interface TestParamEntry {
  id: string;
  name: string;
  category: string;
  unit: string;
  refLow: number | null;
  refHigh: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  rangeDisplay: string;
  value: string;
  unableToPerform: boolean;
  /** Set when the server already holds a live result for this test. */
  saved: SavedResult | null;
  /** Id of the rejected result this test must be repeated for, if any. */
  rejectedId?: string | null;
  /** Last approved value from an earlier sample of the same patient. */
  previous: PreviousResult | null;
}

export type EntryFlag = "low" | "high" | "normal" | null;

function parseBound(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

/**
 * The numeric part of the range is clinical data and never changes. An empty
 * string means "no range configured"; the screen supplies the translated text.
 */
function formatRange(
  low: number | null,
  high: number | null,
  unit: string,
): string {
  if (low !== null && high !== null) return `${low} – ${high} ${unit}`.trim();
  if (low !== null) return `>= ${low} ${unit}`.trim();
  if (high !== null) return `<= ${high} ${unit}`.trim();
  return "";
}

function lastRejection(
  recorded: ResultDetailRecord[],
  testId: string,
): string | null {
  const last = recorded.filter((row) => row.test_id === testId).at(-1);
  return last?.status === "rejected" ? last.id : null;
}

/** One row per ordered test; tests with a live result arrive locked. */
export function toEntries(
  tests: SampleTestItem[],
  recorded: ResultDetailRecord[],
  previous: PreviousResult[] = [],
): TestParamEntry[] {
  return tests.map((st) => {
    const unit = st.unit ?? st.reference_range?.unit ?? "";
    const refLow = parseBound(st.reference_range?.low);
    const refHigh = parseBound(st.reference_range?.high);
    // Rejected, withdrawn and superseded rows leave the test open again.
    const live = recorded.find(
      (row) =>
        row.test_id === st.test_id &&
        (row.status === "entered" || row.status === "approved"),
    );
    return {
      id: st.test_id,
      name: st.test_name || st.test_code,
      category: st.category || "",
      unit,
      refLow,
      refHigh,
      criticalLow: parseBound(st.reference_range?.critical_low),
      criticalHigh: parseBound(st.reference_range?.critical_high),
      rangeDisplay:
        !unit && refLow === 0 && refHigh === 0
          ? ""
          : formatRange(refLow, refHigh, unit),
      value: "",
      unableToPerform: false,
      saved: live
        ? {
            id: live.id,
            value: live.value,
            unit: live.unit,
            tone: flagTone(live.flag, live.is_critical),
            approved: live.status === "approved",
          }
        : null,
      // The list is oldest first; only the latest attempt matters.
      rejectedId: live ? null : lastRejection(recorded, st.test_id),
      previous: previous.find((row) => row.test_id === st.test_id) ?? null,
    };
  });
}

/** A row this save will send: typed, not marked unable, not already saved. */
export const isEntered = (p: TestParamEntry): boolean =>
  !p.saved && !p.unableToPerform && p.value.trim() !== "";

/** A row that still blocks saving. */
export const isMissing = (p: TestParamEntry): boolean =>
  !p.saved && !p.unableToPerform && p.value.trim() === "";

function numericValue(p: TestParamEntry): number | null {
  return isEntered(p) ? parseNumber(p.value) : null;
}

/**
 * The answer is words, such as "Negative". The catalogue marks these tests
 * with no unit and either no range at all or the placeholder "0 – 0".
 */
export const isQualitative = (p: TestParamEntry): boolean =>
  !p.unit &&
  p.criticalLow === null &&
  p.criticalHigh === null &&
  !p.refLow &&
  !p.refHigh;

export type EntryWarning = "comma" | "not_number" | "decimal" | null;

/**
 * Typing slips worth a second look. None of them blocks saving: an odd value
 * can be true, and only the person at the bench knows.
 */
export function entryWarning(p: TestParamEntry): EntryWarning {
  if (!isEntered(p) || isQualitative(p)) return null;
  const raw = p.value.trim();
  const num = parseNumber(raw);
  if (num === null) return "not_number";
  // "1,200" is fine; "5,1" would be stored as text and read as fifty-one.
  if (raw.includes(",") && !/^\D*\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(raw)) {
    return "comma";
  }
  // Only for ranges with a real lower limit. Where zero is normal, as for a
  // viral load, a huge value is a finding and not a slip.
  if (!p.refLow || p.refLow < 0) return null;
  const tooHigh = p.refHigh !== null && num >= p.refHigh * 10;
  return tooHigh || num <= p.refLow / 10 ? "decimal" : null;
}

/**
 * Change since the last approved value, e.g. "+25%". Shown as a fact, with no
 * verdict: delta limits differ per test and LabFlow has none configured.
 */
export function changeSince(p: TestParamEntry): string | null {
  if (!p.previous || !isEntered(p)) return null;
  if ((p.previous.unit ?? "") !== p.unit) return null;
  if (/^\s*[<>≤≥]/.test(p.value) || /^\s*[<>≤≥]/.test(p.previous.value)) {
    return null;
  }
  const now = parseNumber(p.value);
  const before = parseNumber(p.previous.value);
  if (now === null || before === null || before === 0) return null;
  const percent = Math.round(((now - before) / Math.abs(before)) * 100);
  return `${percent > 0 ? "+" : ""}${percent}%`;
}

/** True when a retyped value is the same number, or the same words. */
export function sameValue(first: string, second: string): boolean {
  const clean = (raw: string): string =>
    raw.trim().replace(/\s+/g, " ").toLowerCase();
  const qualifier = (raw: string): string =>
    /^(?:<=|>=|[≤≥<>])/.exec(raw.trim())?.[0] ?? "";
  const a = parseNumber(first);
  const b = parseNumber(second);
  if (a === null || b === null) return clean(first) === clean(second);
  return a === b && qualifier(first) === qualifier(second);
}

export function entryFlag(p: TestParamEntry): EntryFlag {
  const num = numericValue(p);
  if (num === null) return null;
  if (isQualitative(p)) return null;
  if (p.refLow !== null && num < p.refLow) return "low";
  if (p.refHigh !== null && num > p.refHigh) return "high";
  if (p.refLow === null && p.refHigh === null) return null;
  return "normal";
}

/** Critical means strictly beyond the threshold, as the server flags it (Doc 03 §8.3). */
export function isCritical(p: TestParamEntry): boolean {
  const num = numericValue(p);
  if (num === null) return false;
  return (
    (p.criticalLow !== null && num < p.criticalLow) ||
    (p.criticalHigh !== null && num > p.criticalHigh)
  );
}

/** RS-2: values go to the server exactly as typed, apart from outer spaces. */
export function toRows(params: TestParamEntry[]): ResultRowInput[] {
  return params.filter(isEntered).map((p) => ({
    test_id: p.id,
    value: p.value.trim(),
    unit: p.unit,
  }));
}

/** Translation key and values for a test's critical limits, if it has any. */
export function criticalLimit(
  p: TestParamEntry,
): { key: string; values: Record<string, string> } | null {
  const unit = p.unit ? ` ${p.unit}` : "";
  if (p.criticalLow !== null && p.criticalHigh !== null) {
    return {
      key: "results:entry.critical_threshold_both",
      values: {
        low: `${p.criticalLow}${unit}`,
        high: `${p.criticalHigh}${unit}`,
      },
    };
  }
  if (p.criticalLow !== null) {
    return {
      key: "results:entry.critical_threshold_low",
      values: { low: `${p.criticalLow}${unit}` },
    };
  }
  if (p.criticalHigh !== null) {
    return {
      key: "results:entry.critical_threshold_high",
      values: { high: `${p.criticalHigh}${unit}` },
    };
  }
  return null;
}

/** Id of the shared suggestion list for worded results. */
export const QUALITATIVE_LIST = "qualitative-results";

/** Suggestions only; stored in English, as printed on the report. */
export const QUALITATIVE_VALUES = [
  "Negative",
  "Positive",
  "Not detected",
  "Detected",
  "Non-reactive",
  "Reactive",
  "Trace",
];
