/**
 * The `/api/v1/auth/password-reset/*` calls. Neither uses a session, so they
 * are sent without cookies.
 */
async function post(
  path: string,
  body: Record<string, string>,
): Promise<Response> {
  return fetch(`/api/v1/auth/password-reset/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    body: JSON.stringify(body),
  });
}

/**
 * Asks for a link by email. The server answers the same way whether or not the
 * account exists; false only means the request did not get through.
 */
export async function requestResetLink(email: string): Promise<boolean> {
  try {
    return (await post("request", { email })).ok;
  } catch {
    return false;
  }
}

export type ResetOutcome =
  | { kind: "done" }
  | { kind: "invalid" }
  | { kind: "password"; code: string }
  | { kind: "throttled"; retryAfter: number }
  | { kind: "unavailable" };

export async function confirmReset(
  token: string,
  password: string,
): Promise<ResetOutcome> {
  try {
    const response = await post("confirm", { token, new_password: password });
    if (response.ok) return { kind: "done" };
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get("Retry-After") ?? 0);
      return { kind: "throttled", retryAfter: retryAfter || 60 };
    }
    const data = (await response.json()) as { error?: { code?: string } };
    if (response.status === 422) {
      return { kind: "password", code: data.error?.code ?? "" };
    }
    if (data.error?.code === "invalid_reset_token") return { kind: "invalid" };
  } catch {
    // No answer, or not JSON: an outage, not a spent link.
  }
  return { kind: "unavailable" };
}
