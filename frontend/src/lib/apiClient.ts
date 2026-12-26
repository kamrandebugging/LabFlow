/**
 * Shared API client — the single fetch wrapper for the app.
 *
 * Responsibilities:
 * - prefix every call with /api/v1
 * - attach the bearer token of the requested session family
 * - parse RFC 9457 Problem+JSON into a typed error
 * - on 401, refresh the session exactly once (single-flight) and retry once
 */

import { getSession, type SessionKind } from "./sessionBridge";
import { askStepUpCode, STEP_UP_REQUIRED } from "./stepUp";
import { errorKeyForCode, errorKeyForStatus } from "./errors";

const API_PREFIX = "/api/v1";

/** Every request of a suspended lab gets this 403, whoever sends it. */
export const TENANT_SUSPENDED = "tenant_suspended";

/**
 * Onboarding-incomplete 403 codes the backend can raise on any route outside
 * its own onboarding baseline (apps/accounts/authentication.py). A session
 * whose access token predates the rule, or that outlives a TOTP reset,
 * never learns this from login or /auth/refresh — only from hitting it here.
 */
const ONBOARDING_REASONS = new Set([
  "password_change_required",
  "totp_enrollment_required",
]);

/** Null unless `code` is one of the 403 codes the onboarding gate reacts to. */
export function onboardingReasonForCode(
  code: string | null | undefined,
): string | null {
  return code && ONBOARDING_REASONS.has(code) ? code : null;
}

export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  code?: string;
  error?:
    | {
        code?: string;
        message?: string;
        [key: string]: unknown;
      }
    | string;
  errors?: Record<string, string[] | string>;
  required?: string;
  [key: string]: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly problem: ProblemDetails | null;
  readonly code: string | null;
  /** Safe i18n key for user-facing text; never the server's detail. */
  readonly i18nKey: string;

  constructor(
    status: number,
    problem: ProblemDetails | null,
    fallback: string,
  ) {
    const errObj =
      problem?.error && typeof problem.error === "object"
        ? (problem.error as { code?: string; message?: string })
        : null;
    const errStr = typeof problem?.error === "string" ? problem.error : null;

    const rawMsg =
      errObj?.message ||
      errStr ||
      problem?.detail ||
      problem?.title ||
      (problem?.code && typeof problem.code === "string"
        ? problem.code
        : null) ||
      (problem && typeof problem === "object"
        ? (Object.values(problem).find(
            (v) =>
              typeof v === "string" ||
              (Array.isArray(v) && typeof v[0] === "string"),
          ) as string | string[] | undefined)
        : null) ||
      fallback;
    const resolvedMsg = Array.isArray(rawMsg) ? rawMsg[0] : rawMsg;
    super(String(resolvedMsg || fallback));
    this.name = "ApiError";
    this.status = status;
    this.problem = problem;
    this.code = errObj?.code || problem?.code || errStr || null;
    this.i18nKey = this.code
      ? errorKeyForCode(this.code)
      : errorKeyForStatus(status);
  }
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  headers?: Record<string, string>;
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  session?: SessionKind;
  signal?: AbortSignal;
  /** Skip the automatic refresh-and-retry (used by refresh calls themselves). */
  noRetry?: boolean;
}

const inFlightRefresh: Partial<Record<SessionKind, Promise<string | null>>> =
  {};
const inFlightSilent: Partial<Record<SessionKind, boolean>> = {};

async function refreshOnce(
  kind: SessionKind,
  silent = false,
): Promise<string | null> {
  const existing = inFlightRefresh[kind];
  if (existing) {
    // A non-silent caller (a real 401) must still expire the session even if
    // it joined a silent boot refresh.
    if (!silent && inFlightSilent[kind]) {
      return existing.then((token) => {
        if (!token) getSession(kind)?.onExpired();
        return token;
      });
    }
    return existing;
  }

  const binding = getSession(kind);
  if (!binding) return null;

  const pending = binding
    .refresh()
    .catch(() => null)
    .then((token) => {
      delete inFlightRefresh[kind];
      delete inFlightSilent[kind];
      // A cold start with no refresh cookie is not an expiry: only a refresh
      // failure during an established session may redirect to the login page.
      if (!token && !silent) binding.onExpired();
      return token;
    });

  inFlightRefresh[kind] = pending;
  inFlightSilent[kind] = silent;
  return pending;
}

