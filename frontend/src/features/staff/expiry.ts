import { formatDateTime } from "../../lib/format";

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

/**
 * Enrollment expiries arrive in UTC; the lab reads Pakistan time. Static on
 * purpose: no countdown.
 */
export function formatExpiry(iso: string): string {
  const stamp = Date.parse(iso);
  if (Number.isNaN(stamp)) return "—";
  return formatDateTime(new Date(stamp + PKT_OFFSET_MS).toISOString());
}
