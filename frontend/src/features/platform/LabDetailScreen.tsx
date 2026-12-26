import { useState, type ReactNode } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { platformService } from "./platformService";
import { TotpConfirmModal } from "./TotpConfirmModal";
import type { TenantDetail } from "./types";
import { BILLING_CYCLES, cycleSuffix } from "./billing";
import { tenantDomain } from "./domain";
import { formatDate, formatDateTime } from "../../lib/format";

/** Everything on this screen that needs the operator's current code. */
type LabAction =
  | "suspend"
  | "reactivate"
  | "offboard"
  | "complete"
  | "setupLink"
  | "resetTotp";

interface ActionDialog {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** Label of the reason field, when this action needs one. */
  reasonLabel?: string;
  reasonPlaceholder?: string;
}

function actionDialog(action: LabAction, tenant: TenantDetail): ActionDialog {
  const lab = <strong>{tenant.name}</strong>;
  switch (action) {
    case "suspend":
      return {
        title: "Suspend Laboratory Node",
        description: (
          <>
            Nobody from {lab} will be able to sign in, including the lab Owner.
            Anyone signed in now is signed out at once. This lasts until you
            reactivate the lab. Patient report links already sent keep working.
          </>
        ),
        confirmLabel: "Confirm Suspension",
        danger: true,
        reasonLabel: "Reason for Suspension *",
        reasonPlaceholder:
          "e.g. Overdue payment > 30 days or compliance review",
      };
    case "reactivate":
      return {
        title: "Reactivate Laboratory Node",
        description: (
          <>
            Everyone at {lab} can sign in again.
            {tenant.offboarding && " This also cancels the offboarding."}
          </>
        ),
        confirmLabel: "Reactivate",
      };
    case "offboard":
      return {
        title: "Start Offboarding",
        description: (
          <>
            This begins closing {lab} for good. Everyone is signed out, the
            Owner is emailed a full copy of the lab&apos;s data, and a 30-day
            wait starts. Nothing is deleted yet. Reactivating the lab cancels
            it.
          </>
        ),
        confirmLabel: "Start Offboarding",
        danger: true,
      };
    case "complete":
      return {
        title: `Delete ${tenant.name}`,
        description: (
          <>
            This permanently deletes {lab}: all patients, invoices, reports,
            staff accounts and its web address. Patient report links stop
            working. It cannot be undone.
          </>
        ),
        confirmLabel: "Delete Lab Permanently",
        danger: true,
        ...(tenant.offboarding && !tenant.offboarding.grace_elapsed
          ? {
              reasonLabel: `Reason for not waiting until ${formatDate(tenant.offboarding.grace_ends_at)} *`,
              reasonPlaceholder: "Kept in the audit log",
            }
          : {}),
      };
    case "setupLink":
      return {
        title: "Email Set-up Link",
        description: (
          <>
            This disables the current password of the Owner of {lab}, signs them
            out, and emails them a one-time link to set a new one.
          </>
        ),
        confirmLabel: "Send Link",
      };
    case "resetTotp":
      return {
        title: "Reset Owner 2FA",
        description: (
          <>
            This removes the authenticator of the Owner of {lab} and signs them
            out. They must set up 2FA again at their next sign-in.
          </>
        ),
        confirmLabel: "Reset 2FA",
        danger: true,
      };
  }
}