/**
 * Refresh a session through the same single-flight promise used by the 401
 * retry path, so concurrent callers (boot gate double-mount, parallel 401s)
 * never present the same rotating refresh token twice.
 *
 * `silent` is for the boot gate: a first visit has no refresh cookie, and that
 * must not surface "Your session has expired" before the user ever signed in.
 */
export function refreshSession(
  kind: SessionKind = "staff",
  options: { silent?: boolean } = {},
): Promise<string | null> {
  return refreshOnce(kind, options.silent ?? false);
}

function buildUrl(path: string, query?: RequestOptions["query"]): string {
  const url = path.startsWith("/api/") ? path : `${API_PREFIX}${path}`;
  if (!query) return url;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const search = params.toString();
  return search ? `${url}?${search}` : url;
}

async function parseProblem(
  response: Response,
): Promise<ProblemDetails | null> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === "object") return data as ProblemDetails;
    return null;
  } catch {
    return null;
  }
}

/**
 * `fetch` for a signed-in session, for services that read the response
 * themselves. It attaches the current token and handles what every call needs:
 * - 401: refresh the session once and retry once;
 * - 403 `step_up_required`: ask for a fresh 2FA code and send it again. A wrong
 *   code asks again; cancelling returns the refusal.
 * - 403 `tenant_suspended`: the lab was closed, so the session ends here too.
 */
export async function sessionFetch(
  url: string,
  init: Omit<RequestInit, "headers"> & {
    headers?: Record<string, string>;
  } = {},
  {
    session = "staff",
    noRetry = false,
  }: { session?: SessionKind; noRetry?: boolean } = {},
): Promise<Response> {
  const binding = getSession(session);
  let stepUpCode: string | null = null;

  const send = (token: string | null): Promise<Response> =>
    fetch(url, {
      ...init,
      headers: {
        ...init.headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(stepUpCode ? { "X-StepUp-Token": stepUpCode } : {}),
      },
    });
  const sendWithRefresh = async (): Promise<Response> => {
    const first = await send(binding?.getAccessToken() ?? null);
    if (first.status !== 401 || !binding || noRetry) return first;
    const fresh = await refreshOnce(session);
    return fresh ? send(fresh) : first;
  };

  let response = await sendWithRefresh();
  while (response.status === 403 && session === "staff") {
    const problem = await parseProblem(response.clone());
    const refusal = new ApiError(403, problem, "").code;
    if (refusal === TENANT_SUSPENDED) binding?.onSuspended?.();
    if (refusal !== STEP_UP_REQUIRED) break;
    const code = await askStepUpCode(stepUpCode !== null);
    if (!code) break;
    stepUpCode = code;
    response = await sendWithRefresh();
  }
  return response;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const {
    method = "GET",
    body,
    query,
    session = "staff",
    signal,
    noRetry,
  } = options;

  const binding = getSession(session);
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options.headers || {}),
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const response = await sessionFetch(
    buildUrl(path, query),
    {
      method,
      headers,
      credentials: "include",
      signal,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    { session, noRetry },
  );

  if (response.status === 204) {
    return undefined as T;
  }

  if (!response.ok) {
    const problem = await parseProblem(response);
    const fallback =
      response.status >= 500
        ? `Server error (${response.status})`
        : `Request failed with status ${response.status}.`;
    const apiError = new ApiError(response.status, problem, fallback);
    if (response.status === 403) {
      const reason = onboardingReasonForCode(apiError.code);
      if (reason) binding?.onOnboardingIncomplete?.(reason);
    }
    throw apiError;
  }

  return (await response.json()) as T;
}
