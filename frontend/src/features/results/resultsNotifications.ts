/**
 * resultsNotifications — the single store behind the results desk's pop-ups.
 *
 * One toast queue and one notification list, shared by Approvals, Result Detail
 * and Amend Result so no page builds its own toast. The store is deliberately
 * module-level rather than context-based: the header bell lives outside the
 * routed screen tree and must read the same data without a provider chain.
 *
 * Nothing here fetches. Items are pushed by the screens from data they have
 * already loaded, so the bell refreshes exactly when the page data refreshes.
 */
import { useSyncExternalStore } from "react";

export type ToastKind = "success" | "error";

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  /** Optional inline action (e.g. "Undo") shown as a button in the toast. */
  actionLabel?: string;
  onAction?: () => void;
  /** Play a one-shot SuccessBurst around the success check icon. */
  burst?: boolean;
}

export type NotificationKind =
  "critical" | "tat_breach" | "amendment" | "rejection";

export interface NotifyItem {
  /** Stable dedupe key, usually `<kind>:<resultId>`. */
  id: string;
  kind: NotificationKind;
  /** Already-translated headline, e.g. the test name. */
  title: string;
  /** Already-translated supporting line, e.g. patient + value. */
  detail: string;
  /** Route the item opens. */
  href: string;
  /** Epoch ms, used for newest-first ordering. */
  at: number;
}

/** How long a toast stays up before dismissing itself. */
export const TOAST_TTL_MS = 4000;

interface Store {
  toasts: Toast[];
  items: NotifyItem[];
  readIds: Set<string>;
  /** Keys whose blocking modal has already been shown this session. */
  shownModalKeys: Set<string>;
}

let state: Store = {
  toasts: [],
  items: [],
  readIds: new Set(),
  shownModalKeys: new Set(),
};

const listeners = new Set<() => void>();
let nextToastId = 1;
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Replaced wholesale on every change so useSyncExternalStore sees a new ref. */
function commit(patch: Partial<Store>): void {
  state = { ...state, ...patch };
  emit();
}

/* ------------------------------------------------------------------ */
/* Toasts                                                             */
/* ------------------------------------------------------------------ */

export function dismissToast(id: number): void {
  const timer = toastTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    toastTimers.delete(id);
  }
  if (!state.toasts.some((toast) => toast.id === id)) return;
  commit({ toasts: state.toasts.filter((toast) => toast.id !== id) });
}

/**
 * Queue a toast. It dismisses itself after TOAST_TTL_MS. Re-firing the same
 * message while it is still visible replaces it instead of stacking duplicates.
 */
export function pushToast(
  kind: ToastKind,
  message: string,
  action?: { label: string; onClick: () => void },
  options?: { burst?: boolean },
): number {
  const id = nextToastId++;
  const same = state.toasts.find((toast) => toast.message === message);
  if (same) dismissToast(same.id);

  const burst = options?.burst ? true : undefined;

  commit({
    toasts: [
      ...state.toasts.filter((toast) => toast.id !== id),
      action
        ? {
            id,
            kind,
            message,
            actionLabel: action.label,
            onAction: action.onClick,
            ...(burst ? { burst } : {}),
          }
        : { id, kind, message, ...(burst ? { burst } : {}) },
    ],
  });

  toastTimers.set(
    id,
    setTimeout(() => dismissToast(id), TOAST_TTL_MS),
  );
  return id;
}

export const pushSuccessToast = (
  message: string,
  options?: { burst?: boolean },
): number => pushToast("success", message, undefined, options);

export const pushErrorToast = (message: string): number =>
  pushToast("error", message);

/* ------------------------------------------------------------------ */
/* Bell items                                                         */
/* ------------------------------------------------------------------ */

/**
 * Replace the page-derived notification list. Read marks survive a refresh, so
 * a notification the pathologist already opened does not become unread again.
 */
export function syncNotifications(items: NotifyItem[]): void {
  const incoming = new Map<string, NotifyItem>();
  for (const item of items) {
    if (!item.id) continue;
    incoming.set(item.id, item);
  }
  /* Keep anything already listed that the current page data no longer reports,
     so navigating away from Approvals does not blank the bell. */
  for (const existing of state.items) {
    if (!incoming.has(existing.id)) incoming.set(existing.id, existing);
  }
  const next = Array.from(incoming.values()).sort((a, b) => b.at - a.at);
  commit({ items: next });
}

export function markNotificationRead(id: string): void {
  if (state.readIds.has(id)) return;
  const readIds = new Set(state.readIds);
  readIds.add(id);
  commit({ readIds });
}

export function markAllNotificationsRead(): void {
  if (state.readIds.size === state.items.length) return;
  const readIds = new Set(state.readIds);
  for (const item of state.items) readIds.add(item.id);
  commit({ readIds });
}

export function clearNotifications(): void {
  commit({ items: [], readIds: new Set() });
}

/** Non-hook read, for assertions and for code outside a component body. */
export function peekNotifications(): NotifyItem[] {
  return state.items;
}

/* ------------------------------------------------------------------ */
/* Blocking modal guard                                               */
/* ------------------------------------------------------------------ */

/** True the first time a key is seen; false afterwards for the session. */
export function claimModal(key: string): boolean {
  if (state.shownModalKeys.has(key)) return false;
  const shownModalKeys = new Set(state.shownModalKeys);
  shownModalKeys.add(key);
  commit({ shownModalKeys });
  return true;
}

/* ------------------------------------------------------------------ */
/* Selection hooks                                                    */
/* ------------------------------------------------------------------ */

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    subscribe,
    () => state.toasts,
    () => state.toasts,
  );
}

export function useNotifications(): NotifyItem[] {
  return useSyncExternalStore(
    subscribe,
    () => state.items,
    () => state.items,
  );
}

export function useUnreadCount(): number {
  return useSyncExternalStore(
    subscribe,
    () => state.items.filter((item) => !state.readIds.has(item.id)).length,
    () => state.items.filter((item) => !state.readIds.has(item.id)).length,
  );
}

/** Test-only: the store is module-level, so suites must be able to reset it. */
export function resetResultsNotifications(): void {
  for (const timer of toastTimers.values()) clearTimeout(timer);
  toastTimers.clear();
  nextToastId = 1;
  commit({
    toasts: [],
    items: [],
    readIds: new Set(),
    shownModalKeys: new Set(),
  });
}
