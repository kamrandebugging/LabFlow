/**
 * The emailed link is `/platform-enroll#<token>`. The fragment never reaches a
 * server log; it is taken out of the address bar at once and only ever held
 * here, in memory.
 */
let pending: string | null = null;

/** Moves a token from the address bar into memory. */
export function captureInviteLink(): void {
  if (typeof window === "undefined") return;
  const { pathname, search, hash } = window.location;
  if (pathname.replace(/\/+$/, "") !== "/platform-enroll" || hash.length < 2)
    return;
  pending = hash.slice(1);
  window.history.replaceState(window.history.state, "", pathname + search);
}

/** The token stays until it is spent, so a refused password can be retried. */
export const readInviteToken = (): string | null => pending;

export const forgetInviteToken = (): void => {
  pending = null;
};
