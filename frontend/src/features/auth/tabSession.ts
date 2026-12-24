/**
 * Closing the last LabFlow tab ends the sign-in.
 *
 * The refresh cookie lives until the browser closes, which on a shared lab PC
 * is too long. Each signed-in tab keeps a flag in sessionStorage (no token,
 * just a flag). A tab without the flag may only restore the session while
 * another signed-in tab is still open to vouch for it.
 *
 * A signed-in tab vouches by holding a shared Web Lock, which the browser can
 * report even while that tab is too busy to reply. The message ping is the
 * fallback for browsers without locks.
 */
const TAB_KEY = "labflow.tab";
const CHANNEL = "labflow.tab";
const LOCK = "labflow.tab";
const PEER_WAIT_MS = 400;

/** Set while this tab holds the lock; calling it lets the lock go. */
let releaseLock: (() => void) | null = null;

function holdLock(): void {
  const locks = window.navigator.locks;
  if (!locks || releaseLock) return;
  const released = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  // A refused request only means this tab cannot vouch by lock.
  void locks
    .request(LOCK, { mode: "shared" }, () => released)
    .catch(() => undefined);
}

async function lockIsHeld(): Promise<boolean> {
  try {
    const state = await window.navigator.locks?.query();
    return state?.held?.some((lock) => lock.name === LOCK) ?? false;
  } catch {
    return false;
  }
}

function hasMark(): boolean {
  try {
    return window.sessionStorage.getItem(TAB_KEY) === "1";
  } catch {
    return false;
  }
}

export function markTabSession(): void {
  holdLock();
  try {
    window.sessionStorage.setItem(TAB_KEY, "1");
  } catch {
    // Storage refused: the tab simply cannot vouch for later tabs.
  }
}

export function clearTabSession(): void {
  releaseLock?.();
  releaseLock = null;
  try {
    window.sessionStorage.removeItem(TAB_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Keeps this tab's flag in step with whether it holds a session. */
export function followSession(hasSession: boolean, hadSession: boolean): void {
  if (hasSession) markTabSession();
  else if (hadSession) clearTabSession();
}

/** Answers other tabs that ask whether a signed-in tab is open. */
export function answerTabPings(): () => void {
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent) => {
    if (event.data === "ping" && hasMark()) channel.postMessage("pong");
  };
  return () => channel.close();
}

/** True when this tab may restore the session from the refresh cookie. */
export async function tabMayResume(
  waitMs: number = PEER_WAIT_MS,
): Promise<boolean> {
  if (hasMark() || (await lockIsHeld())) return true;
  return askOtherTabs(waitMs);
}

function askOtherTabs(waitMs: number): Promise<boolean> {
  // Without the channel the other tabs cannot be asked; keep the old restore.
  if (typeof BroadcastChannel === "undefined") return Promise.resolve(true);
  return new Promise((resolve) => {
    const channel = new BroadcastChannel(CHANNEL);
    const finish = (answer: boolean): void => {
      window.clearTimeout(timer);
      channel.close();
      resolve(answer);
    };
    const timer = window.setTimeout(() => finish(false), waitMs);
    channel.onmessage = (event: MessageEvent) => {
      if (event.data === "pong") finish(true);
    };
    channel.postMessage("ping");
  });
}