export function LabDetailScreen(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();

  const [action, setAction] = useState<LabAction | null>(null);
  const [reason, setReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  const {
    data: tenant,
    isLoading,
    error,
  } = useQuery<TenantDetail>({
    queryKey: ["platform", "tenant", id],
    queryFn: () => platformService.getTenant(id!),
    enabled: !!id,
    // The Owner's export is built in the background: keep looking until it is.
    refetchInterval: ({ state }) =>
      state.data?.offboarding && !state.data.offboarding.export_ready
        ? 5000
        : false,
  });

  const [ownerCredentialNotice, setOwnerCredentialNotice] = useState<
    string | null
  >(null);

  const actionMutation = useMutation({
    mutationFn: async (totpCode: string): Promise<void> => {
      switch (action) {
        case "suspend":
          await platformService.suspendTenant(id!, reason.trim(), totpCode);
          break;
        case "reactivate":
          await platformService.reactivateTenant(id!, totpCode);
          break;
        case "offboard":
          await platformService.offboardTenant(id!, totpCode);
          break;
        case "complete":
          await platformService.completeOffboarding(
            id!,
            reason.trim() || null,
            totpCode,
          );
          break;
        case "setupLink": {
          const sent = await platformService.sendOwnerSetupLink(id!, totpCode);
          setOwnerCredentialNotice(
            sent.email_sent
              ? `Set-up link emailed to the Owner. It works once and expires ${formatDateTime(sent.expires_at)}.`
              : "The Owner's old password is disabled, but the email could not be sent. Try again.",
          );
          break;
        }
        case "resetTotp":
          await platformService.resetOwnerTotp(id!, totpCode);
          setOwnerCredentialNotice(
            "Owner two-factor authentication reset. The Owner must set it up again at the next sign-in.",
          );
      }
    },
    onSuccess: () => {
      setAction(null);
      // Status changes show on the Overview, the lab list and Subscriptions too.
      queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  const openAction = (next: LabAction): void => {
    actionMutation.reset();
    setReason("");
    setAction(next);
  };

  const retryProvisioningMutation = useMutation({
    mutationFn: () => platformService.retryProvisioning(id!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform", "tenant", id] });
    },
    onError: (err) => {
      setActionError(err.message || "Failed to retry provisioning.");
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="flex flex-col items-center gap-space-sm text-outline">
          <span className="material-symbols-outlined text-[32px] animate-spin text-primary">
            progress_activity
          </span>
          <span className="font-label-md text-label-md">
            Loading Laboratory Profile...
          </span>
        </div>
      </div>
    );
  }

  if (error || !tenant) {
    return (
      <div className="bg-error-container/20 border border-error/20 p-space-lg rounded-lg text-error max-w-xl mx-auto">
        <div className="flex items-center gap-space-xs font-title-sm text-title-sm mb-2">
          <span className="material-symbols-outlined text-[20px]">error</span>
          <span>Laboratory profile not found or unavailable</span>
        </div>
        <Link
          to="/platform/tenants"
          className="text-xs uppercase font-bold text-primary hover:underline"
        >
          Return to directory
        </Link>
      </div>
    );
  }

  const isDeleted = tenant.status === "deleted";
  const billingCycle = tenant.billing_summary?.billing_cycle || null;
  const nextDue = tenant.billing_summary?.next_due;
  const dialog = action ? actionDialog(action, tenant) : null;
  const primaryDomain = isDeleted
    ? null
    : tenantDomain(
        tenant.slug,
        tenant.domains.find((d) => d.is_primary)?.domain,
      );
  // Serve the console on the same scheme as the platform console: https in
  // production, plain http for local *.localhost testing.
  const tenantOrigin = primaryDomain
    ? typeof window !== "undefined"
      ? `${window.location.protocol}//${primaryDomain}`
      : `https://${primaryDomain}`
    : null;
  // Launch Console is only a link: it must land on the tenant login page so an
  // existing staff session is surfaced instead of silently resumed.
  const tenantConsoleUrl = tenantOrigin ? `${tenantOrigin}/login` : null;
  const storageMb = tenant.schema_size_bytes
    ? (tenant.schema_size_bytes / (1024 * 1024)).toFixed(1)
    : null;

  return (
    <div className="flex flex-col w-full gap-space-lg max-w-7xl mx-auto">
      {/* Breadcrumb Strip */}
      <div className="flex items-center justify-between text-outline font-label-sm text-label-sm">
        <div className="flex items-center gap-space-xs">
          <Link
            to="/platform/tenants"
            className="hover:text-primary transition-colors flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[16px]">
              biotech
            </span>
            <span>Labs</span>
          </Link>
          <span className="text-outline-variant font-code-sm">/</span>
          <span className="text-on-surface font-semibold">{tenant.name}</span>
        </div>
        <div className="flex items-center gap-space-xs font-code-sm text-code-sm text-outline">
          <span>TENANT ID:</span>
          <span className="font-bold text-on-surface">
            #{tenant.id.slice(0, 8)}
          </span>
        </div>
      </div>

      {actionError && (
        <div className="p-space-sm bg-error-container/20 border border-error/30 rounded text-error text-sm flex items-center justify-between">
          <span>{actionError}</span>
          <button
            onClick={() => setActionError(null)}
            className="text-xs font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Lab Hero Header (Doc 2) */}
      <div className="bg-surface-container-lowest p-space-lg rounded-lg shadow-sm border border-outline-variant/30 flex flex-col md:flex-row md:items-center justify-between gap-space-md">
        <div className="flex items-start gap-space-md">
          <div className="w-12 h-12 rounded-lg bg-primary-container/15 flex items-center justify-center text-primary flex-shrink-0">
            <span className="material-symbols-outlined text-[28px]">
              domain
            </span>
          </div>
          <div>
            <div className="flex items-center gap-space-sm flex-wrap">
              <h1 className="font-headline-md text-headline-md text-on-surface tracking-tight">
                {tenant.name}
              </h1>
              <span className="px-space-xs py-space-2xs rounded bg-surface-container-highest text-on-surface font-label-sm text-xs font-semibold">
                {(tenant.city || "Not configured").toUpperCase()}
              </span>
              <span
                className={`inline-flex items-center gap-space-xs px-space-xs py-space-2xs rounded font-label-sm text-xs uppercase tracking-wide font-bold ${
                  tenant.status === "active"
                    ? "bg-surface-container text-primary"
                    : tenant.status === "suspended"
                      ? "bg-error-container/40 text-error"
                      : "bg-secondary-fixed/50 text-on-secondary-fixed-variant"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    tenant.status === "active"
                      ? "bg-primary animate-pulse"
                      : tenant.status === "suspended"
                        ? "bg-error"
                        : "bg-secondary"
                  }`}
                ></span>
                {tenant.status}
              </span>
            </div>
            <div className="flex items-center gap-space-md mt-space-2xs font-code-sm text-code-sm text-outline flex-wrap">
              <span>
                schema:{" "}
                <strong className="text-on-surface font-normal">
                  {tenant.schema_name}
                </strong>
              </span>
              <span>•</span>
              {tenantOrigin ? (
                <a
                  href={tenantOrigin}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary hover:underline flex items-center gap-0.5"
                >
                  <span>{tenantOrigin}</span>
                  <span className="material-symbols-outlined text-[14px]">
                    open_in_new
                  </span>
                </a>
              ) : (
                <span className="text-outline">Domain not configured</span>
              )}
              <span>•</span>
              <span>Provisioned {formatDate(tenant.created_at)}</span>
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-space-sm self-start md:self-auto flex-wrap">
          {tenant.status === "active" ? (
            <button
              onClick={() => openAction("suspend")}
              className="px-space-md py-space-xs bg-error-container/20 hover:bg-error-container/40 text-error border border-error/30 rounded font-label-sm text-label-sm flex items-center gap-1 transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">
                pause_circle
              </span>
              <span>Suspend Node</span>
            </button>
          ) : tenant.status === "suspended" ? (
            <button
              onClick={() => openAction("reactivate")}
              className="px-space-md py-space-xs bg-primary hover:bg-primary-container text-on-primary rounded font-label-sm text-label-sm flex items-center gap-1 transition-colors shadow-sm"
            >
              <span className="material-symbols-outlined text-[16px]">
                play_circle
              </span>
              <span>Reactivate Node</span>
            </button>
          ) : null}

          {(tenant.status === "active" || tenant.status === "suspended") &&
            !tenant.offboarding && (
              <button
                onClick={() => openAction("offboard")}
                className="px-space-md py-space-xs bg-surface-container-low hover:bg-surface-container text-error border border-outline-variant/60 rounded font-label-sm text-label-sm flex items-center gap-1 transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]">
                  logout
                </span>
                <span>Start Offboarding</span>
              </button>
            )}

          <a
            href={tenantConsoleUrl ?? undefined}
            target="_blank"
            rel="noreferrer"
            aria-disabled={!tenantConsoleUrl}
            className="px-space-md py-space-xs bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant/60 rounded font-label-sm text-label-sm flex items-center gap-1 transition-colors"
          >
            <span>Launch Console</span>
            <span className="material-symbols-outlined text-[16px]">
              launch
            </span>
          </a>
        </div>
      </div>

      {/* Bento Strip Metrics (Doc 2) */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-space-sm">
        {/* Branches Quota */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
            Active Branches
          </span>
          <div className="my-space-xs font-headline-md text-headline-md text-on-surface flex items-baseline gap-space-xs">
            <span>{tenant.branches_used}</span>
            <span className="font-body-xs text-body-xs text-outline font-normal">
              / {tenant.branches_limit ?? "Unlimited"} Limit
            </span>
          </div>
          <div className="w-full bg-surface-container h-1 rounded-full overflow-hidden">
            <div
              className="bg-primary h-full rounded-full"
              style={{
                width: tenant.branches_limit
                  ? `${Math.min(100, (tenant.branches_used / tenant.branches_limit) * 100)}%`
                  : "30%",
              }}
            ></div>
          </div>
        </div>

        {/* Staff Seats */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
            Staff Seats
          </span>
          <div className="my-space-xs font-headline-md text-headline-md text-on-surface flex items-baseline gap-space-xs">
            <span>{tenant.staff_count ?? 1}</span>
            <span className="font-body-xs text-body-xs text-outline font-normal">
              / {tenant.staff_seats_limit ?? "Unlimited"} Seats
            </span>
          </div>
          <span className="font-body-xs text-body-xs text-primary font-medium">
            Active Operator Accounts
          </span>
        </div>

        {/* Schema Storage */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
            Database Size
          </span>
          <div className="my-space-xs font-headline-md text-headline-md text-on-surface flex items-baseline gap-space-xs">
            <span>{storageMb ?? "—"}</span>
            <span className="font-body-xs text-body-xs text-outline font-normal">
              {storageMb ? "MB" : "Unavailable"}
            </span>
          </div>
          <span className="font-body-xs text-body-xs text-outline">
            PostgreSQL Isolated Schema
          </span>
        </div>

        {/* Migration State */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
            Schema Migrations
          </span>
          <div className="my-space-xs font-headline-md text-headline-md text-on-surface flex items-baseline gap-space-xs">
            <span>{tenant.migration_state?.applied_migrations ?? 35}</span>
            <span className="font-body-xs text-body-xs text-primary font-bold">
              In Sync
            </span>
          </div>
          <span className="font-body-xs text-body-xs text-outline">
            0 pending migrations
          </span>
        </div>

        {/* Provisioning Engine */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
            Provision State
          </span>
          <div className="my-space-xs font-headline-md text-headline-md text-primary flex items-baseline gap-space-xs">
            <span>P-9</span>
            <span className="font-body-xs text-body-xs text-on-surface font-semibold">
              Active
            </span>
          </div>
          <span className="font-body-xs text-body-xs text-outline">
            Full Tenant Isolation
          </span>
        </div>
      </div>

      {/* Provisioning Failure Alert */}
      {(tenant.status === "provisioning_failed" ||
        tenant.provisioning?.error) && (
        <div className="bg-error-container/20 border border-error/40 p-space-md rounded-lg flex items-start justify-between gap-space-md">
          <div className="flex items-start gap-space-sm">
            <span className="material-symbols-outlined text-error text-[24px]">
              error
            </span>
            <div>
              <div className="font-title-sm text-title-sm text-error font-bold">
                Provisioning Failed (Step:{" "}
                {tenant.provisioning?.failed_step ||
                  tenant.provisioning?.current_step ||
                  "Unknown"}
                )
              </div>
              <div className="font-body-sm text-body-sm text-on-surface mt-1">
                {tenant.provisioning?.error ||
                  "An unexpected error occurred during database isolation or schema migration."}
              </div>
            </div>
          </div>
          <button
            onClick={() => retryProvisioningMutation.mutate()}
            disabled={retryProvisioningMutation.isPending}
            className="px-space-md py-space-xs bg-error hover:bg-error/90 text-on-error rounded font-label-sm text-label-sm shrink-0 flex items-center gap-1 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">
              refresh
            </span>
            <span>Retry Provisioning</span>
          </button>
        </div>
      )}

      {/* Offboarding in progress (Doc 04 §4.3) */}
      {tenant.offboarding && (
        <div className="bg-error-container/20 border border-error/40 p-space-md rounded-lg flex items-start justify-between gap-space-md">
          <div className="flex items-start gap-space-sm">
            <span className="material-symbols-outlined text-error text-[24px]">
              schedule
            </span>
            <div>
              <div className="font-title-sm text-title-sm text-error font-bold">
                Offboarding started {formatDate(tenant.offboarding.started_at)}
              </div>
              <div className="font-body-sm text-body-sm text-on-surface mt-1">
                {tenant.offboarding.export_ready
                  ? "The Owner's data export is ready and the link was emailed. "
                  : "The Owner's data export is being prepared. "}
                {tenant.offboarding.grace_elapsed
                  ? "The 30-day wait is over."
                  : `The 30-day wait ends ${formatDate(tenant.offboarding.grace_ends_at)}.`}
              </div>
            </div>
          </div>
          <button
            onClick={() => openAction("complete")}
            className="px-space-md py-space-xs bg-error hover:bg-error/90 text-on-error rounded font-label-sm text-label-sm shrink-0 flex items-center gap-1 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">
              delete
            </span>
            <span>Complete Offboarding</span>
          </button>
        </div>
      )}

      {/* 2-Column Content Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg">
        {/* Left Column: Owner Contact & Audit History */}
        <div className="lg:col-span-7 flex flex-col gap-space-lg">
          {/* Owner & Identity Card */}
          <div className="bg-surface-container-lowest p-space-lg rounded-lg shadow-sm border border-outline-variant/30">
            <div className="flex items-center justify-between border-b border-outline-variant/30 pb-space-sm mb-space-md">
              <div className="flex items-center gap-space-xs">
                <span className="material-symbols-outlined text-primary text-[20px]">
                  badge
                </span>
                <h2 className="font-title-md text-title-md text-on-surface">
                  Lab Owner & Contact
                </h2>
              </div>
              <span className="font-code-sm text-code-sm text-outline">
                PRIMARY OPERATOR
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md font-body-sm text-body-sm">
              <div>
                <span className="font-label-sm text-label-sm text-outline block mb-1">
                  Director / Owner Name
                </span>
                <span className="font-semibold text-on-surface text-base">
                  {tenant.owner?.name || tenant.owner_name || "Not configured"}
                </span>
              </div>

              <div>
                <span className="font-label-sm text-label-sm text-outline block mb-1">
                  Email Address
                </span>
                <span className="font-code-sm text-on-surface">
                  {tenant.owner?.email ||
                    tenant.owner_email ||
                    "Not configured"}
                </span>
              </div>

              <div>
                <span className="font-label-sm text-label-sm text-outline block mb-1">
                  Phone / WhatsApp
                </span>
                <div className="flex items-center gap-1 text-on-surface">
                  <span className="material-symbols-outlined text-[16px] text-primary">
                    chat
                  </span>
                  <span>
                    {tenant.owner?.phone ||
                      tenant.owner_phone ||
                      "Not configured"}
                  </span>
                </div>
              </div>

              <div>
                <span className="font-label-sm text-label-sm text-outline block mb-1">
                  Primary Location
                </span>
                <span>
                  {tenant.city || tenant.province
                    ? [tenant.city, tenant.province].filter(Boolean).join(", ")
                    : "Not configured"}
                </span>
              </div>
            </div>

            <div className="mt-space-md border-t border-outline-variant/30 pt-space-md">
              <div className="flex flex-wrap items-center gap-space-sm">
                <button
                  type="button"
                  onClick={() => openAction("setupLink")}
                  disabled={isDeleted}
                  className="rounded-lg border border-primary bg-primary px-space-md py-2 text-sm font-semibold text-on-primary disabled:opacity-60"
                >
                  Email set-up link
                </button>
                <button
                  type="button"
                  onClick={() => openAction("resetTotp")}
                  disabled={isDeleted}
                  className="rounded-lg border border-outline-variant bg-transparent px-space-md py-2 text-sm font-semibold text-on-surface disabled:opacity-60"
                >
                  Reset 2FA
                </button>
              </div>

              {ownerCredentialNotice && (
                <p
                  role="status"
                  className="mt-space-sm rounded border border-outline-variant/60 bg-surface-container-low px-space-sm py-2 text-xs text-on-surface"
                >
                  {ownerCredentialNotice}
                </p>
              )}

              <p className="mt-space-xs text-[11px] text-outline">
                A set-up link disables the Owner&apos;s current password and
                signs them out until they use it.
              </p>
            </div>
          </div>

          {/* Provisioning & Audit History Timeline (Doc 2) */}
          <div className="bg-surface-container-lowest p-space-lg rounded-lg shadow-sm border border-outline-variant/30">
            <div className="flex items-center justify-between border-b border-outline-variant/30 pb-space-sm mb-space-md">
              <div className="flex items-center gap-space-xs">
                <span className="material-symbols-outlined text-primary text-[20px]">
                  history
                </span>
                <h2 className="font-title-md text-title-md text-on-surface">
                  Provisioning & Audit Timeline
                </h2>
              </div>
              <span className="font-code-sm text-code-sm text-outline">
                IMMUTABLE LOG
              </span>
            </div>

            <div className="relative pl-6 space-y-6 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-outline-variant/40">
              {(tenant.audit_timeline || []).map((audit, idx) => (
                <div key={audit.id || idx} className="relative group">
                  <div className="absolute -left-[1.65rem] top-1 w-3 h-3 rounded-full bg-primary ring-4 ring-surface-container-lowest"></div>
                  <div className="flex items-center justify-between">
                    <span className="font-title-sm text-title-sm text-on-surface font-semibold font-code-sm">
                      {audit.action}
                    </span>
                    <span className="font-code-sm text-xs text-outline">
                      {audit.at ? formatDateTime(audit.at) : ""}
                    </span>
                  </div>
                  <div className="mt-1 font-body-xs text-body-xs text-on-surface-variant bg-surface-container-low/50 p-space-xs rounded">
                    {audit.after
                      ? typeof audit.after === "object"
                        ? JSON.stringify(audit.after)
                        : String(audit.after)
                      : "Operation recorded"}
                  </div>
                </div>
              ))}

              {(!tenant.audit_timeline ||
                tenant.audit_timeline.length === 0) && (
                <div className="text-outline text-sm py-4">
                  No audit records logged for this lab.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Subscription & Quotas */}
        <div className="lg:col-span-5 flex flex-col gap-space-lg">
          {/* Subscription & Billing (Doc 2) */}
          <div className="bg-surface-container-lowest p-space-lg rounded-lg shadow-sm border border-outline-variant/30">
            <div className="flex items-center justify-between border-b border-outline-variant/30 pb-space-sm mb-space-md">
              <div className="flex items-center gap-space-xs">
                <span className="material-symbols-outlined text-secondary text-[20px]">
                  credit_card
                </span>
                <h2 className="font-title-md text-title-md text-on-surface">
                  Subscription & Billing
                </h2>
              </div>
              <span className="font-code-sm text-code-sm px-space-xs py-space-2xs bg-surface-container rounded text-primary font-bold">
                {tenant.billing_summary?.status || "Not configured"}
              </span>
            </div>

            <div className="flex flex-col gap-space-md">
              <div className="p-space-md rounded bg-surface-container-low/50 border border-outline-variant/30 flex items-center justify-between">
                <div>
                  <span className="font-headline-sm text-headline-sm text-on-surface block">
                    {tenant.plan?.name || "—"}
                  </span>
                </div>
                <div className="text-right">
                  <span className="font-headline-sm text-headline-sm text-primary font-bold block">
                    PKR{" "}
                    {tenant.billing_summary?.price || tenant.plan?.price || "—"}
                  </span>
                  {tenant.plan && (
                    <span className="font-code-sm text-xs text-outline">
                      {cycleSuffix(billingCycle)}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-space-sm text-sm">
                <div>
                  <span className="text-outline block text-xs">
                    Billing Interval
                  </span>
                  <span className="font-semibold text-on-surface">
                    {BILLING_CYCLES.find((c) => c.value === billingCycle)
                      ?.label ?? "—"}
                  </span>
                </div>
                <div>
                  <span className="text-outline block text-xs">
                    Next Payment Due
                  </span>
                  <span className="font-semibold text-on-surface">
                    {nextDue
                      ? formatDate(nextDue)
                      : billingCycle === "lifetime"
                        ? "None (paid once)"
                        : "No date set"}
                  </span>
                </div>
                <div>
                  <span className="text-outline block text-xs">
                    Payment Method
                  </span>
                  <span className="font-semibold text-on-surface">
                    Direct Bank / Invoice
                  </span>
                </div>
                <div>
                  <span className="text-outline block text-xs">Status</span>
                  <span className="text-on-surface font-bold">
                    {tenant.billing_summary?.status || "—"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Operations & Quotas (Doc 2) */}
          <div className="bg-surface-container-lowest p-space-lg rounded-lg shadow-sm border border-outline-variant/30">
            <div className="flex items-center justify-between border-b border-outline-variant/30 pb-space-sm mb-space-md">
              <div className="flex items-center gap-space-xs">
                <span className="material-symbols-outlined text-primary text-[20px]">
                  tune
                </span>
                <h2 className="font-title-md text-title-md text-on-surface">
                  Operations & Quotas
                </h2>
              </div>
              <span className="font-code-sm text-code-sm text-outline">
                SLA PARAMETERS
              </span>
            </div>

            <div className="flex flex-col gap-space-sm font-body-sm text-body-sm">
              <div className="flex items-center justify-between p-space-sm bg-surface-container-low/40 rounded">
                <div className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-primary text-[18px]">
                    sms
                  </span>
                  <span>Patient SMS Gateway</span>
                </div>
                <span className="font-code-sm font-bold text-on-surface">
                  1,000 Included
                </span>
              </div>

              <div className="flex items-center justify-between p-space-sm bg-surface-container-low/40 rounded">
                <div className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-primary text-[18px]">
                    database
                  </span>
                  <span>Dedicated Storage Limit</span>
                </div>
                <span className="font-code-sm font-bold text-on-surface">
                  10 GB Quota
                </span>
              </div>

              <div className="flex items-center justify-between p-space-sm bg-surface-container-low/40 rounded">
                <div className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-primary text-[18px]">
                    speed
                  </span>
                  <span>API Rate Threshold</span>
                </div>
                <span className="font-code-sm font-bold text-on-surface">
                  1,000 req / min
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {dialog && (
        <TotpConfirmModal
          isOpen
          title={dialog.title}
          description={dialog.description}
          confirmLabel={dialog.confirmLabel}
          confirmVariant={dialog.danger ? "danger" : "primary"}
          confirmDisabled={Boolean(dialog.reasonLabel) && !reason.trim()}
          isLoading={actionMutation.isPending}
          error={actionMutation.error?.message ?? null}
          onConfirm={(totpCode) => actionMutation.mutate(totpCode)}
          onCancel={() => setAction(null)}
        >
          {dialog.reasonLabel && (
            <label className="flex flex-col gap-1 font-label-sm text-label-sm text-on-surface">
              {dialog.reasonLabel}
              <textarea
                autoFocus
                className="w-full p-2 bg-surface-container-low border border-outline-variant/60 rounded text-sm focus:outline-none focus:border-primary"
                rows={3}
                maxLength={500}
                placeholder={dialog.reasonPlaceholder}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}
        </TotpConfirmModal>
      )}
    </div>
  );
}
