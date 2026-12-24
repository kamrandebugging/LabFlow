/**
 * Support API service (Help > Contact us + What's new).
 * Tenant-scoped endpoints added by the Admin Foundation prompt:
 * GET/POST /api/v1/support/tickets, GET /api/v1/support/tickets/<id>,
 * GET /api/v1/support/changelog.
 */

import { sessionFetch } from "../../lib/apiClient";
import { useAuthStore } from "../auth/authStore";

export interface SupportTicketSummary {
  id: string;
  subject: string;
  topic: string;
  status: "open" | "in_progress" | "resolved";
  has_reply: boolean;
  replied_at: string | null;
  created_at: string;
  updated_at: string;
  created_by: { id: string; display_name: string; role: string };
}

export interface SupportTicketDetail extends SupportTicketSummary {
  message: string;
  reply: string | null;
}

export interface ChangelogItem {
  id: string;
  version: string;
  date: string;
  title_key: string;
  body_key: string;
  badge: "new" | "improved" | "faster";
  roles: string[];
  try_it_route: string;
}

export class SupportApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code = "support_error", status = 400) {
    super(message);
    this.name = "SupportApiError";
    this.code = code;
    this.status = status;
  }
}

function headers(): Record<string, string> {
  const token = useAuthStore.getState().accessToken;
  const h: Record<string, string> = { "Content-Type": "application/json" };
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
      } else if (data?.detail) {
        message = data.detail;
      }
    } catch {
      /* non-JSON */
    }
    throw new SupportApiError(message, code, res.status);
  }
  return res.json() as Promise<T>;
}

export const supportService = {
  async listTickets(): Promise<SupportTicketSummary[]> {
    const data = await handle<{ results: SupportTicketSummary[] }>(
      await sessionFetch("/api/v1/support/tickets", { headers: headers() }),
    );
    return data.results;
  },

  async createTicket(payload: {
    subject: string;
    topic: string;
    message: string;
  }): Promise<SupportTicketDetail> {
    const data = await handle<{ ticket: SupportTicketDetail }>(
      await sessionFetch("/api/v1/support/tickets", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(payload),
      }),
    );
    return data.ticket;
  },

  async getTicket(id: string): Promise<SupportTicketDetail> {
    const data = await handle<{ ticket: SupportTicketDetail }>(
      await sessionFetch(`/api/v1/support/tickets/${id}`, {
        headers: headers(),
      }),
    );
    return data.ticket;
  },

  async changelog(): Promise<ChangelogItem[]> {
    const data = await handle<{ results: ChangelogItem[] }>(
      await sessionFetch("/api/v1/support/changelog", { headers: headers() }),
    );
    return data.results;
  },
};
