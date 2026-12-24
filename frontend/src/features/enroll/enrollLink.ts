/**
 * The emailed link is `/enroll#<token>`. The fragment never reaches a server
 * log; it is taken out of the address bar at once and only ever held here, in
 * memory.
 */
let pending: string | null = null;

/** Moves a token from the address bar into memory. */
export function captureEnrollLink(): void {
  if (typeof window === "undefined") return;
  const { pathname, search, hash } = window.location;
  if (pathname.replace(/\/+$/, "") !== "/enroll" || hash.length < 2) return;
  pending = hash.slice(1);
  window.history.replaceState(window.history.state, "", pathname + search);
}

/** Hands the captured token over, once. */
export function takeEnrollLink(): string | null {
  const token = pending;
  pending = null;
  return token;
}
