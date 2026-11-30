/**
 * Patient API service for LabFlow per Doc 03 §5.1, §6.2 and Doc 04 §8.5.
 */

import { apiRequest, ApiError } from "../../lib/apiClient";
import type {
  DuplicateWarningError,
  PatientCreateInput,
  PatientDetail,
  PatientHistoryResponse,
  PatientSummary,
  PatientUpdateInput,
} from "./types";

export class DuplicatePatientError extends Error {
  candidates: DuplicateWarningError["candidates"];

  constructor(data: DuplicateWarningError) {
    super(data.message || "Possible duplicate patient detected.");
    this.name = "DuplicatePatientError";
    this.candidates = data.candidates || [];
  }
}

export const patientService = {
  async listPatients(
    params: { q?: string; branchId?: string; signal?: AbortSignal } = {},
  ): Promise<PatientSummary[]> {
    const data = await apiRequest<
      PatientSummary[] | { results: PatientSummary[] }
    >("/patients", {
      query: {
        q: params.q,
        branch_id: params.branchId,
      },
      signal: params.signal,
    });

    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.results)) return data.results;
    return [];
  },

  async getPatient(id: string): Promise<PatientDetail> {
    try {
      return await apiRequest<PatientDetail>(`/patients/${id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        throw new Error(`Patient not found or inaccessible (${err.status})`);
      }
      throw err;
    }
  },

  async getPatientHistory(id: string): Promise<PatientHistoryResponse> {
    return apiRequest<PatientHistoryResponse>(`/patients/${id}/history`);
  },

  async createPatient(input: PatientCreateInput): Promise<PatientSummary> {
    try {
      return await apiRequest<PatientSummary>("/patients", {
        method: "POST",
        body: {
          name: input.name,
          phone: input.phone,
          sex: input.sex,
          date_of_birth: input.date_of_birth || null,
          branch_id: input.branch_id,
          referral_partner_id: input.referral_partner_id || null,
          // These two were declared on PatientCreateInput and collected by the
          // form, but were silently dropped here — so a consent ticked at
          // registration never reached the API and the record drawer always
          // showed "No Consent on File".
          whatsapp_number: input.whatsapp_number || undefined,
          consent_reports: input.consent_reports ?? false,
          confirm_duplicate: input.confirm_duplicate ?? false,
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const errorData = (err.problem?.error || err.problem) as unknown as
          DuplicateWarningError | undefined;
        if (errorData?.code === "possible_duplicate") {
          throw new DuplicatePatientError(errorData);
        }
      }
      if (err instanceof ApiError && err.status === 422) {
        // Surface the server's per-field details instead of the generic
        // "Invalid patient payload." message.
        const problem = err.problem as
          { error?: { details?: Record<string, unknown> } } | null | undefined;
        const details = problem?.error?.details;
        if (details && typeof details === "object") {
          const parts = Object.entries(details).map(([field, value]) => {
            const msg = Array.isArray(value)
              ? value.map(String).join(" ")
              : String(value);
            return `${field.replace(/_/g, " ")}: ${msg}`;
          });
          if (parts.length) {
            const message = `Registration rejected — ${parts.join("; ")}`;
            const error = new Error(message);
            // Carry the crafted message so the form can surface it; plain
            // Error.message alone is dropped by the screen's error mapping.
            (error as Error & { userMessage?: string }).userMessage = message;
            throw error;
          }
        }
      }
      throw err;
    }
  },

  async updatePatient(
    id: string,
    input: PatientUpdateInput,
    version?: string,
  ): Promise<PatientDetail> {
    const headers: Record<string, string> = {};
    if (version !== undefined && version !== "") {
      headers["If-Match"] = `"${version}"`;
    }

    try {
      return await apiRequest<PatientDetail>(`/patients/${id}`, {
        method: "PATCH",
        headers,
        body: input,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        const error = new Error(err.message || `Update failed (${err.status})`);
        (error as Error & { code?: string; status?: number }).code =
          err.code ?? undefined;
        (error as Error & { code?: string; status?: number }).status =
          err.status;
        throw error;
      }
      throw err;
    }
  },

  async deletePatient(id: string): Promise<void> {
    try {
      await apiRequest<void>(`/patients/${id}`, {
        method: "DELETE",
      });
    } catch (err) {
      if (err instanceof ApiError) {
        throw new Error(`Delete failed (${err.status})`);
      }
      throw err;
    }
  },
};
