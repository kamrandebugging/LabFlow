import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { auditActor } from "./audit";
import { cycleSuffix } from "./billing";
import { Money } from "./Money";
import { NeedsAttentionPanel } from "./NeedsAttentionPanel";
import { platformService } from "./platformService";
import { tenantDomain } from "./domain";
import type { OverviewMetrics, TenantListResponse } from "./types";
import { formatClock } from "../../lib/format";

/** The chart's stack, top to bottom. */
const TIERS = [
  { key: "lifetime", label: "Lifetime", fill: "bg-secondary" },
  { key: "scale", label: "Scale", fill: "bg-primary" },
  { key: "growth", label: "Growth", fill: "bg-primary-container" },
  { key: "starter", label: "Starter", fill: "bg-surface-variant" },
  { key: "other", label: "Other", fill: "bg-outline" },
] as const;

export function OverviewScreen(): JSX.Element {
  const {
    data: metrics,
    isLoading: metricsLoading,
    error: metricsError,
  } = useQuery<OverviewMetrics>({
    queryKey: ["platform", "metrics"],
    queryFn: () => platformService.getOverview(),
    refetchInterval: 30000,
  });

  const { data: tenantsData, isLoading: tenantsLoading } =
    useQuery<TenantListResponse>({
      queryKey: ["platform", "tenants", "recent"],
      queryFn: () => platformService.listTenants({ limit: 50 }),
      // Deleted labs stay in the Labs registry only.
      select: (list) => ({
        ...list,
        tenants: list.tenants
          .filter((lab) => lab.status !== "deleted")
          .slice(0, 6),
      }),
    });

  if (metricsLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="flex flex-col items-center gap-space-sm text-outline">
          <span className="material-symbols-outlined text-[32px] animate-spin text-primary">
            progress_activity
          </span>
          <span className="font-label-md text-label-md">
            Loading Platform Metrics...
          </span>
        </div>
      </div>
    );
  }

  if (metricsError || !metrics) {
    return (
      <div className="bg-error-container/20 border border-error/20 p-space-lg rounded-lg text-error">
        <div className="flex items-center gap-space-xs font-title-sm text-title-sm">
          <span className="material-symbols-outlined text-[20px]">error</span>
          <span>Failed to load platform overview metrics</span>
        </div>
      </div>
    );
  }

  const activePercent =
    metrics.total_labs > 0
      ? Math.round((metrics.active_labs / metrics.total_labs) * 100)
      : 0;

  const growthBars = metrics.labs_growth_6months;
  const tiers = TIERS.filter(
    (tier) => tier.key !== "other" || growthBars.some((bar) => bar.other > 0),
  );

  const maxGrowth = Math.max(...growthBars.map((b) => b.total), 1);

  const needsAttention = metrics.needs_attention || [];
  const recentAudits = metrics.recent_audits || [];

  return (
    <div className="flex flex-col w-full gap-space-lg max-w-7xl mx-auto">
      {/* Operational Context Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-space-sm bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30">
        <div className="flex items-center gap-space-md">
          <div className="w-10 h-10 rounded-lg bg-primary-container/10 flex items-center justify-center text-primary">
            <span className="material-symbols-outlined text-[24px]">
              grid_view
            </span>
          </div>
          <div>
            <h1 className="font-headline-md text-headline-md text-on-surface tracking-tight">
              Platform Overview
            </h1>
            <p className="font-body-xs text-body-xs text-outline">
              Every lab, what it pays and what needs you
            </p>
          </div>
        </div>
        <div className="flex items-center gap-space-sm self-start md:self-auto">
          <Link
            to="/platform/tenants/new"
            className="bg-primary hover:bg-primary/90 text-on-primary px-space-md py-space-xs rounded font-label-sm text-label-sm flex items-center gap-space-xs transition-colors shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]">
              add_circle
            </span>
            <span>Provision New Lab</span>
          </Link>
        </div>
      </div>

      {/* Row 1: KPI Metrics Hierarchy */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-space-sm">
        {/* Total Labs */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <div className="flex items-center justify-between text-outline">
            <span className="font-label-sm text-label-sm uppercase tracking-wider">
              Total Labs
            </span>
            <span className="material-symbols-outlined text-[18px]">
              domain
            </span>
          </div>
          <div className="my-space-xs">
            <span className="font-headline-lg text-headline-lg text-on-surface">
              {metrics.total_labs}
            </span>
          </div>
          <div className="font-body-xs text-body-xs text-outline truncate">
            {metrics.provisioning_labs} being set up
          </div>
        </div>

        {/* Active Nodes */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <div className="flex items-center justify-between text-outline">
            <span className="font-label-sm text-label-sm uppercase tracking-wider">
              Active Labs
            </span>
            <span className="material-symbols-outlined text-[18px] text-primary">
              toggle_on
            </span>
          </div>
          <div className="my-space-xs">
            <span className="font-headline-lg text-headline-lg text-on-surface">
              {metrics.active_labs}
            </span>
          </div>
          <div className="flex items-center gap-space-xs text-outline font-body-xs text-body-xs">
            <span className="w-2 h-2 rounded-full bg-primary-fixed-dim animate-pulse"></span>
            <span>{activePercent}% of all labs</span>
          </div>
        </div>

        {/* MRR */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <div className="flex items-center justify-between text-outline">
            <span className="font-label-sm text-label-sm uppercase tracking-wider">
              MRR
            </span>
            <span className="material-symbols-outlined text-[18px] text-secondary">
              payments
            </span>
          </div>
          <div className="my-space-xs">
            <Money
              value={metrics.mrr_pkr}
              className="text-on-surface text-base font-bold tracking-tight"
            />
          </div>
          <div className="font-body-xs text-body-xs text-outline truncate">
            Monthly and annual plans
          </div>
        </div>

        {/* Lifetime Revenue */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <div className="flex items-center justify-between text-outline">
            <span className="font-label-sm text-label-sm uppercase tracking-wider">
              Lifetime Rev
            </span>
            <span className="material-symbols-outlined text-[18px]">
              account_balance
            </span>
          </div>
          <div className="my-space-xs">
            <Money
              value={metrics.lifetime_revenue_pkr}
              className="text-on-surface text-base font-bold tracking-tight"
            />
          </div>
          <div className="font-body-xs text-body-xs text-outline truncate">
            Payments received
          </div>
        </div>

        {/* Access Modes Census */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <div className="flex items-center justify-between text-outline">
            <span className="font-label-sm text-label-sm uppercase tracking-wider">
              Access Census
            </span>
            <span className="material-symbols-outlined text-[18px] text-tertiary">
              lock_open
            </span>
          </div>
          <div className="my-space-xs flex items-baseline gap-space-xs">
            <span className="font-headline-lg text-headline-lg text-on-surface">
              {metrics.access_mode_census.full}
            </span>
            <span className="font-body-xs text-body-xs text-outline">
              full rights
            </span>
          </div>
          <div className="flex items-center gap-space-2xs font-body-xs text-body-xs text-outline">
            <span>Grace: {metrics.access_mode_census.grace}</span>
            <span>•</span>
            <span>R/O: {metrics.access_mode_census.read_only}</span>
          </div>
        </div>

        {/* Overdue Payments */}
        <div
          className={`p-space-md rounded-lg shadow-sm border flex flex-col justify-between relative overflow-hidden ${
            metrics.overdue_count > 0
              ? "bg-error-container/20 border-error/30"
              : "bg-surface-container-lowest border-outline-variant/30"
          }`}
        >
          <div className="flex items-center justify-between text-error">
            <span className="font-label-sm text-label-sm uppercase tracking-wider font-bold">
              Overdue
            </span>
            <span className="material-symbols-outlined text-[18px]">
              warning
            </span>
          </div>
          <div className="my-space-xs flex items-baseline gap-space-xs">
            <span className="font-headline-lg text-headline-lg text-error">
              {metrics.overdue_count}
            </span>
            <span className="font-body-xs text-body-xs text-on-error-container font-semibold">
              labs
            </span>
          </div>
          <div className="font-body-xs text-body-xs text-outline truncate">
            {metrics.overdue_count > 0 ? "Action required" : "None past due"}
          </div>
        </div>
      </div>

      {/* Row 2: Charts and Action Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-md">
        {/* Left: 6-Month Stacked Growth Chart (from doc 5) */}
        <div className="lg:col-span-8 bg-surface-container-lowest p-space-lg rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-space-sm border-b border-outline-variant/30 pb-space-sm mb-space-md">
            <div>
              <h2 className="font-title-md text-title-md text-on-surface">
                Labs growth — last 6 months
              </h2>
              <span className="font-body-xs text-body-xs text-outline">
                By the plan each lab is on today
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-space-md gap-y-space-2xs">
              {tiers.map(({ key, label, fill }) => (
                <div key={key} className="flex items-center gap-space-xs">
                  <span className={`w-2.5 h-2.5 rounded ${fill}`} />
                  <span className="font-label-sm text-label-sm text-outline">
                    {label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* SVG & Stacked Bars Graphic */}
          <div className="relative w-full h-56 pt-space-md flex flex-col justify-end">
            <svg
              className="absolute inset-0 w-full h-44 text-outline-variant/30"
              preserveAspectRatio="none"
            >
              <line
                stroke="currentColor"
                strokeDasharray="3,3"
                strokeWidth="1"
                x1="0"
                x2="100%"
                y1="0%"
                y2="0%"
              />
              <line
                stroke="currentColor"
                strokeDasharray="3,3"
                strokeWidth="1"
                x1="0"
                x2="100%"
                y1="33%"
                y2="33%"
              />
              <line
                stroke="currentColor"
                strokeDasharray="3,3"
                strokeWidth="1"
                x1="0"
                x2="100%"
                y1="66%"
                y2="66%"
              />
              <line
                stroke="currentColor"
                strokeWidth="1"
                x1="0"
                x2="100%"
                y1="100%"
                y2="100%"
              />
            </svg>

            {/* Dynamic Responsive Stacked Bars */}
            <div className="relative z-10 grid grid-cols-6 h-44 items-end sm:px-space-md gap-space-xs sm:gap-space-md">
              {growthBars.map((bar) => {
                const totalHeightPct = (bar.total / maxGrowth) * 100;

                return (
                  <div
                    key={bar.month}
                    className="flex flex-col items-center h-full justify-end group"
                  >
                    <div className="font-code-sm text-code-sm text-on-surface font-semibold mb-space-2xs">
                      {bar.total}
                    </div>
                    <div
                      className="w-full max-w-[42px] flex flex-col justify-end rounded overflow-hidden shadow-xs"
                      style={{ height: `${totalHeightPct}%` }}
                    >
                      {tiers.map(({ key, label, fill }) =>
                        bar[key] > 0 ? (
                          <div
                            key={key}
                            className={`w-full ${fill}`}
                            style={{
                              height: `${(bar[key] / bar.total) * 100}%`,
                            }}
                            title={`${label}: ${bar[key]}`}
                          />
                        ) : null,
                      )}
                    </div>
                    <span className="font-label-sm text-label-sm text-outline mt-space-xs">
                      {bar.month}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Needs Attention Panel */}
        <NeedsAttentionPanel items={needsAttention} />
      </div>

      {/* Row 3: Laboratory Tenant Network Table */}
      <div className="bg-surface-container-lowest rounded-lg shadow-sm border border-outline-variant/30 overflow-hidden flex flex-col">
        <div className="p-space-md flex items-center justify-between border-b border-outline-variant/30">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-primary text-[20px]">
              lan
            </span>
            <h2 className="font-title-md text-title-md text-on-surface">
              Labs
            </h2>
          </div>
          <Link
            to="/platform/tenants"
            className="text-primary hover:underline font-label-sm text-label-sm flex items-center gap-space-2xs"
          >
            <span>View all labs</span>
            <span className="material-symbols-outlined text-[16px]">
              arrow_forward
            </span>
          </Link>
        </div>

        <div className="overflow-x-auto w-full">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-low text-on-surface-variant h-9 select-none font-label-sm text-label-sm uppercase tracking-wider">
                <th className="py-space-xs px-space-md">
                  Lab Name & Subdomain
                </th>
                <th className="hidden md:table-cell py-space-xs px-space-md">
                  Location
                </th>
                <th className="py-space-xs px-space-md">Plan</th>
                <th className="py-space-xs px-space-md">Status</th>
                <th className="hidden md:table-cell py-space-xs px-space-md text-right">
                  Branches
                </th>
                <th className="hidden md:table-cell py-space-xs px-space-md text-right">
                  Price
                </th>
                <th className="hidden md:table-cell py-space-xs px-space-md text-right pr-space-lg">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/20 font-body-sm text-body-sm">
              {tenantsLoading ? (
                <tr>
                  <td
                    colSpan={7}
                    className="text-center py-space-lg text-outline"
                  >
                    Loading tenants...
                  </td>
                </tr>
              ) : !tenantsData || tenantsData.tenants.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="text-center py-space-lg text-outline"
                  >
                    No labs provisioned yet.
                  </td>
                </tr>
              ) : (
                tenantsData.tenants.map((lab) => (
                  <tr
                    key={lab.id}
                    className="h-12 hover:bg-surface-container-low/60 transition-colors group"
                  >
                    <td className="px-space-md py-space-xs">
                      <div className="flex flex-col">
                        <Link
                          to={`/platform/tenants/${lab.id}`}
                          className="font-title-sm text-title-sm text-on-surface group-hover:text-primary transition-colors"
                        >
                          {lab.name}
                        </Link>
                        <span className="font-code-sm text-code-sm text-outline">
                          {tenantDomain(lab.slug, lab.domain) ??
                            "Domain not configured"}
                        </span>
                      </div>
                    </td>
                    <td className="hidden md:table-cell px-space-md py-space-xs text-on-surface-variant">
                      {lab.city || lab.province
                        ? [lab.city, lab.province].filter(Boolean).join(", ")
                        : "Not configured"}
                    </td>
                    <td className="px-space-md py-space-xs">
                      <span className="font-label-md text-label-md text-on-surface">
                        {lab.plan_name || "No plan"}
                      </span>
                      {lab.plan_price ? (
                        <span className="block md:hidden text-outline text-code-sm">
                          <Money value={lab.plan_price} />{" "}
                          {cycleSuffix(lab.billing_cycle)}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-space-md py-space-xs">
                      <span
                        className={`inline-flex items-center gap-space-xs px-space-xs py-space-2xs rounded font-label-sm text-label-sm uppercase tracking-wide ${
                          lab.status === "active"
                            ? "bg-surface-container text-primary font-semibold"
                            : lab.status === "suspended"
                              ? "bg-error-container/30 text-error font-semibold"
                              : "bg-surface-container-high text-outline"
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            lab.status === "active"
                              ? "bg-primary animate-pulse"
                              : lab.status === "suspended"
                                ? "bg-error"
                                : "bg-outline"
                          }`}
                        ></span>
                        {lab.status}
                      </span>
                    </td>
                    <td className="hidden md:table-cell px-space-md py-space-xs text-right tabular-nums">
                      {lab.branch_count ?? "—"}
                    </td>
                    <td className="hidden md:table-cell px-space-md py-space-xs text-right font-semibold whitespace-nowrap text-on-surface">
                      {lab.plan_price ? (
                        <>
                          <Money value={lab.plan_price} />{" "}
                          {cycleSuffix(lab.billing_cycle)}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="hidden md:table-cell px-space-md py-space-xs text-right pr-space-lg">
                      <Link
                        to={`/platform/tenants/${lab.id}`}
                        className="px-space-xs py-space-2xs rounded bg-surface-container-low hover:bg-surface-container text-on-surface font-label-sm text-label-sm uppercase transition-colors"
                      >
                        Manage
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Row 4: Real-Time Audit Feed */}
      <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col">
        <div className="flex items-center justify-between border-b border-outline-variant/30 pb-space-xs mb-space-sm">
          <div className="flex items-center gap-space-xs text-outline">
            <span className="material-symbols-outlined text-[18px]">
              receipt_long
            </span>
            <span className="font-title-sm text-title-sm text-on-surface">
              Latest activity
            </span>
          </div>
          <Link
            to="/platform/audit"
            className="text-primary hover:underline font-label-sm text-label-sm"
          >
            Open the audit log
          </Link>
        </div>

        <div className="divide-y divide-outline-variant/20 font-body-sm text-body-sm">
          {recentAudits.slice(0, 5).map((log) => (
            <div
              key={log.id}
              className="py-space-xs flex flex-wrap items-center justify-between gap-x-space-sm"
            >
              <div className="flex min-w-0 items-center gap-space-sm">
                <span className="font-code-sm text-code-sm text-outline">
                  {log.at ? formatClock(log.at) : "--:--"}
                </span>
                <span className="px-space-xs py-space-2xs rounded bg-surface-container font-code-sm text-code-sm text-primary font-bold">
                  {log.action}
                </span>
              </div>
              <span className="font-body-sm text-body-sm text-on-surface-variant break-all">
                {auditActor(log)}
              </span>
            </div>
          ))}
          {recentAudits.length === 0 && (
            <div className="py-space-sm text-center text-outline">
              Nothing recorded yet
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
