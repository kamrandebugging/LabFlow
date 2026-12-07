/**
 * Defaults for the Day Close screen.
 *
 * Day Close must open on the branch and the business day where the user's
 * money is actually recorded, or it shows PKR 0 next to real payments.
 */

import type { Branch } from "../settings/types";

/** LabFlow business days are Asia/Karachi calendar days (server: get_active_business_date). */
export const BUSINESS_TIME_ZONE = "Asia/Karachi";

/** Today's business date (YYYY-MM-DD) in Asia/Karachi, whatever the device clock zone. */
export function businessTodayIso(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * The branch Day Close opens on.
 *
 * Same rule patient registration uses for new invoices
 * (PatientDrawerHost): the user's own branch first, then HQ1, then the first
 * listed. Picking only `branches[0]` (sorted by code) opened an empty branch
 * for staff whose home branch sorts later.
 */
export function defaultDayCloseBranchId(
  branches: Branch[],
  userBranchIds: readonly string[] | undefined,
): string {
  for (const id of userBranchIds ?? []) {
    if (branches.some((b) => b.id === id)) return id;
  }
  return (branches.find((b) => b.code === "HQ1") ?? branches[0])?.id ?? "";
}
