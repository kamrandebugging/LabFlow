/** Waiting time for the results desk: one calculation, one way to write it. */

import { useEffect, useState } from "react";

/** A specimen past this many minutes is a long wait (the "2 hour" rule). */
export const LONG_WAIT_MINUTES = 120;

/** Whole minutes since `iso`, or null when the time was never recorded. */
export function minutesSince(
  iso: string | null | undefined,
  now: number = Date.now(),
): number | null {
  if (!iso) return null;
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.floor((now - at) / 60_000));
}

/** 45 → "45m", 185 → "3h 5m", 3060 → "2d 3h". */
export function formatWait(minutes: number | null): string {
  if (minutes === null) return "—";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** The current time, refreshed so waiting times keep moving on an open page. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
