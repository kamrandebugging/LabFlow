/**
 * Platform dashboard data access — all reads/writes for the Phase 1 screens.
 * Every call rides on the shared api client with the platform session.
 */

import { apiRequest } from "../../lib/apiClient";
import type {
  AccessControlData,
  AccessControlPayload,
  AuditListResponse,
  DemoRequestItem,
  DemoRequestListResponse,
  MarkPaidPayload,
  OverviewMetrics,
  PlatformHealthResponse,
  PlatformSettingsResponse,
  ProvisionTenantPayload,
  ProvisionTenantResult,
  SettingsUpdate,
  SubscriptionBillingCycle,
  SubscriptionDetailData,
  SubscriptionDetailResponse,
  SubscriptionListResponse,
  TenantDetail,
  TenantListParams,
  TenantListResponse,
  TenantPlan,
  UsersListResponse,
} from "./types";

export const platformService = {
  getOverview(): Promise<OverviewMetrics> {
    return apiRequest<OverviewMetrics>("/platform/metrics/overview", {
      session: "platform",
    });
  },

  listTenants(params: TenantListParams): Promise<TenantListResponse> {
    return apiRequest<TenantListResponse>("/platform/tenants", {
      session: "platform",
      query: {
        q: params.q,
        status: params.status,
        cursor: params.cursor,
        limit: params.limit,
      },
    });
  },

  getTenant(id: string): Promise<TenantDetail> {
    return apiRequest<TenantDetail>(`/platform/tenants/${id}`, {
      session: "platform",
    });
  },

  getTenantAudit(id: string): Promise<AuditListResponse> {
    // D2: the audit endpoint rejects unknown filters such as `limit` with a
    // 422, so only contract-defined parameters are sent.
    return apiRequest<AuditListResponse>("/platform/audit", {
      session: "platform",
      query: { entity_type: "tenant", tenant_id: id },
    });
  },

  listPlans(): Promise<{ plans: TenantPlan[] }> {
    return apiRequest<{ plans: TenantPlan[] }>("/platform/plans", {
      session: "platform",
    });
  },

  provisionTenant(
    payload: ProvisionTenantPayload,
  ): Promise<ProvisionTenantResult> {
    return apiRequest<ProvisionTenantResult>("/platform/tenants", {
      method: "POST",
      session: "platform",
      body: payload,
    });
  },

  suspendTenant(
    id: string,
    reason: string,
    totpCode: string,
  ): Promise<TenantDetail> {
    return apiRequest<TenantDetail>(`/platform/tenants/${id}/suspend`, {
      method: "POST",
      session: "platform",
      headers: { "X-Platform-TOTP": totpCode },
      body: { reason },
    });
  },

  reactivateTenant(id: string, totpCode: string): Promise<TenantDetail> {
    return apiRequest<TenantDetail>(`/platform/tenants/${id}/reactivate`, {
      method: "POST",
      session: "platform",
      headers: { "X-Platform-TOTP": totpCode },
      body: {},
    });
  },

  offboardTenant(id: string, totpCode: string): Promise<TenantDetail> {
    return apiRequest<TenantDetail>(`/platform/tenants/${id}/offboard`, {
      method: "POST",
      session: "platform",
      headers: { "X-Platform-TOTP": totpCode },
      body: {},
    });
  },

  /**
   * Deletes the lab for good. `waiveReason` skips what is left of the 30-day
   * wait and is kept in the audit log.
   */
  completeOffboarding(
    id: string,
    waiveReason: string | null,
    totpCode: string,
  ): Promise<{ id: string; status: string }> {
    return apiRequest<{ id: string; status: string }>(
      `/platform/tenants/${id}/complete-offboarding`,
      {
        method: "POST",
        session: "platform",
        headers: { "X-Platform-TOTP": totpCode },
        body: {
          confirm_schema_drop: true,
          ...(waiveReason
            ? { waive_grace: true, waive_reason: waiveReason }
            : {}),
        },
      },
    );
  },

  retryProvisioning(id: string): Promise<TenantDetail> {
    return apiRequest<TenantDetail>(
      `/platform/tenants/${id}/retry-provisioning`,
      {
        method: "POST",
        session: "platform",
        body: {},
      },
    );
  },

  resendActivation(id: string): Promise<{ detail?: string }> {
    return apiRequest<{ detail?: string }>(
      `/platform/tenants/${id}/resend-activation`,
      { method: "POST", session: "platform", body: {} },
    );
  },

  /**
   * Emails the Owner a one-time set-up link and disables their current
   * password. No credential comes back.
   */
  sendOwnerSetupLink(
    id: string,
    totpCode: string,
  ): Promise<{ expires_at: string; email_sent: boolean }> {
    return apiRequest<{ expires_at: string; email_sent: boolean }>(
      `/platform/tenants/${id}/owner/enrollment-link`,
      {
        method: "POST",
        session: "platform",
        headers: { "X-Platform-TOTP": totpCode },
        body: {},
      },
    );
  },

  resetOwnerTotp(
    id: string,
    totpCode: string,
  ): Promise<{ totp_enabled: boolean }> {
    return apiRequest<{ totp_enabled: boolean }>(
      `/platform/tenants/${id}/owner/reset-2fa`,
      {
        method: "POST",
        session: "platform",
        headers: { "X-Platform-TOTP": totpCode },
        body: {},
      },
    );
  },

  /* =======================================================================
   * Phase 2 Methods
   * ======================================================================= */

  listSubscriptions(params?: {
    status?: string;
    cycle?: SubscriptionBillingCycle;
    plan_id?: string;
    q?: string;
  }): Promise<SubscriptionListResponse> {
    return apiRequest<SubscriptionListResponse>("/platform/subscriptions", {
      session: "platform",
      query: params,
    });
  },

  async getSubscription(id: string): Promise<SubscriptionDetailResponse> {
    // The detail endpoint returns one flat object: { id, tenant, plan,
    // billing_cycle, status, ..., payments }. Available plans come from the
    // plan catalogue, never from the detail payload.
    const detail = await apiRequest<SubscriptionDetailData>(
      `/platform/subscriptions/${id}`,
      { session: "platform" },
    );
    // A plan-catalogue failure must not hide the subscription itself.
    let plans: TenantPlan[] = [];
    try {
      const catalogue = await apiRequest<{ plans: TenantPlan[] }>(
        "/platform/plans",
        { session: "platform", query: { include_inactive: "true" } },
      );
      plans = catalogue.plans ?? [];
    } catch {
      plans = [];
    }
    return { ...detail, available_plans: plans };
  },

  markSubscriptionPaid(
    id: string,
    payload: MarkPaidPayload,
    totpCode: string,
  ): Promise<{ detail: string; payment_id: string; next_due: string | null }> {
    return apiRequest<{
      detail: string;
      payment_id: string;
      next_due: string | null;
    }>(`/platform/subscriptions/${id}/mark-paid`, {
      method: "POST",
      session: "platform",
      headers: { "X-Platform-TOTP": totpCode },
      body: payload,
    });
  },

  changeSubscriptionPlan(
    id: string,
    planId: string,
    billingCycle: SubscriptionBillingCycle,
    totpCode: string,
  ): Promise<{ ok: boolean; plan_name: string; next_due: string | null }> {
    return apiRequest<{
      ok: boolean;
      plan_name: string;
      next_due: string | null;
    }>(`/platform/subscriptions/${id}/change-plan`, {
      method: "POST",
      session: "platform",
      headers: { "X-Platform-TOTP": totpCode },
      body: { plan_id: planId, billing_cycle: billingCycle },
    });
  },

  getAccessControl(tenantId: string): Promise<AccessControlData> {
    return apiRequest<AccessControlData>(`/platform/access/${tenantId}`, {
      session: "platform",
    });
  },

  updateAccessControl(
    tenantId: string,
    payload: AccessControlPayload,
    totpCode: string,
  ): Promise<AccessControlData> {
    return apiRequest<AccessControlData>(`/platform/access/${tenantId}`, {
      method: "PUT",
      session: "platform",
      headers: { "X-Platform-TOTP": totpCode },
      body: payload,
    });
  },

  listUsers(q?: string): Promise<UsersListResponse> {
    return apiRequest<UsersListResponse>("/platform/users", {
      session: "platform",
      query: { q },
    });
  },

  invitePlatformUser(
    email: string,
    role: string,
    totpCode: string,
  ): Promise<{ detail: string; invitation: unknown }> {
    return apiRequest<{ detail: string; invitation: unknown }>(
      "/platform/users/invite",
      {
        method: "POST",
        session: "platform",
        headers: { "X-Platform-TOTP": totpCode },
        body: { email, role },
      },
    );
  },

  disablePlatformUser(
    id: string,
    totpCode: string,
  ): Promise<{ detail: string; is_active: boolean }> {
    return apiRequest<{ detail: string; is_active: boolean }>(
      `/platform/users/${id}/disable`,
      {
        method: "POST",
        session: "platform",
        headers: { "X-Platform-TOTP": totpCode },
        body: {},
      },
    );
  },

  listDemoRequests(
    status?: string,
    q?: string,
  ): Promise<DemoRequestListResponse> {
    return apiRequest<DemoRequestListResponse>("/platform/demo-requests", {
      session: "platform",
      query: { status, q },
    });
  },

  getDemoRequest(id: string): Promise<DemoRequestItem> {
    return apiRequest<DemoRequestItem>(`/platform/demo-requests/${id}`, {
      session: "platform",
    });
  },

  updateDemoRequest(
    id: string,
    payload: { status?: string; notes?: string },
    totpCode?: string,
  ): Promise<DemoRequestItem> {
    return apiRequest<DemoRequestItem>(`/platform/demo-requests/${id}`, {
      method: "PATCH",
      session: "platform",
      headers: totpCode ? { "X-Platform-TOTP": totpCode } : undefined,
      body: payload,
    });
  },

  convertDemoRequest(
    id: string,
    tenantId: string,
    totpCode: string,
  ): Promise<DemoRequestItem> {
    return apiRequest<DemoRequestItem>(
      `/platform/demo-requests/${id}/convert`,
      {
        method: "POST",
        session: "platform",
        headers: { "X-Platform-TOTP": totpCode },
        body: { tenant_id: tenantId },
      },
    );
  },

  getHealth(): Promise<PlatformHealthResponse> {
    return apiRequest<PlatformHealthResponse>("/platform/health", {
      session: "platform",
    });
  },

  retryFailure(
    id: string,
    totpCode?: string,
  ): Promise<{ detail: string; failure_id: string }> {
    return apiRequest<{ detail: string; failure_id: string }>(
      `/platform/health/failures/${id}/retry`,
      {
        method: "POST",
        session: "platform",
        headers: totpCode ? { "X-Platform-TOTP": totpCode } : undefined,
        body: {},
      },
    );
  },

  getAuditLog(params?: {
    action?: string;
    tenant_id?: string;
    entity_type?: string;
    /** A plain date is that whole day in Pakistan. */
    start_date?: string;
    end_date?: string;
    cursor?: string;
  }): Promise<AuditListResponse> {
    return apiRequest<AuditListResponse>("/platform/audit", {
      session: "platform",
      query: params,
    });
  },

  getSettings(): Promise<PlatformSettingsResponse> {
    return apiRequest<PlatformSettingsResponse>("/platform/settings", {
      session: "platform",
    });
  },

  updateSettings(
    payload: SettingsUpdate,
    totpCode: string,
  ): Promise<PlatformSettingsResponse> {
    return apiRequest<PlatformSettingsResponse>("/platform/settings", {
      method: "PUT",
      session: "platform",
      headers: { "X-Platform-TOTP": totpCode },
      body: payload,
    });
  },
};
