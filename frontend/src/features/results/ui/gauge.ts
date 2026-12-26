/** Geometry for the reference gauge. Percentages run along a low-to-high line. */

export interface GaugeRange {
  low: number | null;
  high: number | null;
  criticalLow?: number | null;
  criticalHigh?: number | null;
}

export interface GaugeGeometry {
  bandStart: number;
  bandEnd: number;
  criticalLow: number | null;
  criticalHigh: number | null;
  /** Null until there is a numeric value. */
  marker: number | null;
}

/**
 * The scale depends only on the range, never on the value, so it stays still
 * while a value is typed. A value beyond the scale pins the marker to the end.
 */
export function gaugeGeometry(
  range: GaugeRange,
  value: number | null,
): GaugeGeometry | null {
  const { low, high } = range;
  if (low === null && high === null) return null;

  const anchor = low ?? high ?? 0;
  const span =
    low !== null && high !== null && high > low
      ? high - low
      : Math.max(Math.abs(anchor) * 0.5, 1);
  const from = low ?? anchor - span;
  const to = high ?? anchor + span;

  // Include a critical limit when it is near enough not to flatten the band.
  const reach = (limit: number | null | undefined): number | null =>
    limit !== null &&
    limit !== undefined &&
    limit >= from - span * 1.5 &&
    limit <= to + span * 1.5
      ? limit
      : null;
  const critLow = reach(range.criticalLow);
  const critHigh = reach(range.criticalHigh);

  const min = Math.min(from - span * 0.4, (critLow ?? from) - span * 0.2);
  const max = Math.max(to + span * 0.4, (critHigh ?? to) + span * 0.2);
  const pct = (point: number): number =>
    Math.min(100, Math.max(0, ((point - min) / (max - min)) * 100));

  return {
    bandStart: low === null ? 0 : pct(low),
    bandEnd: high === null ? 100 : pct(high),
    criticalLow: critLow === null ? null : pct(critLow),
    criticalHigh: critHigh === null ? null : pct(critHigh),
    marker: value === null ? null : pct(value),
  };
}

/**
 * Reads a value exactly as the server does (engine.py `parse_result`, §8.1),
 * so the flag on screen is the flag that will be stored: "<0.5" is 0.5 and a
 * comma separates thousands, which makes "5,1" fifty-one. Text gives null.
 */
export function parseNumber(value: string): number | null {
  const body = value
    .trim()
    .replace(/^(?:<=|>=|[≤≥<>])/, "")
    .replace(/[\s,]/g, "");
  if (body.length > 32 || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(body)) return null;
  return Number(body);
}

/** "3.5 – 5.1 mmol/L" -> { low: 3.5, high: 5.1 }. Null when unparseable. */
export function parseRange(
  range: string | undefined,
): { low: number; high: number } | null {
  const match =
    /(-?\d+(?:[.,]\d+)?)\s*(?:–|—|\.\.|to|-)\s*(-?\d+(?:[.,]\d+)?)/i.exec(
      range ?? "",
    );
  const low = parseNumber(match?.[1] ?? "");
  const high = parseNumber(match?.[2] ?? "");
  // Equal limits describe no interval; "0 – 0" marks a worded test.
  if (low === null || high === null || high <= low) return null;
  return { low, high };
}

/** The catalogue stores tests answered in words with the range "0 – 0". */
export const isWordedRange = (range: string | undefined): boolean =>
  /^\s*0(?:\.0+)?\s*[–—-]\s*0(?:\.0+)?\s*$/.test(range ?? "");

/** "< 2.5 mmol/L / > 6 mmol/L" -> the two critical limits. */
export function parseCriticalLimits(text: string | undefined): {
  criticalLow: number | null;
  criticalHigh: number | null;
} {
  const limit = (sign: "<" | ">"): number | null =>
    parseNumber(
      new RegExp(`${sign}\\s*(-?\\d+(?:\\.\\d+)?)`).exec(text ?? "")?.[1] ?? "",
    );
  return { criticalLow: limit("<"), criticalHigh: limit(">") };
}
