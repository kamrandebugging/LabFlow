/**
 * The links in operator emails are `<path>#<token>`. The fragment never
 * reaches a server log; it is taken out of the address bar at once and only
 * ever held here, in memory.
 */
export interface EmailLink {
  /** Moves a token from the address bar into memory. */
  capture: () => void;
  /** The token stays until it is spent, so a refused password can be retried. */
  read: () => string | null;
  forget: () => void;
}

function emailLink(path: string): EmailLink {
  let pending: string | null = null;
  return {
    capture: () => {
      if (typeof window === "undefined") return;
      const { pathname, search, hash } = window.location;
      if (pathname.replace(/\/+$/, "") !== path || hash.length < 2) return;
      pending = hash.slice(1);
      window.history.replaceState(window.history.state, "", pathname + search);
    },
    read: () => pending,
    forget: () => {
      pending = null;
    },
  };
}

export const inviteLink = emailLink("/platform-enroll");
export const operatorResetLink = emailLink("/platform-reset-password");
