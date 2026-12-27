import { useCallback, useEffect, useRef, useState } from "react";
import { formatDateTime } from "../../lib/format";
import { auditActor } from "./audit";
import { platformService } from "./platformService";
import type { AuditEntry } from "./types";

/** What the filter offers. The server takes any action name. */
const ACTIONS: ReadonlyArray<{ group: string; actions: readonly string[] }> = [
  {
    group: "Labs",
    actions: [
      "tenant.created",
      "tenant.provisioned",
      "tenant.provisioning_failed",
      "tenant.suspended",
      "tenant.reactivated",
      "tenant.offboarding_started",
      "tenant.schema_dropped",
      "tenant.owner_enrollment_issued",
      "tenant.owner_totp_reset",
    ],
  },
  {
    group: "Subscriptions and payments",
    actions: [
      "subscription.changed",
      "subscription.past_due",
      "payment.recorded",
      "plan.changed",
    ],
  },
  {
    group: "Access and settings",
    actions: [
      "role.enabled",
      "role.disabled",
      "role.updated",
      "settings.updated",
    ],
  },
  {
    group: "Operators",
    actions: [
      "user.invited",
      "user.disabled",
      "auth.login_succeeded",
      "auth.login_failed",
      "auth.session_refreshed",
    ],
  },
  { group: "Other", actions: ["demo_request.updated", "failure.retried"] },
];

