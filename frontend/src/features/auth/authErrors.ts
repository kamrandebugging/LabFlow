/**
 * What an auth call failed with. The service throws plain `Error`s whose
 * message carries the kind (and the wait for throttles), never server prose.
 */
export type AuthFailure =
  | { kind: "locked"; retryAfter: number }
  | { kind: "rate_limited"; retryAfter: number }
  | { kind: "unavailable" }
  | { kind: "challenge_expired" }
  | { kind: "suspended" }
  | { kind: "invalid" };

const DEFAULT_WAIT_SECONDS = 60;

export function authFailureOf(error: unknown): AuthFailure {
  const message = error instanceof Error ? error.message : "";
  const [tag, value] = message.split(":");
  const retryAfter = Number(value) > 0 ? Number(value) : DEFAULT_WAIT_SECONDS;
  if (tag === "ACCOUNT_LOCKED") return { kind: "locked", retryAfter };
  if (tag === "RATE_LIMITED") return { kind: "rate_limited", retryAfter };
  // fetch itself rejects with a TypeError when the server cannot be reached.
  if (tag === "SERVICE_UNAVAILABLE" || error instanceof TypeError) {
    return { kind: "unavailable" };
  }
  if (tag === "CHALLENGE_EXPIRED") return { kind: "challenge_expired" };
  if (tag === "TENANT_SUSPENDED") return { kind: "suspended" };
  return { kind: "invalid" };
}
