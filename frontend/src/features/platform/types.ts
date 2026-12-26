/**
 * Platform (Super Admin) dashboard types — Master Dashboard Phase 1.
 *
 * Every shape here mirrors a backend payload exactly; nothing is invented on
 * the client. Money is a string with two decimals in PKR.
 */

export type TenantStatus =
  "provisioning" | "provisioning_failed" | "active" | "suspended" | "deleted";

export const TENANT_STATUSES: readonly TenantStatus[] = [
  "active",
  "provisioning",
  "provisioning_failed",
  "suspended",
  "deleted",
];

export interface PlatformUser {
  id: string;
  email: string;
  role: string;
  totp_enabled: boolean;
}

export interface PlatformSession {
  access: string;
  expires_in: number;
  user: PlatformUser;
}

export interface TenantListItem {
  id: string;
  slug: string;
  name: string;
  schema_name?: string;
  status: TenantStatus;
  city?: string;
  province?: string;
  branch_count?: number;
  staff_count?: number;
  plan_name?: string | null;
  plan_price?: string | null;
  plan_status?: string | null;
  billing_cycle?: SubscriptionBillingCycle | null;
  is_demo?: boolean;
  mrr_contribution?: string;
  domain?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TenantListResponse {
  tenants: TenantListItem[];
  next_cursor: string | null;
}

export interface TenantListParams {
  q?: string;
  status?: TenantStatus | "";
  cursor?: string | null;
  limit?: number;
}

export interface TenantDomain {
  domain: string;
  is_primary: boolean;
}

export interface TenantPlan {
  id: string;
  name: string;
  price: string;
  max_branches: number | null;
  max_staff?: number | null;
  is_active: boolean;
}

export interface TenantSubscription {
  id: string;
  plan_id: string;
  status: string;
  started_at: string | null;
  ends_at: string | null;
}

export interface MigrationState {
  schema_exists: boolean;
  /** Null when they could not be counted. */
  applied_migrations: number | null;
  pending_migrations: number | null;
  in_sync: boolean | null;
  latest_applied: {
    app: string;
    name: string;
    applied_at: string | null;
  } | null;
}

export interface ProvisioningState {
  current_step: string | null;
  completed_steps: string[];
  failed_step: string | null;
  error: string | null;
  owner_email: string;
  last_action: string | null;
  last_action_at: string | null;
}

export interface TenantOwnerInfo {
  name: string;
  email: string;
  phone: string;
  whatsapp: string;
}

export interface BillingSummary {
  plan_name: string;
  price: string;
  status: string;
  /** Empty for a lab without a plan. */
  billing_cycle: SubscriptionBillingCycle | "";
  next_due: string | null;
  started_at: string | null;
  ends_at: string | null;
}

export interface TenantDetail extends TenantListItem {
  schema_name: string;
  domains: TenantDomain[];
  owner?: TenantOwnerInfo;
  owner_name?: string;
  owner_email?: string;
  owner_phone?: string;
  subscription: TenantSubscription | null;
  plan: TenantPlan | null;
  branches_used: number;
  branches_limit: number | null;
  staff_seats_limit?: number | null;
  schema_size_bytes: number | null;
  migration_state: MigrationState;
  provisioning: ProvisioningState;
  billing_summary?: BillingSummary;
  /** Null unless the lab is on its way out (Doc 04 §4.3). */
  offboarding?: OffboardingState | null;
  audit_timeline?: AuditEntry[];
}

export interface OffboardingState {
  started_at: string;
  grace_ends_at: string;
  grace_elapsed: boolean;
  export_ready: boolean;
}

export interface AccessModeCensus {
  full: number;
  read_only: number;
  grace: number;
}

export interface OverdueSubscriptionItem {
  subscription_id: string;
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
  plan_name: string;
  amount_pkr: string;
  overdue_since: string;
}

export interface MonthGrowthItem {
  month: string;
  starter: number;
  growth: number;
  scale: number;
  lifetime: number;
  /** Any further plan, or none. */
  other: number;
  total: number;
}

export interface NeedsAttentionItem {
  id: string;
  type: string;
  severity: "high" | "medium" | "low" | string;
  title: string;
  detail: string;
  tenant_id?: string;
  /** Set when the problem is the lab's bill, not the lab. */
  subscription_id?: string | null;
  action: string;
}

export interface OverviewMetrics {
  total_labs: number;
  active_labs: number;
  suspended_labs: number;
  provisioning_labs: number;
  mrr_pkr: string;
  lifetime_revenue_pkr?: string;
  overdue_count: number;
  overdue_subscriptions?: {
    count: number;
    list: OverdueSubscriptionItem[];
  };
  labs_growth_6months: MonthGrowthItem[];
  needs_attention?: NeedsAttentionItem[];
  recent_audits?: AuditEntry[];
  lifetime_sold: number;
  founding_slots_used: number;
  founding_slots_total: number;
  access_mode_census: AccessModeCensus;
  generated_at: string;
}

export interface AuditEntry {
  id: string;
  actor_id: string | null;
  /** Null for LabFlow itself, a visitor, or an operator since removed. */
  actor_email: string | null;
  action: string;
  entity_type?: string;
  entity_id?: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip?: string | null;
  at: string | null;
}

export interface AuditListResponse {
  audit: AuditEntry[];
  /** Asks for the next, older page. */
  next_cursor: string | null;
}

export interface ProvisionTenantPayload {
  name: string;
  slug: string;
  plan_id: string;
  owner_email: string;
  owner_name: string;
  city?: string;
  province?: string;
  phone?: string;
  whatsapp?: string;
  staff_seats?: number | null;
  branch_count?: number;
  /** Extra branches beyond Main Branch, created during provisioning (P-6). */
  branches?: Array<{ name: string; address?: string }>;
  enabled_roles?: string[];
}

export interface ProvisionTenantResult {
  id: string;
  slug: string;
  name: string;
  schema_name: string;
  status: TenantStatus;
  domain: string;
  plan_id: string;
  subscription_id: string;
  owner_email: string;
  owner_name: string;
  created_at: string;
}

/**
 * Slug rules from Doc 04 §5.1, mirrored from `apps.platform.provisioning`.
 * The server stays the authority; this only gives immediate feedback.
 */
export const SLUG_PATTERN = /^[a-z][a-z0-9]{2,29}$/;

export const RESERVED_SLUGS: readonly string[] = [
  "www",
  "api",
  "admin",
  "app",
  "platform",
  "internal",
  "static",
  "media",
  "assets",
  "cdn",
  "n8n",
  "sentry",
  "minio",
  "staging",
  "health",
  "metrics",
  "login",
  "signup",
  "register",
  "account",
  "billing",
  "support",
  "help",
  "mail",
  "smtp",
  "imap",
  "ftp",
  "public",
  "tenant",
  "tenants",
  "system",
  "root",
  "labflow",
  "test",
  "demo",
  "example",
  "null",
];

export function slugProblem(slug: string): string | null {
  if (!slug) return "Slug is required.";
  if (!SLUG_PATTERN.test(slug)) {
    return "3–30 lowercase letters or digits, starting with a letter, no hyphens.";
  }
  if (RESERVED_SLUGS.includes(slug))
    return "This slug is reserved by the platform.";
  return null;
}

/* =========================================================================
 * Phase 2 Types
 * ========================================================================= */

export type SubscriptionBillingCycle = "monthly" | "annual" | "lifetime";
export type SubscriptionStatus =
  "active" | "past_due" | "cancelled" | "expired";

export interface SubscriptionTenantRef {
  id: string;
  name: string;
  slug: string;
  city: string;
  province?: string;
  owner_name?: string;
  owner_email?: string;
  owner_phone?: string;
  status?: string;
}

export interface SubscriptionPlanRef {
  id: string;
  name: string;
  price: string;
  max_branches?: number | null;
  max_staff?: number | null;
}

export interface SubscriptionLastPayment {
  paid_date: string;
  amount: string;
  method: string;
  reference: string;
}

/** The yearly fee of a lifetime licence. */
export interface LifetimeMaintenance {
  amount: string;
  /** Null until the licence itself is paid. */
  next_due: string | null;
  overdue: boolean;
}

/** What a payment is for. */
export type PaymentKind = "plan" | "maintenance";

export interface SubscriptionListItem {
  id: string;
  tenant: SubscriptionTenantRef;
  plan: SubscriptionPlanRef;
  billing_cycle: SubscriptionBillingCycle;
  amount: string;
  status: SubscriptionStatus;
  starts_at: string | null;
  ends_at: string | null;
  next_due: string | null;
  maintenance: LifetimeMaintenance | null;
  last_payment: SubscriptionLastPayment | null;
}

export interface SubscriptionListSummary {
  mrr: string;
  overdue_count: number;
  overdue_amount: string;
  lifetime_sold_count: number;
  lifetime_revenue: string;
  founding_slots_used: number;
  founding_slots_total: number;
}

export interface SubscriptionListResponse {
  subscriptions: SubscriptionListItem[];
  summary: SubscriptionListSummary;
}

export interface SubscriptionPaymentRecord {
  id: string;
  kind: PaymentKind;
  amount: string;
  method: string;
  reference: string;
  notes: string;
  paid_date: string;
  recorded_by_email: string | null;
  created_at: string;
}

export interface SubscriptionDetailData {
  id: string;
  tenant: SubscriptionTenantRef;
  plan: SubscriptionPlanRef;
  billing_cycle: SubscriptionBillingCycle;
  /** One payment on this cycle. */
  amount: string;
  status: SubscriptionStatus;
  starts_at: string | null;
  ends_at: string | null;
  next_due: string | null;
  maintenance: LifetimeMaintenance | null;
  payments: SubscriptionPaymentRecord[];
}

export interface SubscriptionDetailResponse extends SubscriptionDetailData {
  available_plans: TenantPlan[];
}

export interface MarkPaidPayload {
  kind: PaymentKind;
  method: string;
  reference: string;
  amount: string;
  notes?: string;
  paid_date?: string;
}

export interface PlatformRoleRow {
  role: "owner" | "manager" | "reception" | "technician" | "pathologist";
  label: string;
  enabled: boolean;
  immutable: boolean;
  active_staff_count: number;
  updated_by: string | null;
  updated_at: string | null;
}

export interface AccessControlData {
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
  /** Null: the lab has no plan. A null limit on a plan is "no limit". */
  plan_name: string | null;
  max_branches: number | null;
  max_staff: number | null;
  branches_used: number;
  staff_accounts: number;
  staff_limit: number | null;
  enabled_roles: string[];
  roles: PlatformRoleRow[];
  feature_flags: Record<string, boolean>;
}

export interface AccessControlPayload {
  staff_limit?: number | null;
  enabled_roles?: string[];
  feature_flags?: Record<string, boolean>;
}

export interface LabOwnerUserItem {
  id: string;
  owner_name: string;
  owner_email: string;
  owner_phone: string;
  lab_name: string;
  lab_slug: string;
  city: string;
  status: string;
  created_at: string;
  last_login: string | null;
  /** False: the lab has no sign-in records, so "never" would be a guess. */
  last_login_known: boolean;
}

export interface PlatformTeamMember {
  id: string;
  email: string;
  role: string;
  totp_enabled: boolean;
  is_active: boolean;
  created_at: string;
  last_login: string | null;
}

export interface PlatformUserInviteItem {
  id: string;
  email: string;
  role: string;
  status: string;
  created_at: string;
  expires_at: string;
}

export interface UsersListResponse {
  lab_owners: LabOwnerUserItem[];
  platform_team: PlatformTeamMember[];
  invitations: PlatformUserInviteItem[];
}

export type DemoRequestStatus =
  "new" | "contacted" | "demo_done" | "converted" | "lost";

export interface DemoRequestItem {
  id: string;
  lab_name: string;
  contact_person: string;
  whatsapp: string | null;
  message: string;
  status: DemoRequestStatus;
  notes: string;
  requested_at: string;
  converted_tenant: {
    id: string;
    name: string;
    slug: string;
  } | null;
}

export interface DemoRequestSummary {
  new_count: number;
  contacted_count: number;
  demo_done_count: number;
  converted_count: number;
  lost_count: number;
  total_count: number;
}

export interface DemoRequestListResponse {
  requests: DemoRequestItem[];
  summary: DemoRequestSummary;
}

export interface HealthTelemetrySignal {
  status: "operational" | "degraded" | "outage" | "unknown";
  failed_count?: number | null;
  pending_count: number | null;
  avg_render_ms?: number | null;
  active_workers?: number | null;
}

export interface HealthFailureItem {
  id: string;
  type: string;
  lab_name: string;
  error: string;
  occurred_at: string;
  retryable: boolean;
}

export interface HealthSchemaSizeItem {
  schema_name: string;
  name: string;
  size_formatted: string;
  table_count: number;
}

export interface PlatformHealthResponse {
  report_generation: HealthTelemetrySignal;
  deliveries: HealthTelemetrySignal;
  webhooks: HealthTelemetrySignal;
  celery_queue: HealthTelemetrySignal;
  storage_used_pct: number | null;
  database: {
    engine: string;
    status: "operational" | "degraded";
  };
  cache: {
    engine: string;
    status: "operational" | "degraded";
  };
  failures: HealthFailureItem[];
  schema_sizes: HealthSchemaSizeItem[];
}

export interface CommercialTiersConfig {
  starter_price: string;
  growth_price: string;
  scale_price: string;
  lifetime_single_price: string;
  lifetime_multi_price: string;
  annual_maintenance_pct: number;
}

export interface FoundingOfferConfig {
  enabled: boolean;
  slots_used: number;
  slots_total: number;
}

export interface PlatformTogglesConfig {
  new_signups_enabled: boolean;
  maintenance_mode: boolean;
}

export interface PlatformSettingsResponse {
  commercial_tiers: CommercialTiersConfig;
  founding_offer: FoundingOfferConfig;
  platform_toggles: PlatformTogglesConfig;
}

/** One section per save; `slots_used` is counted by the server. */
export type SettingsUpdate =
  | { section: "commercial_tiers"; data: CommercialTiersConfig }
  | {
      section: "founding_offer";
      data: Pick<FoundingOfferConfig, "enabled" | "slots_total">;
    }
  | { section: "platform_toggles"; data: PlatformTogglesConfig };
