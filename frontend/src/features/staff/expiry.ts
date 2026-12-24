import { formatDateTime } from "../../lib/format";

/**
 * Enrollment expiries arrive in UTC; the lab reads Pakistan time. Static on
 * purpose: no countdown.
 */
export function formatExpiry(iso: string): string {
  return Number.isNaN(Date.parse(iso)) ? "—" : formatDateTime(iso);
}
