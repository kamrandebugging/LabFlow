/**
 * The emailed link is `/reset-password#token=<token>`. The fragment never
 * reaches a server log; it is taken out of the address bar at once and only
 * ever held here, in memory.
 */
let pending: string | null = null;

/** Moves a token from the address bar into memory. */
export function captureResetLink(): void {
  if (typeof window === "undefined") return;
  const { pathname, search, hash } = window.location;
  if (pathname.replace(/\/+$/, "") !== "/reset-password") return;
  const token = new URLSearchParams(hash.slice(1)).get("token");
  if (!token) return;
  pending = token;
  window.history.replaceState(window.history.state, "", pathname + search);
}

/** The token stays until it is spent, so a re-render cannot lose it. */
export const readResetToken = (): string | null => pending;

export const forgetResetToken = (): void => {
  pending = null;
};
