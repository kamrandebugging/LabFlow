/**
 * Reference range rules the catalog screens share: how a range is named, when
 * it counts as past, and which ranges the server will refuse to keep together.
 * No React here, so every rule can be tested on its own.
 */
import type { RangeSex, ReferenceRange } from "../types";

/** One year is counted as 365 days, as it is on save. */
export const DAYS_PER_YEAR = 365;

export type AgeUnit = "years" | "days";

export type Translate = (
  key: string,
  options?: Record<string, unknown>,
) => string;

export const SEX_KEY: Record<RangeSex, string> = {
  F: "settings:ranges.sex_female",
  M: "settings:ranges.sex_male",
  B: "settings:ranges.sex_both",
};

const SEX_ORDER: Record<RangeSex, number> = { F: 0, M: 1, B: 2 };

/** "13.500" -> "13.5", "200.000" -> "200". Text only, so it never rounds. */
export function trimNumber(value: string | null): string | null {
  if (value === null || !value.includes(".")) return value;
  return value.replace(/0+$/, "").replace(/\.$/, "");
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function toDays(value: string, unit: AgeUnit): number {
  const factor = unit === "years" ? DAYS_PER_YEAR : 1;
  return Math.max(0, Math.round(Number(value || "0") * factor));
}

export function fromDays(days: number): { value: string; unit: AgeUnit } {
  return days % DAYS_PER_YEAR === 0
    ? { value: String(days / DAYS_PER_YEAR), unit: "years" }
    : { value: String(days), unit: "days" };
}

function ageText(days: number, t: Translate): string {
  const { value, unit } = fromDays(days);
  return t(`settings:ranges.age_${unit}`, { count: Number(value) });
}

/**
 * Says exactly which ages a range covers. The last day is included, so a band
 * ending the day before a birthday reads "under 18 years", not "17 years".
 */
export function ageLabel(
  minDays: number,
  maxDays: number | null,
  t: Translate,
): string {
  if (maxDays === null) {
    return minDays === 0
      ? t("settings:ranges.age_all")
      : t("settings:ranges.age_and_over", { from: ageText(minDays, t) });
  }
  const endsBeforeBirthday = maxDays > 0 && (maxDays + 1) % DAYS_PER_YEAR === 0;
  const to = ageText(endsBeforeBirthday ? maxDays + 1 : maxDays, t);
  if (minDays === 0) {
    return endsBeforeBirthday
      ? t("settings:ranges.age_under", { to })
      : t("settings:ranges.age_up_to", { to });
  }
  const from = ageText(minDays, t);
  return endsBeforeBirthday
    ? t("settings:ranges.age_between_under", { from, to })
    : t("settings:ranges.age_between", { from, to });
}

/** "Female, 18 years and over" */
export function whoLabel(
  range: Pick<ReferenceRange, "sex" | "age_min_days" | "age_max_days">,
  t: Translate,
): string {
  return t("settings:ranges.who", {
    sex: t(SEX_KEY[range.sex]),
    age: ageLabel(range.age_min_days, range.age_max_days, t),
  });
}

type Group = Pick<ReferenceRange, "sex" | "age_min_days" | "age_max_days">;

export function isSameGroup(a: Group, b: Group): boolean {
  return (
    a.sex === b.sex &&
    a.age_min_days === b.age_min_days &&
    a.age_max_days === b.age_max_days
  );
}

/**
 * An edit closes the old row and opens a new one. When both happen on one day
 * the old row still ends "today", so its dates alone would show it as in use.
 */
function isReplaced(range: ReferenceRange, all: ReferenceRange[]): boolean {
  const end = range.effective_to;
  if (end === null) return false;
  return all.some(
    (other) =>
      other.id !== range.id &&
      isSameGroup(other, range) &&
      other.effective_from >= range.effective_from &&
      other.effective_from <= end &&
      other.created_at > range.created_at,
  );
}

/** Ranges in use (or starting later) and the read-only past ones. */
export function splitRanges(
  ranges: ReferenceRange[],
  today: string,
): { current: ReferenceRange[]; past: ReferenceRange[] } {
  const current: ReferenceRange[] = [];
  const past: ReferenceRange[] = [];
  for (const range of ranges) {
    const ended = range.effective_to !== null && range.effective_to < today;
    (ended || isReplaced(range, ranges) ? past : current).push(range);
  }
  current.sort(
    (a, b) =>
      a.age_min_days - b.age_min_days ||
      SEX_ORDER[a.sex] - SEX_ORDER[b.sex] ||
      a.effective_from.localeCompare(b.effective_from),
  );
  past.sort(
    (a, b) =>
      (b.effective_to ?? "").localeCompare(a.effective_to ?? "") ||
      b.effective_from.localeCompare(a.effective_from) ||
      b.created_at.localeCompare(a.created_at),
  );
  return { current, past };
}

/**
 * True when a female and a male range both cover everyone this "everyone"
 * range covers. The engine prefers the sex-specific row, so this one is only
 * reached when the patient's sex is not on file.
 */
export function isFallbackOnly(
  range: ReferenceRange,
  current: ReferenceRange[],
  today: string,
): boolean {
  if (range.sex !== "B" || range.effective_from > today) return false;
  const covers = (sex: RangeSex): boolean =>
    current.some(
      (other) =>
        other.sex === sex &&
        other.age_min_days <= range.age_min_days &&
        (other.age_max_days === null ||
          (range.age_max_days !== null &&
            other.age_max_days >= range.age_max_days)) &&
        other.effective_from <= today,
    );
  return covers("F") && covers("M");
}

export interface RangeWindow {
  sex: RangeSex;
  age_min_days: number;
  age_max_days: number | null;
  effective_from: string;
  effective_to: string | null;
}

function spansOverlap<T extends number | string>(
  aStart: T,
  aEnd: T | null,
  bStart: T,
  bEnd: T | null,
): boolean {
  return (bEnd === null || aStart <= bEnd) && (aEnd === null || bStart <= aEnd);
}

/**
 * The ranges the server will refuse this one for (CT-4: one range per group of
 * patients at a time, "everyone" counts as both sexes). The server stays the
 * judge; this only lets the form say so before the work is typed.
 */
export function findConflicts(
  candidate: RangeWindow,
  ranges: ReferenceRange[],
  editingId?: string,
): ReferenceRange[] {
  return ranges.filter(
    (other) =>
      other.id !== editingId &&
      (candidate.sex === "B" ||
        other.sex === "B" ||
        candidate.sex === other.sex) &&
      spansOverlap(
        candidate.age_min_days,
        candidate.age_max_days,
        other.age_min_days,
        other.age_max_days,
      ) &&
      spansOverlap(
        candidate.effective_from,
        candidate.effective_to,
        other.effective_from,
        other.effective_to,
      ),
  );
}

export type WayForward =
  | { kind: "end_earlier"; days: number }
  | { kind: "start_later"; date: string }
  | { kind: "stop_first" };

/**
 * The smallest change that would let the server accept it: one shared
 * birthday, a range that already ended today, or a range still in use.
 */
export function wayForward(
  candidate: RangeWindow,
  conflicts: ReferenceRange[],
  today: string,
): WayForward {
  const nextBand = conflicts.every(
    (other) =>
      other.age_min_days === candidate.age_max_days &&
      other.age_min_days > candidate.age_min_days,
  );
  if (nextBand && candidate.age_max_days !== null) {
    return { kind: "end_earlier", days: candidate.age_max_days - 1 };
  }
  const lastEnd = conflicts.reduce<string | null>(
    (latest, other) =>
      latest === null || other.effective_to === null
        ? null
        : other.effective_to > latest
          ? other.effective_to
          : latest,
    "",
  );
  if (lastEnd && lastEnd >= today) {
    return { kind: "start_later", date: addDays(lastEnd, 1) };
  }
  return { kind: "stop_first" };
}

/* ------------------------------------------------------------------ */
/* The range form                                                      */
/* ------------------------------------------------------------------ */

export interface RangeDraft {
  sex: RangeSex;
  ageMin: string;
  ageMinUnit: AgeUnit;
  ageMax: string;
  ageMaxUnit: AgeUnit;
  low: string;
  high: string;
  criticalLow: string;
  criticalHigh: string;
  unit: string;
  startsOn: string;
  endsOn: string;
}

export function emptyDraft(unit: string, today: string): RangeDraft {
  return {
    sex: "B",
    ageMin: "0",
    ageMinUnit: "years",
    ageMax: "",
    ageMaxUnit: "years",
    low: "",
    high: "",
    criticalLow: "",
    criticalHigh: "",
    unit,
    startsOn: today,
    endsOn: "",
  };
}

export function draftFromRange(
  range: ReferenceRange,
  today: string,
): RangeDraft {
  const min = fromDays(range.age_min_days);
  const max = range.age_max_days === null ? null : fromDays(range.age_max_days);
  return {
    sex: range.sex,
    ageMin: min.value,
    ageMinUnit: min.unit,
    ageMax: max?.value ?? "",
    ageMaxUnit: max?.unit ?? "years",
    low: trimNumber(range.low) ?? "",
    high: trimNumber(range.high) ?? "",
    criticalLow: trimNumber(range.critical_low) ?? "",
    criticalHigh: trimNumber(range.critical_high) ?? "",
    unit: range.unit,
    startsOn: range.effective_from > today ? range.effective_from : today,
    endsOn: range.effective_to ?? "",
  };
}

const orNull = (value: string): string | null => value.trim() || null;

export interface RangeFields extends RangeWindow {
  low: string | null;
  high: string | null;
  critical_low: string | null;
  critical_high: string | null;
  unit: string;
}

export function draftToFields(draft: RangeDraft): RangeFields {
  return {
    sex: draft.sex,
    age_min_days: toDays(draft.ageMin, draft.ageMinUnit),
    age_max_days: draft.ageMax.trim()
      ? toDays(draft.ageMax, draft.ageMaxUnit)
      : null,
    low: orNull(draft.low),
    high: orNull(draft.high),
    critical_low: orNull(draft.criticalLow),
    critical_high: orNull(draft.criticalHigh),
    unit: draft.unit.trim(),
    effective_from: draft.startsOn,
    effective_to: orNull(draft.endsOn),
  };
}

const sameNumber = (a: string | null, b: string | null): boolean =>
  a === b || (a !== null && b !== null && Number(a) === Number(b));

/**
 * Only what changed, plus the start date of the replacement. Changing nothing
 * but the end date closes the range without opening a new one, so that is
 * sent alone. Null when there is nothing to save.
 */
export function changedFields(
  range: ReferenceRange,
  fields: RangeFields,
): Partial<RangeFields> | null {
  const changes: Partial<RangeFields> = {};
  if (fields.sex !== range.sex) changes.sex = fields.sex;
  if (fields.age_min_days !== range.age_min_days)
    changes.age_min_days = fields.age_min_days;
  if (fields.age_max_days !== range.age_max_days)
    changes.age_max_days = fields.age_max_days;
  for (const key of ["low", "high", "critical_low", "critical_high"] as const) {
    if (!sameNumber(fields[key], range[key])) changes[key] = fields[key];
  }
  if (fields.unit !== range.unit) changes.unit = fields.unit;

  const endChanged = fields.effective_to !== range.effective_to;
  if (Object.keys(changes).length === 0) {
    return endChanged ? { effective_to: fields.effective_to } : null;
  }
  return {
    ...changes,
    effective_from: fields.effective_from,
    // The replacement starts open-ended unless told otherwise.
    ...(fields.effective_to !== null
      ? { effective_to: fields.effective_to }
      : {}),
  };
}

export type DraftField =
  | "ageMin"
  | "ageMax"
  | "low"
  | "high"
  | "criticalLow"
  | "criticalHigh"
  | "unit"
  | "startsOn"
  | "endsOn";

export type DraftErrors = Partial<Record<DraftField, string>>;

const DECIMAL = /^-?\d{1,7}(\.\d{1,3})?$/;
const WHOLE = /^\d{1,5}$/;

/** Values are i18n keys. Same limits as the server, said next to the field. */
export function limitErrors(
  draft: Pick<RangeDraft, "low" | "high" | "criticalLow" | "criticalHigh">,
): DraftErrors {
  const errors: DraftErrors = {};
  for (const key of ["low", "high", "criticalLow", "criticalHigh"] as const) {
    const value = draft[key].trim();
    if (value && !DECIMAL.test(value)) {
      errors[key] = "settings:ranges.error_number";
    }
  }
  const ordered = (low: "low" | "criticalLow", high: "high" | "criticalHigh") =>
    !draft[low].trim() ||
    !draft[high].trim() ||
    errors[low] !== undefined ||
    errors[high] !== undefined ||
    Number(draft[low]) <= Number(draft[high]);
  if (!ordered("low", "high")) errors.high = "settings:ranges.error_high_low";
  if (!ordered("criticalLow", "criticalHigh"))
    errors.criticalHigh = "settings:ranges.error_critical_order";
  return errors;
}

export function draftErrors(
  draft: RangeDraft,
  options: { unitRequired: boolean; earliestStart?: string },
): DraftErrors {
  const errors = limitErrors(draft);
  if (!WHOLE.test(draft.ageMin.trim()))
    errors.ageMin = "settings:ranges.error_age";
  if (draft.ageMax.trim() && !WHOLE.test(draft.ageMax.trim()))
    errors.ageMax = "settings:ranges.error_age";
  if (
    !errors.ageMin &&
    !errors.ageMax &&
    draft.ageMax.trim() &&
    toDays(draft.ageMax, draft.ageMaxUnit) <
      toDays(draft.ageMin, draft.ageMinUnit)
  )
    errors.ageMax = "settings:ranges.error_age_order";
  if (options.unitRequired && !draft.unit.trim())
    errors.unit = "settings:ranges.error_unit";
  if (!draft.startsOn) errors.startsOn = "settings:ranges.error_start";
  else if (options.earliestStart && draft.startsOn < options.earliestStart)
    errors.startsOn = "settings:ranges.error_start_early";
  if (draft.endsOn && draft.startsOn && draft.endsOn < draft.startsOn)
    errors.endsOn = "settings:ranges.error_end_order";
  return errors;
}

/** What to show while numbers are still being typed: skip half-typed ones. */
export function previewLimits(
  draft: Pick<RangeDraft, "low" | "high" | "criticalLow" | "criticalHigh">,
): {
  low: string | null;
  high: string | null;
  critical_low: string | null;
  critical_high: string | null;
} {
  const read = (value: string): string | null =>
    DECIMAL.test(value.trim()) ? trimNumber(value.trim()) : null;
  return {
    low: read(draft.low),
    high: read(draft.high),
    critical_low: read(draft.criticalLow),
    critical_high: read(draft.criticalHigh),
  };
}
