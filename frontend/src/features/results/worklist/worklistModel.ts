/** Pure rules behind the Worklist screen, kept out of the components. */

import type { WorklistItem } from "../types";
import { LONG_WAIT_MINUTES, minutesSince } from "../ui/wait";
import type { TubeStage } from "../ui/TubeIcon";

export type Stage = TubeStage;

/** The stages that still need bench work, in the order the work happens. */
export const WORK_STAGES = [
  "awaiting_receipt",
  "pending_entry",
  "in_process",
] as const satisfies readonly Stage[];

/** The legacy `ready` status is pending entry, everywhere on this screen. */
export function stageOf(item: WorklistItem): Stage {
  return item.status === "ready" ? "pending_entry" : item.status;
}

export const isPending = (item: WorklistItem): boolean =>
  stageOf(item) !== "rejected";

/** Every test has its value: nothing left at the bench, only sign-off. */
export const isFullyEntered = (item: WorklistItem): boolean =>
  stageOf(item) === "in_process" &&
  item.tests.length > 0 &&
  (item.tests_entered ?? 0) >= item.tests.length;

/**
 * Order inside a lane: a rejected test to repeat comes first, so it is never
 * folded away, and samples that only wait for sign-off go last.
 */
export const benchRank = (item: WorklistItem): number =>
  item.tests_rejected?.length ? 0 : isFullyEntered(item) ? 2 : 1;

/* ---------------------------------------------------------------- */
/* Waiting-time bands (the specimen rack)                           */
/* ---------------------------------------------------------------- */

export const WAIT_BANDS = [
  { id: "under_30m", from: 0, to: 30 },
  { id: "under_1h", from: 30, to: 60 },
  { id: "under_2h", from: 60, to: LONG_WAIT_MINUTES },
  { id: "over_2h", from: LONG_WAIT_MINUTES, to: 1440 },
  { id: "over_1d", from: 1440, to: Infinity },
] as const;

export type WaitBandId = (typeof WAIT_BANDS)[number]["id"];

export function bandOf(minutes: number | null): WaitBandId | null {
  if (minutes === null) return null;
  return (
    WAIT_BANDS.find((band) => minutes >= band.from && minutes < band.to)?.id ??
    null
  );
}

/* ---------------------------------------------------------------- */
/* Filtering                                                        */
/* ---------------------------------------------------------------- */

export interface WorklistFilters {
  branch: string;
  test: string;
  band: WaitBandId | "all";
  query: string;
}

export function matchesFilters(
  item: WorklistItem,
  filters: WorklistFilters,
  now: number,
): boolean {
  if (filters.branch !== "all" && item.branch_id !== filters.branch)
    return false;
  if (filters.test !== "all" && !item.tests.includes(filters.test))
    return false;
  if (filters.band !== "all") {
    if (!isPending(item)) return false;
    if (bandOf(minutesSince(item.collected_at, now)) !== filters.band)
      return false;
  }
  const query = filters.query.trim().toLowerCase();
  if (!query) return true;
  return [
    item.accession_id,
    item.patient_name,
    item.patient_mrn,
    ...item.tests,
  ].some((text) => text.toLowerCase().includes(query));
}

/** A scanned barcode must match the whole accession, never part of one. */
export function findByAccession(
  items: WorklistItem[],
  scanned: string,
): WorklistItem | undefined {
  const code = scanned.trim().toLowerCase();
  if (!code) return undefined;
  return items.find((item) => item.accession_id.toLowerCase() === code);
}

/**
 * The longest-waiting specimen this user can act on. In-process samples are
 * left out: that status starts with the first saved result, so they are
 * already being worked on. Items arrive oldest first.
 */
export function pickNextUp(
  items: WorklistItem[],
  canReceive: boolean,
): WorklistItem | undefined {
  return items.find((item) => {
    const stage = stageOf(item);
    return (
      stage === "pending_entry" || (canReceive && stage === "awaiting_receipt")
    );
  });
}
