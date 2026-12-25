import { describe, expect, it } from "vitest";
import { parseNumber } from "../ui/gauge";
import {
  changeSince,
  entryFlag,
  entryWarning,
  isCritical,
  isQualitative,
  sameValue,
  toEntries,
  toRows,
  type TestParamEntry,
} from "./entryModel";

const potassium = (over: Partial<TestParamEntry> = {}): TestParamEntry => ({
  id: "k",
  name: "Potassium",
  category: "",
  unit: "mmol/L",
  refLow: 3.5,
  refHigh: 5.1,
  criticalLow: 2.8,
  criticalHigh: 6.2,
  rangeDisplay: "3.5 – 5.1 mmol/L",
  value: "",
  unableToPerform: false,
  saved: null,
  previous: null,
  ...over,
});

describe("reading a value exactly as the server does", () => {
  it.each([
    ["5.1", 5.1],
    [" <0.5 ", 0.5],
    ["≥ 7", 7],
    ["1,200", 1200],
    ["5,1", 51],
    ["-2", -2],
    [".5", 0.5],
    ["5.", 5],
    ["1e3", null],
    ["5.1 mg", null],
    ["5.1.2", null],
    ["Negative", null],
    ["", null],
  ])("%s", (raw, expected) => expect(parseNumber(raw)).toBe(expected));

  it("treats a comparator value as critical, so it cannot skip the check", () => {
    expect(isCritical(potassium({ value: "<2.0" }))).toBe(true);
    expect(isCritical(potassium({ value: ">6.2" }))).toBe(false);
    expect(entryFlag(potassium({ value: "5.1" }))).toBe("normal");
  });
});

describe("typing slips", () => {
  it.each([
    ["4.2", null],
    ["42", null],
    ["51", "decimal"],
    ["0.35", "decimal"],
    ["5,1", "comma"],
    ["4.2.1", "not_number"],
    ["haemolysed", "not_number"],
  ] as const)("%s -> %s", (value, warning) =>
    expect(entryWarning(potassium({ value }))).toBe(warning),
  );

  it("accepts a real thousands separator", () => {
    const platelets = potassium({ refLow: 150, refHigh: 410 });
    expect(entryWarning({ ...platelets, value: "1,200" })).toBeNull();
  });

  it("does not question a large value where zero is normal", () => {
    const viralLoad = potassium({ refLow: 0, refHigh: 15, value: "2500000" });
    expect(entryWarning(viralLoad)).toBeNull();
  });

  it("leaves worded tests alone", () => {
    const hbsag = potassium({
      unit: "",
      refLow: null,
      refHigh: null,
      criticalLow: null,
      criticalHigh: null,
      value: "Negative",
    });
    // The seeded catalogue stores these with a "0 – 0" placeholder range.
    for (const test of [hbsag, { ...hbsag, refLow: 0, refHigh: 0 }]) {
      expect(isQualitative(test)).toBe(true);
      expect(entryWarning(test)).toBeNull();
      expect(entryFlag({ ...test, value: "1" })).toBeNull();
    }
  });
});

describe("change since the last approved value", () => {
  const previous = {
    result_id: "r0",
    test_id: "k",
    value: "4.0",
    unit: "mmol/L",
    flag: "normal" as const,
    collected_at: "2026-10-01T05:00:00Z",
  };
  it("is a signed percentage", () => {
    expect(changeSince(potassium({ value: "5", previous }))).toBe("+25%");
    expect(changeSince(potassium({ value: "3", previous }))).toBe("-25%");
  });
  it("never compares different units, comparators, words or zero", () => {
    expect(
      changeSince(
        potassium({ value: "5", previous: { ...previous, unit: "mg/dL" } }),
      ),
    ).toBeNull();
    expect(changeSince(potassium({ value: "<5", previous }))).toBeNull();
    expect(changeSince(potassium({ value: "high", previous }))).toBeNull();
    expect(
      changeSince(
        potassium({ value: "5", previous: { ...previous, value: "0" } }),
      ),
    ).toBeNull();
  });
});

it("matches a retyped critical value by number, not by spelling", () => {
  expect(sameValue("22", "22.0")).toBe(true);
  expect(sameValue("22", "2.2")).toBe(false);
  expect(sameValue("<2", "2")).toBe(false);
  expect(sameValue("22", "")).toBe(false);
});

it("does not send a value typed before the test was marked unable", () => {
  const rows = [
    potassium({ value: "9", unableToPerform: true }),
    potassium({ id: "na", value: " 140 " }),
  ];
  expect(toRows(rows)).toEqual([
    { test_id: "na", value: "140", unit: "mmol/L" },
  ]);
  expect(isCritical(rows[0]!)).toBe(false);
});

it("locks tests that already have a live result and reopens rejected ones", () => {
  const test = (id: string) => ({
    id,
    test_id: id,
    test_name: id,
    test_code: id,
    invoice_item_id: "i",
    category: null,
    unit: "mmol/L",
    reference_range: null,
    panel_codes: [],
  });
  const record = (test_id: string, status: string) => ({
    id: `r-${test_id}`,
    test_id,
    status,
    value: "4",
    unit: "mmol/L",
    flag: null,
    is_critical: false,
  });
  const [open, locked] = toEntries(
    [test("a"), test("b")] as never,
    [record("a", "rejected"), record("b", "entered")] as never,
  );
  expect(open!.saved).toBeNull();
  expect(open!.rejectedId).toBe("r-a");
  expect(locked!.rejectedId).toBeNull();
  expect(locked!.saved?.id).toBe("r-b");
});
