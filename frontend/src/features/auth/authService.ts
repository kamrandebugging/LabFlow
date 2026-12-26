/**
 * Auth service for LabFlow API calls per Doc 07 §5 and Doc 08 §4.
 * Endpoints:
 * - POST /api/v1/auth/login
 * - POST /api/v1/auth/totp/verify
 * - POST /api/v1/auth/logout
 */
import type {
  AuthService,
  LoginCredentials,
  LoginResult,
  LoginSuccessSession,
  TotpVerifyPayload,
} from "./types";
import { TENANT_SUSPENDED } from "../../lib/apiClient";

const API_BASE_URL = "/api/v1";

/** Throws the throttle, outage or lab suspension behind a failed response. */
async function throwIfBlocked(response: Response): Promise<void> {
  if (response.status === 403) {
    let code = "";
    try {
      const body = await response.clone().json();
      code = String(body?.error?.code ?? "");
    } catch {
      // Not a refusal this app knows: the caller shows its own message.
    }
    if (code === TENANT_SUSPENDED) throw new Error("TENANT_SUSPENDED");
  }
  if (response.status === 429) {
    const retryAfter = response.headers?.get("Retry-After") ?? "";
    let code = "";
    try {
      const body = await response.json();
      code = String(body?.error?.code ?? "");
    } catch {
      // A throttle without a JSON body is still a throttle.
    }
    const tag = code === "account_locked" ? "ACCOUNT_LOCKED" : "RATE_LIMITED";
    throw new Error(`${tag}:${retryAfter}`);
  }
  if (response.status >= 500) {
    throw new Error("SERVICE_UNAVAILABLE");
  }
}

export const defaultAuthService: AuthService = {
  async login(credentials: LoginCredentials): Promise<LoginResult> {
    const response = await fetch(`${API_BASE_URL}/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include", // sends/receives httpOnly refresh / challenge cookies
      body: JSON.stringify(credentials),
    });

    if (!response.ok) {
      await throwIfBlocked(response);
      throw new Error("401 invalid_credentials");
    }

    const data = await response.json();
    if (data.totp_required) {
      // The challenge itself stays in an httpOnly cookie.
      return {
        totpRequired: true,
        email: credentials.email.trim().toLowerCase(),
      };
    }

    const session: LoginSuccessSession = {
      access: data.access,
      expires_in: data.expires_in,
      user: data.user,
    };
    if (data.totp_enrollment_required !== undefined) {
      session.totp_enrollment_required = Boolean(data.totp_enrollment_required);
    }

    return {
      totpRequired: false,
      ...(data.totp_enrollment_required
        ? { totpEnrollmentRequired: true }
        : {}),
      session,
    };
  },

  async verifyTotp(payload: TotpVerifyPayload): Promise<LoginSuccessSession> {
    const body = {
      code: payload.code,
      is_backup_code: payload.isBackupCode ?? false,
    };

    const response = await fetch(`${API_BASE_URL}/auth/totp/verify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      await throwIfBlocked(response);
      let code = "";
      try {
        const errorBody = await response.json();
        code = String(errorBody?.error?.code ?? "");
      } catch {
        // Fall through to the generic failure.
      }
      if (code === "totp_challenge_expired") {
        throw new Error("CHALLENGE_EXPIRED");
      }
      throw new Error("401 invalid_code");
    }

    const data = await response.json();
    return {
      access: data.access,
      expires_in: data.expires_in,
      user: data.user,
    };
  },

  async logout(): Promise<void> {
    await fetch(`${API_BASE_URL}/auth/logout`, {
      method: "POST",
      credentials: "include",
    });
  },
};
