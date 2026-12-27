/**
 * Platform operator auth transport.
 *
 * These calls deliberately use raw fetch rather than the shared api client:
 * they establish the session, so there is no refresh to retry with. Only TOTP
 * enrolment runs inside a session, so the caller passes its access token.
 * Tokens live in memory only.
 */

const BASE = "/api/v1/platform";

export interface PlatformUserPayload {
  id: string;
  email: string;
  role: string;
  totp_enabled: boolean;
}

export interface PlatformSessionPayload {
  access: string;
  expires_in: number;
  user: PlatformUserPayload;
}

export interface LoginPayload {
  totp_required?: boolean;
  challenge_id?: string;
  access?: string;
  expires_in?: number;
  user?: PlatformUserPayload;
}

export interface ProblemPayload {
  detail?: string;
  title?: string;
  code?: string;
}

async function post<T>(
  path: string,
  body: unknown,
  accessToken?: string | null,
): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });

  if (!response.ok) {
    let problem: ProblemPayload | null = null;
    try {
      problem = (await response.json()) as ProblemPayload;
    } catch {
      problem = null;
    }
    const error = new Error(
      problem?.detail || problem?.title || "Request failed.",
    ) as Error & { status?: number; code?: string };
    error.status = response.status;
    error.code = problem?.code;
    throw error;
  }

  return (await response.json()) as T;
}

export const platformAuthService = {
  /** Step 1: password. Returns either totp_required or a full session. */
  login(email: string, password: string): Promise<LoginPayload> {
    return post<LoginPayload>("/auth/login", { email, password });
  },

  /**
   * Step 2: TOTP (or a backup code) against the login challenge.
   * The challenge is single-use and expires, so both ids are required.
   */
  verifyTotp(
    code: string,
    email: string,
    challengeId: string,
  ): Promise<PlatformSessionPayload> {
    return post<PlatformSessionPayload>("/auth/totp/verify", {
      email,
      challenge_id: challengeId,
      code,
    });
  },

  /** Start enrolment: returns the shared secret and otpauth URI once. */
  enrollTotp(
    accessToken: string | null,
  ): Promise<{ secret: string; otpauth_uri: string }> {
    return post<{ secret: string; otpauth_uri: string }>(
      "/auth/totp/enroll",
      {},
      accessToken,
    );
  },

  /** Confirm enrolment with a live code; returns single-use backup codes. */
  confirmEnrollment(
    code: string,
    accessToken: string | null,
  ): Promise<string[]> {
    return post<{ backup_codes: string[] }>(
      "/auth/totp/enroll/confirm",
      { code },
      accessToken,
    ).then((result) => result.backup_codes);
  },

  /** Cookie-based refresh. Returns a new session, or throws when expired. */
  refresh(): Promise<PlatformSessionPayload> {
    return post<PlatformSessionPayload>("/auth/refresh", {});
  },

  logout(): Promise<{ detail?: string }> {
    return post<{ detail?: string }>("/auth/logout", {});
  },

  /** Redeem an operator invitation: sets the password, activates the account. */
  acceptInvitation(
    token: string,
    password: string,
  ): Promise<{ email: string }> {
    return post<{ email: string }>("/users/enroll", { token, password });
  },

  /** Always accepted, so it says nothing about whether the account exists. */
  requestPasswordReset(email: string): Promise<unknown> {
    return post("/auth/password-reset/request", { email });
  },

  confirmPasswordReset(token: string, newPassword: string): Promise<unknown> {
    return post("/auth/password-reset/confirm", {
      token,
      new_password: newPassword,
    });
  },
};
