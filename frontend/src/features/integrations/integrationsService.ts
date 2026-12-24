/**
 * Connected Services API client (Admin Foundation, Screen 5).
 * GET /api/v1/integrations, /catalog, /health; Owner-only connect/status/test.
 */

import { sessionFetch } from "../../lib/apiClient";
import { useAuthStore } from "../auth/authStore";

export interface ConnectedService {
  service_key: string;
  status: "on" | "limited" | "off";
  region: string;
  cost_per_unit_pkr: string | null;
  cost_unit: string;
  credentials_configured: boolean;
  credentials_masked: string;
  calls_today: number | null;
  cost_today: string | null;
  median_latency_ms: number | null;
  uptime: number | null;
}

export interface CatalogService {
  service_key: string;
  available: boolean;
  region: string;
  cost_per_unit_pkr: string | null;
  cost_unit: string;
  credential_fields: { name: string; required: boolean; secret: boolean }[];
}

export interface IntegrationHealth {
  state: "none" | "on" | "limited" | "off";
  connected: number;
  troubled: { service_key: string; status: string }[];
}

export class IntegrationsApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code = "integrations_error", status = 400) {
    super(message);
    this.name = "IntegrationsApiError";
    this.code = code;
    this.status = status;
  }
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  const token = useAuthStore.getState().accessToken;
  const h: Record<string, string> = {
    "Content-Type": "application/json",
    ...extra,
  };
  if (token) h["Authorization"] = `Bearer ${token}`;
  return h;
}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let code = "error";
    let message = `Server error (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error && typeof data.error === "object") {
        code = data.error.code || code;
        message = data.error.message || message;
      }
    } catch {
      /* non-JSON */
    }
    throw new IntegrationsApiError(message, code, res.status);
  }
  return res.json() as Promise<T>;
}

export const integrationsService = {
  async list(): Promise<ConnectedService[]> {
    const d = await handle<{ results: ConnectedService[] }>(
      await sessionFetch("/api/v1/integrations", { headers: headers() }),
    );
    return d.results;
  },

  async catalog(): Promise<CatalogService[]> {
    const d = await handle<{ results: CatalogService[] }>(
      await sessionFetch("/api/v1/integrations/catalog", {
        headers: headers(),
      }),
    );
    return d.results;
  },

  async health(): Promise<IntegrationHealth> {
    return handle<IntegrationHealth>(
      await sessionFetch("/api/v1/integrations/health", { headers: headers() }),
    );
  },

  async connect(
    serviceKey: string,
    credentials: Record<string, string>,
    dryRun = false,
  ): Promise<{
    integration?: ConnectedService;
    test: { ok: boolean; latency_ms: number | null };
  }> {
    return handle(
      await sessionFetch(`/api/v1/integrations/${serviceKey}/connect`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ credentials, dry_run: dryRun }),
      }),
    );
  },

  async setStatus(
    serviceKey: string,
    status: "on" | "limited" | "off",
  ): Promise<ConnectedService> {
    const d = await handle<{ integration: ConnectedService }>(
      await sessionFetch(`/api/v1/integrations/${serviceKey}`, {
        method: "PATCH",
        headers: headers(),
        body: JSON.stringify({ status }),
      }),
    );
    return d.integration;
  },

  async test(
    serviceKey: string,
  ): Promise<{ ok: boolean; latency_ms: number | null; error: string | null }> {
    // A failing test returns 422; surface the structured body, not a throw.
    const res = await sessionFetch(`/api/v1/integrations/${serviceKey}/test`, {
      method: "POST",
      headers: headers(),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok)
      return data as {
        ok: boolean;
        latency_ms: number | null;
        error: string | null;
      };
    // 422 problem: build the same shape from the error payload.
    return {
      ok: false,
      latency_ms: data?.error?.details?.latency_ms ?? null,
      error: data?.error?.message ?? null,
    };
  },
};
