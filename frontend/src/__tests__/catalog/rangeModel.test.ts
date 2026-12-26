import { beforeAll, describe, expect, it } from "vitest";
import i18n from "../../i18n";
import {
  ageLabel,
  changedFields,
  draftErrors,
  draftFromRange,
  draftToFields,
  emptyDraft,
  findConflicts,
  isFallbackOnly,
  splitRanges,
  trimNumber,
  wayForward,
  type Translate,
} from "../../features/catalog/ui/rangeModel";
import { zonesFor, type ZoneLimits } from "../../features/catalog/ui/zones";
import { makeRange } from "./catalogFixtures";

const TODAY = "2026-12-26";
const t: Translate = (key, options) => i18n.t(key, options) as string;

describe("range rules", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("en");
  });

  it.each([
    [0, null, "all ages"],
    [6570, null, "18 years and over"],
    [0, 6569, "under 18 years"],
    [0, 6570, "up to 18 years"],
    [0, 28, "up to 28 days"],
    [365, 6569, "1 year to under 18 years"],
    [29, 364, "29 days to under 1 year"],
  ])("says ages %s to %s as “%s”", (min, max, expected) => {
    expect(ageLabel(min, max, t)).toBe(expected);
  });

  it("drops trailing zeros without rounding", () => {
    expect(trimNumber("13.500")).toBe("13.5");
    expect(trimNumber("200.000")).toBe("200");
    expect(trimNumber("100")).toBe("100");
    expect(trimNumber("0.001")).toBe("0.001");
    expect(trimNumber(null)).toBeNull();
  });

  it("counts a range replaced earlier today as past, and one ending today as in use", () => {
    const replaced = makeRange({
      id: "a",
      effective_from: "2026-10-01",
      effective_to: TODAY,
      created_at: "2026-10-01T00:00:00Z",
    });
    const successor = makeRange({
      id: "b",
      effective_from: TODAY,
      created_at: "2026-12-26T09:00:00Z",
    });
    const both = splitRanges([replaced, successor], TODAY);
    expect(both.current.map((range) => range.id)).toEqual(["b"]);
    expect(both.past.map((range) => range.id)).toEqual(["a"]);
    // Nothing took its place: it still applies until midnight.
    expect(splitRanges([replaced], TODAY).current).toHaveLength(1);
    // Its replacement only starts tomorrow, so it is still the one in use.
    const tomorrow = { ...successor, effective_from: "2026-12-27" };
    expect(splitRanges([replaced, tomorrow], TODAY).current).toHaveLength(2);
  });

  it("sees the same clashes as the server", () => {
    const female = makeRange({ id: "f", sex: "F" });
    const base = {
      sex: "F" as const,
      age_min_days: 0,
      age_max_days: null,
      effective_from: TODAY,
      effective_to: null,
    };
    expect(findConflicts(base, [female])).toEqual([female]);
    expect(findConflicts({ ...base, sex: "B" }, [female])).toEqual([female]);
    expect(findConflicts({ ...base, sex: "M" }, [female])).toEqual([]);
    expect(findConflicts(base, [female], "f")).toEqual([]);
    // Both ends count: 18 years to the day belongs to both.
    expect(
      findConflicts({ ...base, age_max_days: 6570 }, [female]),
    ).toHaveLength(1);
    expect(findConflicts({ ...base, age_max_days: 6569 }, [female])).toEqual(
      [],
    );
  });

  it("suggests the smallest change that would be accepted", () => {
    const adult = makeRange({ sex: "F" });
    const child = {
      sex: "F" as const,
      age_min_days: 0,
      age_max_days: 6570,
      effective_from: TODAY,
      effective_to: null,
    };
    expect(wayForward(child, [adult], TODAY)).toEqual({
      kind: "end_earlier",
      days: 6569,
    });
    const all = { ...child, age_max_days: null };
    expect(wayForward(all, [adult], TODAY)).toEqual({ kind: "stop_first" });
    expect(wayForward(all, [{ ...adult, effective_to: TODAY }], TODAY)).toEqual(
      { kind: "start_later", date: "2026-12-27" },
    );
  });

  it("sends only what changed", () => {
    const range = makeRange({ low: "12.000", high: "15.500" });
    const draft = draftFromRange(range, TODAY);
    expect(changedFields(range, draftToFields(draft))).toBeNull();
    expect(
      changedFields(range, draftToFields({ ...draft, high: "16" })),
    ).toEqual({ high: "16", effective_from: TODAY });
    expect(
      changedFields(range, draftToFields({ ...draft, endsOn: "2027-01-31" })),
    ).toEqual({ effective_to: "2027-01-31" });
  });

  it("explains a wrong form field by field", () => {
    const draft = {
      ...emptyDraft("", TODAY),
      low: "15",
      high: "12",
      criticalLow: "1,5",
      ageMin: "18",
      ageMax: "2",
      endsOn: "2026-12-01",
    };
    expect(draftErrors(draft, { unitRequired: true })).toEqual({
      high: "settings:ranges.error_high_low",
      criticalLow: "settings:ranges.error_number",
      ageMax: "settings:ranges.error_age_order",
      unit: "settings:ranges.error_unit",
      endsOn: "settings:ranges.error_end_order",
    });
  });

  it("marks “everyone” as the fallback only when both sexes have their own", () => {
    const both = makeRange({ id: "b", effective_from: "2026-10-01" });
    const female = { ...both, id: "f", sex: "F" as const };
    const male = { ...both, id: "m", sex: "M" as const };
    expect(isFallbackOnly(both, [both, female, male], TODAY)).toBe(true);
    expect(isFallbackOnly(both, [both, female], TODAY)).toBe(false);
  });

  it("draws one band per limit, and says so when there is none", () => {
    const none = {
      low: null,
      high: null,
      critical_low: null,
      critical_high: null,
    };
    const ids = (limits: Partial<ZoneLimits>) =>
      zonesFor({ ...none, ...limits }).map((zone) => zone.id);
    expect(ids({ low: "12", high: "15" })).toEqual(["low", "normal", "high"]);
    expect(ids({ low: "0", high: "5" })).toEqual(["normal", "high"]);
    expect(ids({ high: "5", critical_high: "9" })).toEqual([
      "normal",
      "high",
      "critical_high",
    ]);
    expect(ids({})).toEqual(["words"]);
  });
});
