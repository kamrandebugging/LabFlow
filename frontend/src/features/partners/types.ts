/**
 * Type definitions for Referral Partners suite (Screens 36–37).
 * Strictly mirrors backend/apps/partners/ models and serializers.
 */

export interface ActiveRuleSummary {
  percent: string;
  effective_from: string;
  scope: "branch_category" | "branch" | "category" | "partner_wide";
  branch_name: string | null;
  test_category: string | null;
}

export interface ReferralPartner {
  id: string;
  slug?: string;
  name: string;
  organisation: string | null;
  phone: string | null;
  email: string | null;
  is_active: boolean;
  referrals_this_month?: number;
  referrals_all_time?: number;
  first_referral_at?: string | null;
  last_payment_at?: string | null;
  total_share_earned_pkr?: string;
  share_percent?: string | null;
  active_rule?: ActiveRuleSummary | null;
  created_at: string;
  updated_at: string;
}

export interface CreatePartnerPayload {
  name: string;
  organisation?: string | null;
  phone?: string | null;
  email?: string | null;
  is_active?: boolean;
}

export interface UpdatePartnerPayload {
  name?: string;
  organisation?: string | null;
  phone?: string | null;
  email?: string | null;
  is_active?: boolean;
}

export interface PartnerSettlementSummary {
  id: string;
  period: string;
  status: string;
  total: string;
  created_at?: string;
}

export interface PartnerDashboardData {
  partner_id: string;
  partner_name: string;
  slug?: string;
  has_email: boolean;
  ytd_earned: string;
  ytd_settled: string;
  /** G-26: only PAID settlements count here. */
  ytd_paid?: string;
  /** Entries inside DRAFT/APPROVED/SENT settlements (not yet paid). */
  in_progress_total?: string;
  pending_total: string;
  late_entries: number;
  last_6_settlements: PartnerSettlementSummary[];
}

export interface RevenueShareRule {
  id: string;
  referral_partner_id: string;
  branch_id: string | null;
  test_category: string | null;
  percent: string;
  effective_from: string;
  effective_to: string | null;
  created_at: string;
}

export interface CreateRulePayload {
  branch_id?: string | null;
  test_category?: string | null;
  percent: string;
  effective_from: string;
}

export interface UpdateRulePayload {
  percent?: string;
  effective_from?: string;
}

export interface LedgerSettlementSummary {
  id: string;
  period: string;
  status: string;
}

export interface ShareLedgerEntry {
  id: string;
  payment_id: string;
  invoice_number?: string | null;
  referral_partner_id: string;
  referral_partner_name: string;
  rule_id: string | null;
  rule_percent: string | null;
  amount: string;
  percent_applied: string;
  basis_amount: string;
  period: string;
  created_at: string;
  settlement: LedgerSettlementSummary | null;
}

export interface ShareLedgerResponse {
  results: ShareLedgerEntry[];
  next_cursor: string | null;
  totals: {
    count: number;
    amount: string;
  };
}

export type SettlementStatus =
  "DRAFT" | "APPROVED" | "SENT" | "PAID" | "CANCELLED";

export interface SettlementLine {
  id: string;
  share_ledger_entry_id: string;
  amount: string;
  entry_period: string;
  entry_date?: string | null;
  invoice_number?: string | null;
  basis_amount?: string | null;
  percent_applied?: string | null;
}

/** What roles other than the Owner may know about a partner. */
export interface PartnerName {
  id: string;
  name: string;
}

export interface Settlement {
  id: string;
  referral_partner_id: string;
  referral_partner_name: string;
  period: string;
  status: SettlementStatus;
  total: string;
  statement_pdf_key: string | null;
  approved_by: string | null;
  approved_at: string | null;
  version: string;
  created_at: string;
  updated_at: string;
  lines?: SettlementLine[];
}

export interface SettlementListResponse {
  results: Settlement[];
  next_cursor: string | null;
}

export interface SettlementExceptionsData {
  drafts_awaiting_approval: number;
  drafts_older_than_7_days: number;
  failed_deliveries: number;
}

export type SettlementsAnalyticsMetric =
  "loaded" | "pending" | "paid" | "outstanding";

export interface SettlementMonthRow {
  period: string;
  label: string;
  partners: number;
  batches: number;
  loaded: string;
  pending: string;
  approved: string;
  paid: string;
  outstanding: string;
}

export interface SettlementsAnalyticsResponse {
  metric: SettlementsAnalyticsMetric;
  months: number;
  series: Array<{ period: string; label: string; value: number }>;
  previous_series: Array<{ period: string; label: string; value: number }>;
  total: string;
  previous_total: string;
  delta_pct: number | null;
  best_month: { period: string; label: string; value: string } | null;
  hardest_month: { period: string; label: string; value: string } | null;
  by_month: SettlementMonthRow[];
  next_draft_at: string;
}

export interface SettlementDraftResponse {
  period: string;
  drafted: number;
  already_drafted: number;
  no_entries: number;
  settlement_ids: string[];
}
