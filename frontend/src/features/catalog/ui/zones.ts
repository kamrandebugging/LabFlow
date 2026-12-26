import { trimNumber } from "./rangeModel";

export interface ZoneLimits {
  low: string | null;
  high: string | null;
  critical_low: string | null;
  critical_high: string | null;
}

type ZoneTone = "critical" | "outside" | "normal" | "words";

export interface Zone {
  id: "critical_low" | "low" | "normal" | "high" | "critical_high" | "words";
  tone: ZoneTone;
  /** Which sentence says it: "below 12", "12 to 15", "above 20". */
  textKey: string;
  values: Record<string, string>;
}

/**
 * The bands of a range in reading order. The wording follows the engine: the
 * limits themselves are normal, and critical starts just past its limit.
 */
export function zonesFor(limits: ZoneLimits): Zone[] {
  const low = trimNumber(limits.low);
  const high = trimNumber(limits.high);
  const criticalLow = trimNumber(limits.critical_low);
  const criticalHigh = trimNumber(limits.critical_high);
  const zones: Zone[] = [];

  // No limit at all is how the engine knows the result is a word.
  if ([low, high, criticalLow, criticalHigh].every((limit) => limit === null)) {
    return [
      {
        id: "words",
        tone: "words",
        textKey: "settings:ranges.zone_words",
        values: {},
      },
    ];
  }

  if (criticalLow !== null) {
    zones.push({
      id: "critical_low",
      tone: "critical",
      textKey: "settings:ranges.zone_below",
      values: { value: criticalLow },
    });
  }
  // A normal range starting at 0 has nothing below it worth a band.
  if (low !== null && (Number(low) !== 0 || criticalLow !== null)) {
    zones.push({
      id: "low",
      tone: "outside",
      textKey: "settings:ranges.zone_below",
      values: { value: low },
    });
  }
  zones.push({
    id: "normal",
    tone: "normal",
    ...normalText(low, high),
  });
  if (high !== null) {
    zones.push({
      id: "high",
      tone: "outside",
      textKey: "settings:ranges.zone_above",
      values: { value: high },
    });
  }
  if (criticalHigh !== null) {
    zones.push({
      id: "critical_high",
      tone: "critical",
      textKey: "settings:ranges.zone_above",
      values: { value: criticalHigh },
    });
  }
  return zones;
}

/** How a normal interval is said, shared with the test list. */
export function normalText(
  low: string | null,
  high: string | null,
): Pick<Zone, "textKey" | "values"> {
  if (low !== null && high !== null) {
    return Number(low) === Number(high)
      ? { textKey: "settings:ranges.zone_exactly", values: { value: low } }
      : { textKey: "settings:ranges.zone_between", values: { low, high } };
  }
  if (high !== null)
    return { textKey: "settings:ranges.zone_up_to", values: { value: high } };
  if (low !== null)
    return { textKey: "settings:ranges.zone_from", values: { value: low } };
  return { textKey: "settings:ranges.zone_any", values: {} };
}
