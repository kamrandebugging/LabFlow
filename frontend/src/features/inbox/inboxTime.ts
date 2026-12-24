import { useEffect, useState } from "react";

import type { Conversation } from "./types";

/**
 * How often the Inbox asks the server for news. Same React Query polling the
 * platform overview uses; it stops by itself while the browser tab is hidden.
 */
export const CHAT_POLL_MS = 5_000;
export const LIST_POLL_MS = 15_000;

const MINUTE = 60_000;
export const WINDOW_WARNING_MS = 2 * 60 * MINUTE;

/** Re-renders every half minute so "Waiting 5m" keeps counting. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export type Duration = { unit: "m" | "h" | "d"; count: number };

/** 5m, 3h, 2d: whole units, rounded down, never negative. */
export function duration(ms: number): Duration {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  if (minutes < 60) return { unit: "m", count: minutes };
  if (minutes < 60 * 24) return { unit: "h", count: Math.floor(minutes / 60) };
  return { unit: "d", count: Math.floor(minutes / (60 * 24)) };
}

export function waitingFor(row: Conversation, now: number): Duration | null {
  if (!row.awaiting_since) return null;
  const waited = duration(now - Date.parse(row.awaiting_since));
  return waited.unit === "m" && waited.count < 1 ? null : waited;
}

export type WindowState =
  { kind: "open" } | { kind: "closing"; left: Duration } | { kind: "closed" };

/** From the expiry time, so it flips on the minute without a new request. */
export function windowState(row: Conversation, now: number): WindowState {
  const left = row.window_expires_at
    ? Date.parse(row.window_expires_at) - now
    : 0;
  if (left <= 0) return { kind: "closed" };
  if (left > WINDOW_WARNING_MS) return { kind: "open" };
  return { kind: "closing", left: duration(Math.max(left, MINUTE)) };
}
