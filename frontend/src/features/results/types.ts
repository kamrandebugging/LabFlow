/**
 * TypeScript types for Results Management Suite (Screens 21–25).
 * Mirrors backend models and serializers in apps/results/.
 */

export type ResultFlag =
  | "normal"
  | "low"
  | "high"
  | "critical"
  | "critical_low"
  | "critical_high"
  | "abnormal";
export type ResultStatus =
  "entered" | "approved" | "rejected" | "withdrawn" | "amended";
export type ApprovalDecision = "approved" | "rejected";

export interface ReferenceRangeSummary {
  low: number | null;
  high: number | null;
  unit: string;
  critical_low?: number | null;
  critical_high?: number | null;
  textual_display?: string;
}

export interface ResultRowInput {
  test_id: string;
  value: string;
  unit?: string;
}

export interface BatchResultEntryInput {
  results: ResultRowInput[];
}

export interface EnteredResultItem {
  id: string;
  test_id: string;
  test_name?: string;
  test_code?: string;
  value: string;
  unit?: string;
  flag: ResultFlag;
  qualifier?: string;
  needs_review?: boolean;
  status: ResultStatus;
  matched_range?: string;
  entered_by?: string;
  entered_at?: string;
}

export interface BatchResultEntryResponse {
  sample_id: string;
  sample_status: string;
  results: EnteredResultItem[];
}

export interface ResultApprovalInput {
  decision: ApprovalDecision;
  note?: string;
  range_override?: boolean;
  /** D8: reviewer confirms reference range + critical thresholds review. */
  attestation?: boolean;
}

export interface ResultApprovalResponse {
  id: string;
  status: ResultStatus;
  decision: ApprovalDecision;
  note: string | null;
  range_override: boolean;
  range_attestation?: boolean;
  attested_at?: string | null;
  approved_by: string;
  sample_ready?: boolean;
  amended_result_id?: string;
  report_version_requested?: boolean;
}

export interface ResultAmendInput {
  value: string;
  unit?: string;
  reason: string;
}

export interface ResultAmendResponse {
  id: string;
  test_id: string;
  value: string;
  unit?: string;
  flag: ResultFlag;
  qualifier?: string;
  needs_review?: boolean;
  status: ResultStatus;
  matched_range?: string;
  entered_by: string;
  supersedes: string;
  amend_reason: string;
}

export interface CriticalNotificationInput {
  notified_name: string;
  notified_at: string;
  read_back: boolean;
}

export interface CriticalNotificationResponse {
  id: string;
  result_id: string;
  notified_name: string;
  notified_at: string;
  read_back: boolean;
  recorded_by: string;
}

export type WorklistStatus =
  "awaiting_receipt" | "pending_entry" | "in_process" | "rejected" | "ready";

// UI Models for Worklist, Approvals, and Details
export interface WorklistItem {
  sample_id: string;
  sample_status?:
    | "collected"
    | "received"
    | "in_process"
    | "ready"
    | "rejected"
    | "cancelled";
  accession_id: string;
  patient_id: string;
  patient_name: string;
  patient_mrn: string;
  branch_id?: string;
  branch_name?: string;
  tests: string[];
  /** Tests with an entered or approved result; absent on older servers. */
  tests_entered?: number | null;
  /** Names of tests the pathologist rejected and nobody has repeated yet. */
  tests_rejected?: string[];
  collected_at: string;
  waiting_time: string;
  status: WorklistStatus;
  priority?: "routine" | "urgent" | "stat";
}

export interface ApprovalQueueItem {
  result_id: string;
  sample_id: string;
  accession_id: string;
  patient_id: string;
  patient_name: string;
  patient_mrn: string;
  test_id: string;
  test_name: string;
  test_code?: string;
  specimen_type?: string;
  value: string;
  unit: string;
  flag: ResultFlag | null;
  is_critical: boolean;
  entered_by_name: string;
  entered_at: string;
  waiting_time: string;
  matched_range?: string;
  /** Corrects an approved result, which stands until this one is approved. */
  is_amendment?: boolean;
}

/** The patient's last approved value for a test, from an earlier sample. */
export interface PreviousResult {
  result_id: string;
  test_id: string;
  value: string;
  unit: string | null;
  flag: ResultFlag | null;
  collected_at: string;
  /** Sent with one result only; null when the two cannot be compared. */
  delta_absolute?: string | null;
  delta_percent?: string | null;
}

export interface ResultDetailRecord {
  id: string;
  sample_id: string;
  accession_id: string;
  patient_id: string;
  patient_name: string;
  patient_mrn: string;
  patient_sex?: string;
  patient_age_years?: number;
  test_id: string;
  test_name: string;
  test_code?: string;
  method?: string;
  specimen_type?: string;
  analyzer?: string;
  value: string;
  unit: string;
  flag: ResultFlag | null;
  is_critical: boolean;
  status: ResultStatus;
  matched_range: string;
  critical_threshold?: string;
  entered_by_name: string;
  entered_at: string;
  approved_by_name?: string;
  approved_at?: string;
  amend_reason?: string;
  supersedes?: string;
  previous_result?: PreviousResult | null;
  audit_history?: Array<{
    version: string;
    action?: string;
    value: string;
    unit?: string;
    status: string;
    timestamp: string;
    actor_name: string;
    note?: string;
    reason?: string;
  }>;
  critical_notification?: {
    notified_name: string;
    notified_at: string;
    read_back: boolean;
    recipient_role?: string;
  };
}
