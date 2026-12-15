/**
 * The `/api/v1/auth/enroll/*` calls.
 *
 * They are authorised by the enrollment session header alone and are sent
 * without cookies, so setting up a new account on a shared PC can never read
 * or replace the session of whoever is already signed in there.
 */
const BASE = "/api/v1/auth/enroll";

export interface EnrollmentSessionInfo {
  token: string;
  header: string;
  /** False when the account already has an authenticator. */
  needsTotp: boolean;
  /** True when the role cannot skip two-step verification. */
  totpMandatory: boolean;
}

export class EnrollError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly retryAfter = 0,
  ) {
    super(code || `enrollment_${status}`);
    this.name = "EnrollError";
  }
}

async function post(
  path: string,
  body: Record<string, unknown>,
  session?: EnrollmentSessionInfo,
): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (session) headers[session.header] = session.token;
  const response = await fetch(`${BASE}/${path}`, {
    method: "POST",
    headers,
    credentials: "omit",
    body: JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    // Some failures have no JSON body.
  }
  if (!response.ok) {
    const error = data.error as { code?: string } | undefined;
    throw new EnrollError(
      response.status,
      String(error?.code ?? data.code ?? ""),
      Number(response.headers?.get("Retry-After") ?? 0) || 0,
    );
  }
  return data;
}

function toSession(data: Record<string, unknown>): EnrollmentSessionInfo {
  const next = Array.isArray(data.next) ? data.next : [];
  return {
    token: String(data.enrollment_session),
    header: String(data.header),
    needsTotp: next.includes("totp"),
    totpMandatory: data.totp_mandatory === true,
  };
}

export const enrollService = {
  async redeemCode(
    email: string,
    code: string,
  ): Promise<EnrollmentSessionInfo> {
    return toSession(await post("redeem-code", { email, code }));
  },

  async redeemLink(token: string): Promise<EnrollmentSessionInfo> {
    return toSession(await post("redeem-link", { token }));
  },

  async setPassword(
    session: EnrollmentSessionInfo,
    password: string,
  ): Promise<void> {
    await post("set-password", { password }, session);
  },

  async startTotp(
    session: EnrollmentSessionInfo,
  ): Promise<{ secret: string; otpauthUri: string }> {
    const data = await post("totp", {}, session);
    return {
      secret: String(data.secret),
      otpauthUri: String(data.otpauth_uri),
    };
  },

  async confirmTotp(
    session: EnrollmentSessionInfo,
    code: string,
  ): Promise<string[]> {
    const data = await post("totp/confirm", { code }, session);
    return Array.isArray(data.recovery_codes)
      ? data.recovery_codes.map(String)
      : [];
  },

  async complete(session: EnrollmentSessionInfo): Promise<void> {
    await post("complete", {}, session);
  },
};

export type EnrollService = typeof enrollService;
