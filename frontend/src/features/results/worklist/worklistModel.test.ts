import { expect, it } from "vitest";
import type { WorklistItem } from "../types";
import {
  bandOf,
  benchRank,
  findByAccession,
  isFullyEntered,
  isPending,
  matchesFilters,
  pickNextUp,
} from "./worklistModel";

const NOW = Date.parse("2026-10-20T12:00:00Z");
const item = (
  accession_id: string,
  status: WorklistItem["status"],
  minutes: number,
): WorklistItem => ({
  sample_id: accession_id,
  accession_id,
  patient_id: "p",
  patient_name: "Sana Mir",
  patient_mrn: "MRN-1",
  branch_id: "b1",
  tests: ["TSH"],
  collected_at: new Date(NOW - minutes * 60_000).toISOString(),
  waiting_time: "",
  status,
});
const queue = [
  item("ACC-1", "in_process", 300),
  item("ACC-2", "awaiting_receipt", 200),
  item("ACC-3", "pending_entry", 45),
  item("ACC-4", "rejected", 45),
];
const all = { branch: "all", test: "all", band: "all", query: "" } as const;

it("puts each waiting time in one band, with the limits in the later band", () => {
  expect([0, 30, 60, 120, 1440].map(bandOf)).toEqual([
    "under_30m",
    "under_1h",
    "under_2h",
    "over_2h",
    "over_1d",
  ]);
  expect(bandOf(null)).toBeNull();
});

it("filters by waiting band and leaves rejected samples out of it", () => {
  const hits = queue.filter((row) =>
    matchesFilters(row, { ...all, band: "under_1h" }, NOW),
  );
  expect(hits.map((row) => row.accession_id)).toEqual(["ACC-3"]);
  expect(isPending(queue[3]!)).toBe(false);
});

it("picks the longest-waiting sample this person can act on", () => {
  expect(pickNextUp(queue, true)?.accession_id).toBe("ACC-2");
  expect(pickNextUp(queue, false)?.accession_id).toBe("ACC-3");
});

it("matches a scan on the whole accession only", () => {
  expect(findByAccession(queue, " acc-3 ")?.accession_id).toBe("ACC-3");
  expect(findByAccession(queue, "ACC")).toBeUndefined();
  expect(findByAccession(queue, "")).toBeUndefined();
});

it("tells a finished sample from one that still needs values", () => {
  const row = { ...queue[0]!, tests: ["TSH", "FT4"] };
  expect(isFullyEntered({ ...row, tests_entered: 1 })).toBe(false);
  expect(isFullyEntered({ ...row, tests_entered: 2 })).toBe(true);
  expect(isFullyEntered(row)).toBe(false);
  expect(isFullyEntered({ ...queue[2]!, tests_entered: 1 })).toBe(false);
});

it("puts a rejected test first and a finished sample last", () => {
  const row = { ...queue[0]!, tests: ["TSH", "FT4"], tests_entered: 1 };
  const repeat = { ...row, tests_rejected: ["FT4"] };
  const done = { ...row, tests_entered: 2 };
  expect(
    [done, row, repeat].sort((a, b) => benchRank(a) - benchRank(b)),
  ).toEqual([repeat, row, done]);
});
