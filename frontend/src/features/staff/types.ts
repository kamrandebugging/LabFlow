/**
 * Staff CRUD types — mirror the Owner-only `/api/v1/staff` contract exactly.
 * No credential material is ever part of these shapes (S11).
 */

export type StaffRole = "manager" | "reception" | "technician" | "pathologist";

export interface StaffBranchRef {
  id: string;
  code: string;
  name: string;
}

export interface StaffRow {
  id: string;
  display_name: string;
  email: string;
  role: StaffRole | "owner";
  role_label: string;
  is_owner: boolean;
  branch: StaffBranchRef | null;
  status: "active" | "deactivated";
  is_active: boolean;
  totp_status: "enabled" | "disabled";
  totp_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface StaffAuditRow {
  id: string;
  action: string;
  actor_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  at: string | null;
}

export interface StaffDetail extends StaffRow {
  created_by: string | null;
  audit_history: StaffAuditRow[];
}

export interface StaffEnabledRole {
  role: StaffRole;
  label: string;
}

export interface StaffListResponse {
  owner: StaffRow | null;
  results: StaffRow[];
  next_cursor: string | null;
  staff_count: number;
  plan_staff_limit: number | null;
  enabled_roles: StaffEnabledRole[];
  branches: StaffBranchRef[];
}

export interface CreateStaffInput {
  display_name: string;
  email: string;
  role: StaffRole;
  branch_id: string | null;
  enrollment_delivery: EnrollmentDelivery;
}

export interface UpdateStaffInput {
  display_name?: string;
  role?: StaffRole;
  branch_id?: string | null;
}

export type EnrollmentDelivery = "code" | "link";

/** What creating a person or resetting their password hands the issuer. */
export interface StaffIssueResponse {
  staff: StaffRow;
  /** Present for a typed code only, and only in this one response. */
  enrollment_code?: string;
  enrollment_kind: EnrollmentDelivery;
  /** Links only. */
  delivery_status?: "queued" | "sent" | "failed";
  activation_pending?: boolean;
  expires_at: string;
  /** Reset only: the account has no attempts left until it is revoked. */
  enrollment_locked?: boolean;
}

/** An open setup code or link, as the issuer sees it. Never the secret. */
export interface PendingEnrollment {
  staff_user_id: string;
  kind: EnrollmentDelivery;
  /** Null for a typed code. */
  delivery_status: string | null;
  expires_at: string;
  expired: boolean;
  locked: boolean;
  created_at: string;
}

export interface StaffTodayCounts {
  decisions_today?: number;
  invoices_today?: number;
  samples_today?: number;
}

export interface StaffTodayStatsResponse {
  staff: Record<string, StaffTodayCounts>;
  lab_totals: {
    decisions: number;
    invoices: number;
    samples: number;
  };
  /** G-73: real session-registry presence; absent when no live session. */
  presence?: Record<string, "online" | "away">;
}

export interface StaffRoleMatrixResponse {
  roles: Array<{ key: StaffRole | "owner"; label: string }>;
  permissions: Array<{
    key: string;
    roles: Record<string, boolean>;
  }>;
}