export function AuditLogScreen() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [audits, setAudits] = useState<AuditEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // An answer to filters that have changed since is thrown away.
  const latestLoad = useRef(0);

  // Filters
  const [actionFilter, setActionFilter] = useState("");
  const [tenantFilter, setTenantFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const loadAudits = useCallback(
    async (cursor?: string) => {
      const load = ++latestLoad.current;
      const isLatest = () => load === latestLoad.current;
      const setBusy = cursor ? setLoadingMore : setLoading;
      try {
        setBusy(true);
        setError(null);
        const res = await platformService.getAuditLog({
          action: actionFilter || undefined,
          tenant_id: tenantFilter.trim() || undefined,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          cursor,
        });
        if (!isLatest()) return;
        setAudits((shown) => (cursor ? [...shown, ...res.audit] : res.audit));
        setNextCursor(res.next_cursor);
      } catch (e: unknown) {
        if (!isLatest()) return;
        setError(
          e instanceof Error ? e.message : "The audit log could not be loaded.",
        );
      } finally {
        if (isLatest()) setLoading(false);
        setLoadingMore(false);
      }
    },
    [actionFilter, tenantFilter, startDate, endDate],
  );

  useEffect(() => {
    void loadAudits();
  }, [loadAudits]);

  const getActionBadge = (action: string) => {
    if (/suspended|disabled|failed|offboarding|dropped|past_due/.test(action)) {
      return (
        <span className="px-2 py-0.5 bg-error-container text-on-error-container font-code-sm text-xs font-bold rounded">
          {action}
        </span>
      );
    }
    if (action.includes("payment")) {
      return (
        <span className="px-2 py-0.5 bg-primary-fixed text-on-primary-fixed font-code-sm text-xs font-bold rounded">
          {action}
        </span>
      );
    }
    if (/plan|settings|subscription/.test(action)) {
      return (
        <span className="px-2 py-0.5 bg-secondary-container text-on-secondary-container font-code-sm text-xs font-bold rounded">
          {action}
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 bg-surface-container-high text-on-surface font-code-sm text-xs font-bold rounded">
        {action}
      </span>
    );
  };

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Breadcrumb & Header */}
      <div className="flex flex-col gap-space-2xs">
        <div className="flex items-center gap-space-xs text-outline font-label-sm text-label-sm">
          <span>Platform</span>
          <span className="material-symbols-outlined text-[14px]">
            chevron_right
          </span>
          <span className="text-primary font-semibold">Audit Log</span>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-space-md mt-space-xs">
          <div>
            <div className="flex flex-wrap items-center gap-space-xs">
              <h1 className="font-headline-xl text-headline-xl text-on-surface tracking-tight font-extrabold">
                Platform audit log
              </h1>
              <span className="px-2 py-0.5 bg-primary-fixed text-on-primary-fixed font-code-sm text-xs font-bold uppercase rounded flex items-center gap-1">
                <span className="material-symbols-outlined text-[14px]">
                  lock
                </span>
                Append-only
              </span>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              What operators and LabFlow itself did on the platform. All times
              are Pakistan time (PKT).
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadAudits()}
            className="h-8 px-space-sm bg-surface-container-low hover:bg-surface-container text-on-surface rounded font-label-sm text-label-sm flex items-center gap-1 transition-colors self-start md:self-auto shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]">
              refresh
            </span>
            Refresh
          </button>
        </div>
      </div>

      {/* Filter Ribbon */}
      <div className="bg-surface-container-lowest p-space-md rounded shadow-sm flex flex-col md:flex-row items-center justify-between gap-space-sm">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-space-sm w-full md:w-auto flex-1">
          <select
            aria-label="Action"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="h-8 bg-surface-container-low px-2 font-body-sm text-body-sm text-on-surface rounded border border-outline-variant/40 focus:outline-none focus:border-primary cursor-pointer"
          >
            <option value="">All actions</option>
            {ACTIONS.map(({ group, actions }) => (
              <optgroup key={group} label={group}>
                {actions.map((action) => (
                  <option key={action} value={action}>
                    {action}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <input
            type="text"
            placeholder="Lab ID"
            aria-label="Lab ID"
            value={tenantFilter}
            onChange={(e) => setTenantFilter(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void loadAudits()}
            className="h-8 bg-surface-container-low px-3 font-code-sm text-code-sm text-on-surface rounded border border-outline-variant/40 focus:outline-none focus:border-primary"
          />

          <input
            type="date"
            lang="en-GB"
            aria-label="From date"
            title="From (Pakistan time)"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="h-8 bg-surface-container-low px-2 font-code-sm text-xs text-on-surface rounded border border-outline-variant/40 focus:outline-none focus:border-primary cursor-pointer"
          />

          <input
            type="date"
            lang="en-GB"
            aria-label="To date"
            title="To, that whole day (Pakistan time)"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="h-8 bg-surface-container-low px-2 font-code-sm text-xs text-on-surface rounded border border-outline-variant/40 focus:outline-none focus:border-primary cursor-pointer"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            setActionFilter("");
            setTenantFilter("");
            setStartDate("");
            setEndDate("");
          }}
          className="font-body-xs text-body-xs text-primary hover:underline font-semibold flex items-center gap-0.5 whitespace-nowrap self-end md:self-center"
        >
          <span className="material-symbols-outlined text-[14px]">refresh</span>
          Reset Filters
        </button>
      </div>

      {/* Audit Timeline Table */}
      <div className="bg-surface-container-lowest shadow-sm rounded overflow-hidden flex flex-col">
        {loading ? (
          <div className="p-12 text-center text-outline">
            <span className="inline-block w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin mb-2" />
            <p className="font-body-sm text-body-sm">Loading the audit log…</p>
          </div>
        ) : error ? (
          <div className="p-8 text-center text-error bg-error/5">
            <span className="material-symbols-outlined text-[32px] mb-1">
              error
            </span>
            <p className="font-title-sm text-title-sm font-bold">{error}</p>
          </div>
        ) : audits.length === 0 ? (
          <div className="p-12 text-center text-outline">
            <span className="material-symbols-outlined text-[36px] text-outline/50 mb-2">
              history_edu
            </span>
            <p className="font-title-sm text-title-sm text-on-surface font-semibold">
              Nothing was recorded that matches
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low h-9 font-label-sm text-label-sm text-outline uppercase tracking-wider">
                  <th className="px-3 py-1 font-semibold">Time (PKT)</th>
                  <th className="px-3 py-1 font-semibold">Actor</th>
                  <th className="px-3 py-1 font-semibold">Action</th>
                  <th className="px-3 py-1 font-semibold">On</th>
                  <th className="px-3 py-1 font-semibold">Before and after</th>
                  <th className="px-3 py-1 font-semibold text-right">
                    From IP
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container-high font-body-sm text-body-sm text-on-surface">
                {audits.map((a) => (
                  <tr
                    key={a.id}
                    className="h-12 hover:bg-surface-container-low transition-colors"
                  >
                    <td className="px-3 py-2 font-code-sm text-xs text-outline whitespace-nowrap">
                      {formatDateTime(a.at)}
                    </td>
                    <td className="px-3 py-2 font-code-sm text-xs font-semibold text-on-surface">
                      {auditActor(a)}
                    </td>
                    <td className="px-3 py-2">{getActionBadge(a.action)}</td>
                    <td className="px-3 py-2 font-code-sm text-xs text-outline">
                      <span className="font-semibold text-on-surface">
                        {a.entity_type}
                      </span>
                      <span className="block text-[11px] truncate max-w-[120px]">
                        {a.entity_id}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-code-sm text-xs max-w-lg">
                      <div className="flex flex-col gap-0.5">
                        {a.before && Object.keys(a.before).length > 0 && (
                          <div
                            className="text-outline truncate"
                            title={JSON.stringify(a.before)}
                          >
                            <span className="font-bold text-error">-</span>{" "}
                            {JSON.stringify(a.before)}
                          </div>
                        )}
                        {a.after && Object.keys(a.after).length > 0 && (
                          <div
                            className="text-on-surface font-semibold truncate"
                            title={JSON.stringify(a.after)}
                          >
                            <span className="font-bold text-primary">+</span>{" "}
                            {JSON.stringify(a.after)}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-code-sm text-xs text-outline">
                      {a.ip ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="p-space-sm bg-surface-container-low/50 border-t border-surface-container flex flex-wrap items-center justify-between gap-space-sm font-body-xs text-body-xs text-outline">
          <span>
            LabFlow can add entries but cannot change or delete them: the
            database does not give it that right. Routine session renewals are
            hidden; choose auth.session_refreshed to see them.
          </span>
          {nextCursor && !loading ? (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadAudits(nextCursor)}
              className="h-8 px-space-md bg-surface-container-lowest border border-outline-variant/60 text-on-surface rounded font-label-sm text-label-sm disabled:opacity-50"
            >
              {loadingMore ? "Loading…" : "Load older entries"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
