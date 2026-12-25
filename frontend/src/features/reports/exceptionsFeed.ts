/**
 * One copy of GET /api/v1/exceptions for the whole tenant shell.
 *
 * The page, the bell and the sidebar badge all read this, so their counts
 * cannot disagree. Calls made while one is running share that request.
 */
import { useSyncExternalStore } from "react";
import { reportsService } from "./reportsService";
import type { ExceptionsResponse } from "./types";

export interface ExceptionsFeed {
  data: ExceptionsResponse | null;
  status: "idle" | "loading" | "ready" | "error";
  error: unknown;
  /** Epoch ms of the last successful read. */
  checkedAt: number | null;
}

const EMPTY: ExceptionsFeed = {
  data: null,
  status: "idle",
  error: null,
  checkedAt: null,
};

let feed = EMPTY;
let running: Promise<ExceptionsFeed> | null = null;
/** Raised on reset, so a late answer never lands in the next user's session. */
let session = 0;
const listeners = new Set<() => void>();

function commit(next: ExceptionsFeed): void {
  feed = next;
  for (const listener of listeners) listener();
}

/** Never rejects: read `status` and `error`. A failure keeps the last data. */
export function refreshExceptions(): Promise<ExceptionsFeed> {
  if (running) return running;
  const mine = session;
  commit({ ...feed, status: "loading" });
  const request = (async () => {
    let next: ExceptionsFeed;
    try {
      const data = await reportsService.getExceptions();
      next = { data, status: "ready", error: null, checkedAt: Date.now() };
    } catch (error) {
      next = { ...feed, status: "error", error };
    }
    if (mine === session) {
      running = null;
      commit(next);
    }
    return next;
  })();
  running = request;
  return request;
}

/** Forget everything, e.g. when another person signs in on this computer. */
export function resetExceptionsFeed(): void {
  session += 1;
  running = null;
  commit(EMPTY);
}

export function useExceptionsFeed(): ExceptionsFeed {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => feed,
    () => feed,
  );
}
