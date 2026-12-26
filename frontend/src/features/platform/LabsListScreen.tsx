import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { auditActor } from "./audit";
import { cycleSuffix } from "./billing";
import { Money } from "./Money";
import { platformService } from "./platformService";
import { tenantDomain } from "./domain";
import { useLabSearch } from "./useLabSearch";
import type { TenantStatus } from "./types";
import { formatClock, formatDate } from "../../lib/format";

export function LabsListScreen(): JSX.Element {
  const [params] = useSearchParams();
  const searchTerm = params.get("q") ?? "";
  const search = useLabSearch();
  const [statusFilter, setStatusFilter] = useState<TenantStatus | "">("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["platform", "tenants", searchTerm, statusFilter],
    queryFn: () =>
      platformService.listTenants({
        q: searchTerm || undefined,
        status: statusFilter || undefined,
        limit: 50,
      }),
  });

  const { data: metrics } = useQuery({
    queryKey: ["platform", "metrics"],
    queryFn: () => platformService.getOverview(),
  });

  const labs = data?.tenants || [];
  const thisMonth = metrics?.labs_growth_6months.at(-1);

  // Regional calculation based on real lab records
  const regionCounts: {
    Punjab: number;
    Sindh: number;
    ICT: number;
    KPK: number;
    Other: number;
  } = {
    Punjab: 0,
    Sindh: 0,
    ICT: 0,
    KPK: 0,
    Other: 0,
  };

  labs.forEach((lab) => {
    const prov = (lab.province || "").toLowerCase();
    const city = (lab.city || "").toLowerCase();
    if (
      prov.includes("punjab") ||
      city.includes("lahore") ||
      city.includes("rawalpindi") ||
      city.includes("faisalabad")
    ) {
      regionCounts.Punjab++;
    } else if (prov.includes("sindh") || city.includes("karachi")) {
      regionCounts.Sindh++;
    } else if (prov.includes("ict") || city.includes("islamabad")) {
      regionCounts.ICT++;
    } else if (prov.includes("kp") || city.includes("peshawar")) {
      regionCounts.KPK++;
    } else {
      regionCounts.Other++;
    }
  });

  const totalRegional = Math.max(1, labs.length);

  return (
    <div className="flex flex-col w-full gap-space-lg max-w-7xl mx-auto">
      {/* Header Strip */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-space-sm bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30">
        <div className="flex items-center gap-space-md">
          <div className="w-10 h-10 rounded-lg bg-primary-container/10 flex items-center justify-center text-primary">
            <span className="material-symbols-outlined text-[24px]">
              biotech
            </span>
          </div>
          <div>
            <h1 className="font-headline-md text-headline-md text-on-surface tracking-tight">
              Labs
            </h1>
            <p className="font-body-xs text-body-xs text-outline">
              Every lab, its plan and what it uses
            </p>
          </div>
        </div>
        <div className="flex items-center gap-space-sm">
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

      {/* Bento Strip Metrics (from doc 8) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-space-sm">
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
            Total Laboratories
          </span>
          <div className="my-space-xs font-headline-md text-headline-md text-on-surface">
            {metrics?.total_labs ?? "—"}
          </div>
          <span className="font-body-xs text-body-xs text-outline">
            {metrics ? `${metrics.provisioning_labs} being set up` : null}
          </span>
        </div>

        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
            Active Labs
          </span>
          <div className="my-space-xs font-headline-md text-headline-md text-on-surface flex items-baseline gap-space-xs">
            {metrics?.active_labs ?? "—"}
          </div>
          <span className="font-body-xs text-body-xs text-outline">
            {metrics ? `${metrics.suspended_labs} suspended` : null}
          </span>
        </div>

        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
            Top Plans
          </span>
          <div className="my-space-xs font-headline-md text-headline-md text-on-surface">
            {thisMonth ? thisMonth.scale + thisMonth.lifetime : "—"}
          </div>
          <span className="font-body-xs text-body-xs text-outline">
            Labs on Scale or Lifetime
          </span>
        </div>

        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider">
            MRR
          </span>
          <Money
            value={metrics?.mrr_pkr}
            className="my-space-xs text-lg font-bold text-on-surface"
          />
          <span className="font-body-xs text-body-xs text-outline">
            Monthly and annual plans
          </span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-surface-container-lowest p-space-sm rounded-lg shadow-sm border border-outline-variant/30 flex flex-col sm:flex-row items-center justify-between gap-space-sm">
        <div className="relative w-full sm:w-96">
          <span className="material-symbols-outlined absolute left-space-sm top-1/2 -translate-y-1/2 text-outline text-[18px]">
            search
          </span>
          <input
            className="w-full h-8 pl-8 pr-space-md bg-surface-container-low text-on-surface placeholder:text-outline border border-outline-variant/60 rounded font-body-sm text-body-sm focus:outline-none focus:border-primary"
            placeholder="Search by name, short name or city"
            aria-label="Search by name, short name or city"
            type="text"
            value={search.text}
            onChange={(e) => search.setText(e.target.value)}
          />
        </div>

        <div className="flex items-center gap-space-sm w-full sm:w-auto justify-end">
          <select
            aria-label="Filter by state"
            className="h-8 px-space-sm bg-surface-container-low text-on-surface border border-outline-variant/60 rounded font-body-sm text-body-sm focus:outline-none focus:border-primary"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as TenantStatus | "")
            }
          >
            <option value="">All States</option>
            <option value="active">Active</option>
            <option value="provisioning">Provisioning</option>
            <option value="suspended">Suspended</option>
          </select>

          {(search.text || statusFilter) && (
            <button
              onClick={() => {
                search.setText("");
                setStatusFilter("");
              }}
              className="px-space-sm py-1 text-xs text-outline hover:text-on-surface font-semibold"
            >
              Reset
            </button>
          )}

          <button
            onClick={() => refetch()}
            className="h-8 w-8 flex items-center justify-center bg-surface-container-low hover:bg-surface-container rounded text-outline hover:text-on-surface transition-colors"
            title="Refresh"
            aria-label="Refresh the list"
          >
            <span className="material-symbols-outlined text-[18px]">
              refresh
            </span>
          </button>
        </div>
      </div>

      {/* Clinical Data Surface: Labs Table (from doc 8) */}
      <div className="bg-surface-container-lowest rounded-lg shadow-sm border border-outline-variant/30 overflow-hidden flex flex-col">
        <div className="overflow-x-auto w-full">
          <table className="w-full text-left border-collapse" id="labsTable">
            <thead>
              <tr className="bg-surface-container-low text-on-surface-variant h-9 select-none font-label-sm text-label-sm uppercase tracking-wider">
                <th className="py-space-xs px-space-sm w-full">Lab</th>
                <th className="py-space-xs px-space-sm hidden lg:table-cell">
                  City
                </th>
                <th className="py-space-xs px-space-sm ">Plan</th>
                <th className="py-space-xs px-space-sm ">State</th>
                <th className="py-space-xs px-space-sm hidden md:table-cell text-right">
                  Branches
                </th>
                <th className="py-space-xs px-space-sm hidden md:table-cell text-right">
                  Staff
                </th>
                <th className="py-space-xs px-space-sm hidden md:table-cell text-right">
                  MRR
                </th>
                <th className="py-space-xs px-space-sm hidden xl:table-cell">
                  Added
                </th>
                <th className="py-space-xs px-space-sm hidden md:table-cell">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/20 font-body-sm text-body-sm">
              {isLoading ? (
                <tr>
                  <td
                    colSpan={9}
                    className="text-center py-space-xl text-outline"
                  >
                    <span className="material-symbols-outlined text-[28px] animate-spin text-primary block mb-2 mx-auto">
                      progress_activity
                    </span>
                    Loading labs…
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td
                    colSpan={9}
                    className="text-center py-space-lg text-error"
                  >
                    The labs could not be loaded. Please try again.
                  </td>
                </tr>
              ) : labs.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="text-center py-space-lg text-outline"
                  >
                    No lab matches.
                  </td>
                </tr>
              ) : (
                labs.map((lab) => {
                  const domain = tenantDomain(lab.slug, lab.domain);
                  const place = [lab.city, lab.province]
                    .filter(Boolean)
                    .join(", ");
                  const isSuspended = lab.status === "suspended";
                  const isProvisioning = lab.status === "provisioning";

                  return (
                    <tr
                      key={lab.id}
                      className={`h-12 hover:bg-surface-container-low/60 transition-colors group ${
                        isSuspended ? "bg-error-container/10" : ""
                      }`}
                    >
                      {/* Takes what the other columns leave; only the address
                          is cut short. */}
                      <td className="w-full max-w-0 px-space-sm py-space-xs">
                        <Link
                          to={`/platform/tenants/${lab.id}`}
                          className="font-title-sm text-title-sm text-on-surface group-hover:text-primary transition-colors break-words"
                        >
                          {lab.name}
                        </Link>
                        <span
                          title={domain ?? undefined}
                          className="block truncate font-code-sm text-code-sm text-outline"
                        >
                          {domain ?? "No address yet"}
                        </span>
                      </td>

                      <td
                        title={place || undefined}
                        className="hidden lg:table-cell max-w-[9rem] truncate px-space-sm py-space-xs text-on-surface-variant"
                      >
                        {place || "—"}
                      </td>

                      <td className="px-space-sm py-space-xs">
                        <span className="block font-label-md text-label-md text-on-surface">
                          {lab.plan_name || "No plan"}
                        </span>
                        {lab.plan_price ? (
                          <span className="block text-xs text-outline md:whitespace-nowrap">
                            <Money value={lab.plan_price} />{" "}
                            <span className="whitespace-nowrap">
                              {cycleSuffix(lab.billing_cycle)}
                            </span>
                          </span>
                        ) : null}
                        {lab.plan_status && lab.plan_status !== "active" ? (
                          <span className="block text-xs font-semibold text-error">
                            {lab.plan_status.replace("_", " ")}
                          </span>
                        ) : null}
                      </td>

                      <td className="px-space-sm py-space-xs">
                        <span
                          className={`inline-flex items-center gap-space-xs px-space-xs py-space-2xs rounded font-label-sm text-label-sm uppercase tracking-wide md:whitespace-nowrap ${
                            lab.status === "active"
                              ? "bg-surface-container text-primary font-semibold"
                              : isSuspended
                                ? "bg-error-container/30 text-error font-semibold"
                                : isProvisioning
                                  ? "bg-secondary-fixed/50 text-on-secondary-fixed-variant font-semibold"
                                  : "bg-surface-container-high text-outline"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 shrink-0 rounded-full ${
                              lab.status === "active"
                                ? "bg-primary"
                                : isSuspended
                                  ? "bg-error"
                                  : "bg-secondary"
                            }`}
                          ></span>
                          {lab.status.replace("_", " ")}
                        </span>
                      </td>

                      <td className="hidden md:table-cell px-space-sm py-space-xs text-right font-mono text-on-surface">
                        {lab.branch_count ?? "—"}
                      </td>

                      <td className="hidden md:table-cell px-space-sm py-space-xs text-right font-mono text-on-surface">
                        {lab.staff_count ?? "—"}
                      </td>

                      <td className="hidden md:table-cell px-space-sm py-space-xs text-right">
                        <Money
                          value={lab.mrr_contribution}
                          className="font-semibold text-on-surface"
                        />
                      </td>

                      <td className="hidden xl:table-cell whitespace-nowrap px-space-sm py-space-xs font-body-xs text-body-xs text-outline">
                        {formatDate(lab.created_at)}
                      </td>

                      <td className="hidden md:table-cell px-space-sm py-space-xs text-right">
                        <Link
                          to={`/platform/tenants/${lab.id}`}
                          className="px-space-xs py-space-2xs rounded bg-surface-container-low hover:bg-surface-container text-on-surface font-label-sm text-label-sm uppercase transition-colors"
                        >
                          Manage
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Regional Distribution & Diagnostics Insights (from doc 3) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-space-lg">
        {/* Regional Density Mini Panel */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-title-md text-title-md text-on-surface">
                Regional Distribution
              </h2>
              <span className="bg-surface-container px-space-xs py-space-2xs rounded font-code-sm text-code-sm text-outline">
                PAKISTAN
              </span>
            </div>
            <p className="font-body-xs text-body-xs text-outline mt-space-2xs">
              Where the labs in this list are.
            </p>
            <div className="mt-space-md flex flex-col gap-space-sm">
              <div>
                <div className="flex justify-between font-label-sm text-label-sm mb-space-2xs">
                  <span className="text-on-surface">Punjab Province</span>
                  <span className="font-code-sm text-code-sm font-bold text-primary">
                    {Math.round((regionCounts.Punjab / totalRegional) * 100)}% (
                    {regionCounts.Punjab} labs)
                  </span>
                </div>
                <div className="w-full bg-surface-container h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-primary h-full rounded-full"
                    style={{
                      width: `${(regionCounts.Punjab / totalRegional) * 100}%`,
                    }}
                  ></div>
                </div>
              </div>

              <div>
                <div className="flex justify-between font-label-sm text-label-sm mb-space-2xs">
                  <span className="text-on-surface">Sindh Province</span>
                  <span className="font-code-sm text-code-sm font-bold text-secondary">
                    {Math.round((regionCounts.Sindh / totalRegional) * 100)}% (
                    {regionCounts.Sindh} labs)
                  </span>
                </div>
                <div className="w-full bg-surface-container h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-secondary h-full rounded-full"
                    style={{
                      width: `${(regionCounts.Sindh / totalRegional) * 100}%`,
                    }}
                  ></div>
                </div>
              </div>

              <div>
                <div className="flex justify-between font-label-sm text-label-sm mb-space-2xs">
                  <span className="text-on-surface">
                    Islamabad Capital Territory (ICT)
                  </span>
                  <span className="font-code-sm text-code-sm font-bold text-tertiary">
                    {Math.round((regionCounts.ICT / totalRegional) * 100)}% (
                    {regionCounts.ICT} labs)
                  </span>
                </div>
                <div className="w-full bg-surface-container h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-tertiary h-full rounded-full"
                    style={{
                      width: `${(regionCounts.ICT / totalRegional) * 100}%`,
                    }}
                  ></div>
                </div>
              </div>

              <div>
                <div className="flex justify-between font-label-sm text-label-sm mb-space-2xs">
                  <span className="text-on-surface">
                    Khyber Pakhtunkhwa (KP)
                  </span>
                  <span className="font-code-sm text-code-sm font-bold text-outline">
                    {Math.round((regionCounts.KPK / totalRegional) * 100)}% (
                    {regionCounts.KPK} labs)
                  </span>
                </div>
                <div className="w-full bg-surface-container h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-outline h-full rounded-full"
                    style={{
                      width: `${(regionCounts.KPK / totalRegional) * 100}%`,
                    }}
                  ></div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Audit & Governance Mini Log */}
        <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm border border-outline-variant/30 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-title-md text-title-md text-on-surface">
                Latest activity
              </h2>
            </div>
            <p className="font-body-xs text-body-xs text-outline mt-space-2xs">
              The last things done on the platform.
            </p>

            <div className="mt-space-md flex flex-col divide-y divide-outline-variant/20 font-body-sm text-body-sm">
              {(metrics?.recent_audits || []).slice(0, 4).map((audit) => (
                <div
                  key={audit.id}
                  className="py-space-xs flex items-center justify-between"
                >
                  <div className="flex items-center gap-space-xs">
                    <span className="w-2 h-2 rounded-full bg-primary"></span>
                    <span className="font-semibold text-on-surface font-code-sm text-code-sm">
                      {audit.action}
                    </span>
                    <span className="text-outline text-xs break-all">
                      {auditActor(audit)}
                    </span>
                  </div>
                  <span className="font-code-sm text-code-sm text-outline">
                    {audit.at ? formatClock(audit.at) : "--:--"}
                  </span>
                </div>
              ))}
              {(!metrics?.recent_audits ||
                metrics.recent_audits.length === 0) && (
                <div className="py-space-md text-center text-outline">
                  Nothing recorded yet
                </div>
              )}
            </div>
          </div>
          <div className="pt-space-sm border-t border-outline-variant/20 flex justify-end">
            <Link
              to="/platform/audit"
              className="text-primary hover:underline font-label-sm text-label-sm flex items-center gap-1"
            >
              <span>Open the audit log</span>
              <span className="material-symbols-outlined text-[16px]">
                chevron_right
              </span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
