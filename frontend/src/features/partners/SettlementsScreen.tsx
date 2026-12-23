/**
 * Settlements (locked Veyla design, Prompt 2 Phase 2).
 *
 * Replaces the rejected Controls Desk band/KPI strip (fixes D1 "Selected
 * Filter: All" + broken "............" date filter, and D2 dead empty state).
 * Money/status-machine logic is unchanged; design and analytics only.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Download, Plus, Search, X } from "lucide-react";

import { useAuthStore } from "../auth/authStore";
import { useModalContract } from "../controls/modalContract";
import { VeylaToggle } from "../../components/ui/VeylaToggle";
import { VeylaTrendChart } from "../../components/ui/VeylaTrendChart";
import { deltaIsNoise, formatDate, formatMoney } from "../../lib/format";
import { initialsFrom } from "../../lib/initials";
import { ResultsToastHost } from "../results/ResultsToastHost";
import {
  pushErrorToast,
  pushSuccessToast,
} from "../results/resultsNotifications";
import { partnersService } from "./partnersService";
import type {
  ReferralPartner,
  Settlement,
  SettlementStatus,
  SettlementsAnalyticsMetric,
  SettlementsAnalyticsResponse,
} from "./types";
import styles from "./SettlementsScreen.module.css";

const METRICS: SettlementsAnalyticsMetric[] = [
  "loaded",
  "pending",
  "paid",
  "outstanding",
];

const STATUS_TABS: Array<"ALL" | SettlementStatus> = [
  "ALL",
  "DRAFT",
  "APPROVED",
  "SENT",
  "PAID",
  "CANCELLED",
];

function statusPillClass(status: SettlementStatus): string {
  if (status === "APPROVED") return styles.pillApproved ?? "";
  if (status === "SENT") return styles.pillSent ?? "";
  if (status === "PAID") return styles.pillPaid ?? "";
  if (status === "CANCELLED") return styles.pillCancelled ?? "";
  return styles.pillDraft ?? "";
}

function dueDateForPeriod(period: string): string {
  const parts = period.split("-");
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  if (!y || !m) return "—";
  const next = m === 12 ? new Date(y + 1, 0, 1) : new Date(y, m, 1);
  return formatDate(next.toISOString());
}

export function SettlementsScreen(): ReactElement {
  const { t } = useTranslation(["partners", "common"]);
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";

  const [searchParams, setSearchParams] = useSearchParams();
  const rawMetric = searchParams.get("metric");
  const metric: SettlementsAnalyticsMetric = METRICS.includes(
    rawMetric as SettlementsAnalyticsMetric,
  )
    ? (rawMetric as SettlementsAnalyticsMetric)
    : "loaded";
  const compare = searchParams.get("compare") !== "false";

  const updateParams = (
    patch: Partial<{ metric: SettlementsAnalyticsMetric; compare: boolean }>,
  ): void => {
    const next = new URLSearchParams(searchParams);
    if (patch.metric !== undefined) next.set("metric", patch.metric);
    if (patch.compare !== undefined) next.set("compare", String(patch.compare));
    setSearchParams(next);
  };

  const [analytics, setAnalytics] =
    useState<SettlementsAnalyticsResponse | null>(null);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [partners, setPartners] = useState<ReferralPartner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusTab, setStatusTab] = useState<"ALL" | SettlementStatus>("ALL");
  const [search, setSearch] = useState("");
  const [partnerFilter, setPartnerFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [draftBusy, setDraftBusy] = useState(false);

  const [drawerSettlement, setDrawerSettlement] = useState<Settlement | null>(
    null,
  );
  const [drawerDetail, setDrawerDetail] = useState<Settlement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const [anaRes, listRes, partRes] = await Promise.all([
        partnersService.getSettlementsAnalytics({
          metric,
          months: 6,
          compare,
        }),
        partnersService.getSettlements({ limit: 100 }),
        partnersService.getPartners().catch(() => [] as ReferralPartner[]),
      ]);
      setAnalytics(anaRes);
      setSettlements(listRes.results);
      setPartners(partRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common:errors.generic"));
    } finally {
      setLoading(false);
    }
  }, [metric, compare, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "/") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const partnerMap = useMemo(() => {
    const m = new Map<string, ReferralPartner>();
    for (const p of partners) m.set(p.id, p);
    return m;
  }, [partners]);

  const statusCounts = useMemo(() => {
    const counts: Record<"ALL" | SettlementStatus, number> = {
      ALL: settlements.length,
      DRAFT: 0,
      APPROVED: 0,
      SENT: 0,
      PAID: 0,
      CANCELLED: 0,
    };
    for (const s of settlements) {
      counts[s.status] = (counts[s.status] ?? 0) + 1;
    }
    return counts;
  }, [settlements]);

  const filteredSettlements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return settlements.filter((s) => {
      if (statusTab !== "ALL" && s.status !== statusTab) return false;
      if (partnerFilter && s.referral_partner_id !== partnerFilter)
        return false;
      if (monthFilter && s.period !== monthFilter) return false;
      if (!q) return true;
      const partnerName =
        partnerMap.get(s.referral_partner_id)?.name.toLowerCase() ?? "";
      return partnerName.includes(q) || s.period.toLowerCase().includes(q);
    });
  }, [settlements, statusTab, partnerFilter, monthFilter, search, partnerMap]);

  const openDrawer = async (row: Settlement): Promise<void> => {
    setDrawerSettlement(row);
    setDrawerDetail(null);
    try {
      const detail = await partnersService.getSettlement(row.id);
      setDrawerDetail(detail);
    } catch {
      /* keep summary */
    }
  };

  const handleApprove = async (row: Settlement): Promise<void> => {
    try {
      const updated = await partnersService.approveSettlement(
        row.id,
        row.version,
      );
      setSettlements((prev) =>
        prev.map((s) => (s.id === updated.id ? updated : s)),
      );
      pushSuccessToast(t("partners:settlements.toast_approved"));
      void loadAll();
    } catch (err) {
      pushErrorToast(
        err instanceof Error ? err.message : t("common:errors.generic"),
      );
    }
  };

  const handleSend = async (row: Settlement): Promise<void> => {
    try {
      await partnersService.sendSettlement(row.id);
      pushSuccessToast(t("partners:settlements.toast_sent"));
      void loadAll();
    } catch (err) {
      pushErrorToast(
        err instanceof Error ? err.message : t("common:errors.generic"),
      );
    }
  };

  const handleNewDraft = async (): Promise<void> => {
    setDraftBusy(true);
    try {
      const res = await partnersService.createManualDraft();
      if (res.drafted > 0 && res.settlement_ids[0]) {
        pushSuccessToast(
          t("partners:settlements.toast_drafted", { count: res.drafted }),
        );
        navigate(`/settlements/${res.settlement_ids[0]}`);
      } else {
        pushSuccessToast(t("partners:settlements.toast_no_pending"));
        void loadAll();
      }
    } catch (err) {
      pushErrorToast(
        err instanceof Error ? err.message : t("common:errors.generic"),
      );
    } finally {
      setDraftBusy(false);
    }
  };

  const handleExportCsv = (): void => {
    if (!analytics) return;
    const rows = [
      [
        "Month",
        "Partners",
        "Batches",
        "Loaded PKR",
        "Approved",
        "Paid",
        "Outstanding",
      ],
      ...analytics.by_month.map((r) => [
        r.label,
        String(r.partners),
        String(r.batches),
        r.loaded,
        r.approved,
        r.paid,
        r.outstanding,
      ]),
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = `labflow-settlements-${metric}.csv`;
    a.click();
    URL.revokeObjectURL(href);
  };

  const deltaArrow =
    analytics?.delta_pct === null || analytics?.delta_pct === undefined
      ? null
      : analytics.delta_pct >= 0
        ? "↑"
        : "↓";

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <header className={styles.compactHeader}>
        <div>
          <h1 className={styles.pageTitle}>
            {t("partners:settlements.title")}
          </h1>
          <p className={styles.pageSubtitle}>
            {t("partners:settlements.subtitle")}
          </p>
        </div>

        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.neutralBtn}
            onClick={handleExportCsv}
            disabled={!analytics}
          >
            <Download size={15} aria-hidden="true" />
            <span>{t("partners:settlements.export_csv")}</span>
          </button>
          {isOwner && (
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={draftBusy}
              onClick={() => void handleNewDraft()}
            >
              <Plus size={15} aria-hidden="true" />
              <span>{t("partners:settlements.new_draft")}</span>
            </button>
          )}
        </div>
      </header>

      <div
        className={styles.pillGroup}
        role="group"
        aria-label={t("partners:settlements.metric_aria")}
      >
        {METRICS.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={metric === m}
            className={`${styles.metricPill} ${
              metric === m ? styles.metricPillActive : ""
            }`}
            onClick={() => updateParams({ metric: m })}
          >
            {t(`partners:settlements.metric_${m}`)}
          </button>
        ))}
      </div>

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>{error}</span>
          <button
            type="button"
            className={styles.neutralBtn}
            onClick={() => void loadAll()}
          >
            {t("common:actions.retry")}
          </button>
        </div>
      )}

      {loading && !analytics && !error ? (
        <div className={styles.analyticsGrid} aria-busy="true">
          <div className={styles.skeletonBox} />
          <div className={styles.skeletonBox} />
        </div>
      ) : !error && analytics ? (
        <>
          <div className={styles.analyticsGrid}>
            <section className={styles.card}>
              <div>
                <h2 className={styles.cardTitle}>
                  {t(`partners:settlements.metric_${metric}`)}
                </h2>
                <p className={styles.cardSub}>
                  {t("partners:settlements.chart_sub")}
                </p>
              </div>

              <VeylaTrendChart
                series={analytics.series.map((p) => ({
                  label: p.label,
                  value: p.value,
                }))}
                previousSeries={analytics.previous_series.map((p) => ({
                  label: p.label,
                  value: p.value,
                }))}
                compare={compare}
                unitSuffix=" PKR"
                ariaLabel={t(`partners:settlements.metric_${metric}`)}
              />

              <div className={styles.compareRow}>
                <span>{t("partners:settlements.compare_label")}</span>
                <VeylaToggle
                  checked={compare}
                  label={t("partners:settlements.compare_label")}
                  onChange={(next) => updateParams({ compare: next })}
                />
              </div>
            </section>

            <div className={styles.sideCol}>
              <section className={styles.tealKpiCard}>
                <span className={styles.tealKpiLabel}>
                  {t("partners:settlements.kpi_total_6m")}
                </span>
                <span className={styles.tealKpiValue}>
                  <bdi dir="ltr">{formatMoney(analytics.total)}</bdi>
                </span>
                <span className={styles.tealKpiDelta}>
                  {analytics.delta_pct !== null && deltaArrow ? (
                    <bdi dir="ltr">
                      {deltaIsNoise(analytics.delta_pct)
                        ? `${deltaArrow} ${formatMoney(
                            Math.abs(
                              Number(analytics.total) -
                                Number(analytics.previous_total),
                            ).toFixed(2),
                          )} `
                        : `${deltaArrow} ${Math.abs(analytics.delta_pct)}% `}
                      {t("partners:settlements.vs_prev_6m", {
                        prev: formatMoney(analytics.previous_total),
                      })}
                    </bdi>
                  ) : (
                    t("partners:settlements.vs_prev_6m_none")
                  )}
                </span>
              </section>

              <section className={styles.extremesCard}>
                <div className={styles.extremeRow}>
                  <div>
                    <div className={styles.extremeLabel}>
                      {t("partners:settlements.best_month")}
                    </div>
                    {analytics.best_month && (
                      <div className={styles.extremeDate}>
                        <bdi dir="ltr">{analytics.best_month.label}</bdi>
                      </div>
                    )}
                  </div>
                  <div className={styles.extremeVal}>
                    {analytics.best_month ? (
                      <bdi dir="ltr" className={styles.moneyMono}>
                        {formatMoney(analytics.best_month.value)}
                      </bdi>
                    ) : (
                      t("common:empty.no_data")
                    )}
                  </div>
                </div>

                <div className={styles.extremeRow}>
                  <div>
                    <div className={styles.extremeLabel}>
                      {t("partners:settlements.hardest_month")}
                    </div>
                    {analytics.hardest_month && (
                      <div className={styles.extremeDate}>
                        <bdi dir="ltr">{analytics.hardest_month.label}</bdi>
                      </div>
                    )}
                  </div>
                  <div className={styles.extremeVal}>
                    {analytics.hardest_month ? (
                      <bdi dir="ltr" className={styles.moneyMono}>
                        {formatMoney(analytics.hardest_month.value)}
                      </bdi>
                    ) : (
                      t("common:empty.no_data")
                    )}
                  </div>
                </div>
              </section>
            </div>
          </div>

          <section className={styles.tableCard}>
            <h2 className={styles.cardTitle}>
              {t("partners:settlements.month_by_month")}
            </h2>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{t("partners:settlements.col_month")}</th>
                  <th scope="col">{t("partners:settlements.col_partners")}</th>
                  <th scope="col">{t("partners:settlements.col_batches")}</th>
                  <th scope="col" className={styles.amountCol}>
                    {t("partners:settlements.col_loaded")}
                  </th>
                  <th scope="col" className={styles.amountCol}>
                    {t("partners:settlements.col_approved")}
                  </th>
                  <th scope="col" className={styles.amountCol}>
                    {t("partners:settlements.col_paid")}
                  </th>
                  <th scope="col" className={styles.amountCol}>
                    {t("partners:settlements.col_outstanding")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {analytics.by_month.map((m) => (
                  <tr key={m.period}>
                    <td>
                      <bdi dir="ltr">{m.label}</bdi>
                    </td>
                    <td>
                      <bdi dir="ltr">{m.partners}</bdi>
                    </td>
                    <td>
                      <bdi dir="ltr">{m.batches}</bdi>
                    </td>
                    <td className={styles.amountCol}>
                      <bdi dir="ltr" className={styles.moneyMono}>
                        {formatMoney(m.loaded)}
                      </bdi>
                    </td>
                    <td className={styles.amountCol}>
                      <bdi dir="ltr" className={styles.moneyMono}>
                        {formatMoney(m.approved)}
                      </bdi>
                    </td>
                    <td className={styles.amountCol}>
                      <bdi dir="ltr" className={styles.moneyMono}>
                        {formatMoney(m.paid)}
                      </bdi>
                    </td>
                    <td className={styles.amountCol}>
                      <bdi dir="ltr" className={styles.moneyMono}>
                        {formatMoney(m.outstanding)}
                      </bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className={styles.tableNote}>
              {t("partners:settlements.outstanding_note")}
            </p>
          </section>
        </>
      ) : null}

      {!error && !loading && settlements.length === 0 ? (
        <section className={styles.emptyGuideCard}>
          <h2 className={styles.cardTitle}>
            {t("partners:settlements.empty_title")}
          </h2>
          <ol className={styles.stepsList}>
            <li>{t("partners:settlements.step_1")}</li>
            <li>{t("partners:settlements.step_2")}</li>
            <li>{t("partners:settlements.step_3")}</li>
          </ol>
          {analytics?.next_draft_at && (
            <p className={styles.nextDraftNote}>
              {t("partners:settlements.next_draft", {
                date: formatDate(analytics.next_draft_at),
              })}
            </p>
          )}
          <div className={styles.headerActions}>
            <Link to="/partners" className={styles.neutralBtn}>
              {t("partners:settlements.view_partners")}
            </Link>
            <Link to="/partners/ledger" className={styles.neutralBtn}>
              {t("partners:settlements.view_ledger")}
            </Link>
          </div>
        </section>
      ) : !error && !loading ? (
        <section className={styles.tableCard}>
          <nav className={styles.tabRow} role="tablist">
            {STATUS_TABS.map((st) => (
              <button
                key={st}
                type="button"
                role="tab"
                aria-selected={statusTab === st}
                className={`${styles.tab} ${
                  statusTab === st ? styles.tabActive : ""
                }`}
                onClick={() => setStatusTab(st)}
              >
                {t(`partners:settlements.tab_${st.toLowerCase()}`, {
                  count: statusCounts[st],
                })}
              </button>
            ))}
          </nav>

          <div className={styles.toolbar}>
            <div className={styles.searchWrap}>
              <span className={styles.searchIcon}>
                <Search size={15} aria-hidden="true" />
              </span>
              <input
                ref={searchRef}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("partners:settlements.search_placeholder")}
                aria-label={t("partners:settlements.search_placeholder")}
                className={styles.searchInput}
              />
            </div>

            <select
              aria-label={t("partners:settlements.filter_partner")}
              value={partnerFilter}
              onChange={(e) => setPartnerFilter(e.target.value)}
              className={styles.filterSelect}
            >
              <option value="">{t("partners:settlements.all_partners")}</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              aria-label={t("partners:settlements.filter_month")}
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className={styles.filterSelect}
            >
              <option value="">{t("partners:settlements.all_months")}</option>
              {Array.from(
                new Set([
                  ...(analytics?.by_month.map((m) => m.period) ?? []),
                  ...settlements.map((s) => s.period),
                ]),
              )
                .sort((a, b) => b.localeCompare(a))
                .map((period) => (
                  <option key={period} value={period}>
                    {period}
                  </option>
                ))}
            </select>
          </div>

          {filteredSettlements.length === 0 ? (
            <div className={styles.compareRow}>
              <span>{t("partners:settlements.empty_filtered")}</span>
              <button
                type="button"
                className={styles.neutralBtn}
                onClick={() => {
                  setStatusTab("ALL");
                  setSearch("");
                  setPartnerFilter("");
                  setMonthFilter("");
                }}
              >
                {t("partners:settlements.clear_filters")}
              </button>
            </div>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{t("partners:settlements.col_partner")}</th>
                  <th scope="col">{t("partners:settlements.col_batch")}</th>
                  <th scope="col" className={styles.amountCol}>
                    {t("common:labels.amount")}
                  </th>
                  <th scope="col">{t("common:labels.status")}</th>
                  <th scope="col">{t("partners:settlements.col_due_date")}</th>
                  <th scope="col">{t("common:labels.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {filteredSettlements.map((row) => {
                  const pName =
                    partnerMap.get(row.referral_partner_id)?.name ??
                    t("partners:settlements.partner_fallback");
                  return (
                    <tr
                      key={row.id}
                      className={styles.tableRowClick}
                      onClick={() => void openDrawer(row)}
                    >
                      <td>
                        <div className={styles.partnerCell}>
                          <span className={styles.avatar} aria-hidden="true">
                            {initialsFrom(pName)}
                          </span>
                          <span>{pName}</span>
                        </div>
                      </td>
                      <td>
                        <bdi dir="ltr">{row.period}</bdi>
                      </td>
                      <td className={styles.amountCol}>
                        <bdi dir="ltr" className={styles.moneyMono}>
                          {formatMoney(row.total)}
                        </bdi>
                      </td>
                      <td>
                        <span
                          className={`${styles.statusPill} ${statusPillClass(
                            row.status,
                          )}`}
                        >
                          {t(
                            `common:status.settlement.${row.status.toLowerCase()}`,
                          )}
                        </span>
                      </td>
                      <td>
                        <bdi dir="ltr">{dueDateForPeriod(row.period)}</bdi>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div className={styles.rowActions}>
                          <Link
                            to={`/settlements/${row.id}`}
                            className={styles.neutralBtn}
                          >
                            {t("common:actions.view")}
                          </Link>
                          {isOwner && row.status === "DRAFT" && (
                            <button
                              type="button"
                              className={styles.primaryBtn}
                              onClick={() => void handleApprove(row)}
                            >
                              {t("partners:settlements.approve")}
                            </button>
                          )}
                          {isOwner &&
                            (row.status === "APPROVED" ||
                              row.status === "SENT") && (
                              <button
                                type="button"
                                className={styles.neutralBtn}
                                onClick={() => void handleSend(row)}
                              >
                                {t("partners:settlements.send_pdf")}
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      ) : null}

      {drawerSettlement && (
        <SettlementPreviewDrawer
          settlement={drawerDetail ?? drawerSettlement}
          partnerName={
            partnerMap.get(drawerSettlement.referral_partner_id)?.name ??
            t("partners:settlements.partner_fallback")
          }
          onClose={() => setDrawerSettlement(null)}
        />
      )}
    </div>
  );
}

function SettlementPreviewDrawer({
  settlement,
  partnerName,
  onClose,
}: {
  settlement: Settlement;
  partnerName: string;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation(["partners", "common"]);
  const panelRef = useRef<HTMLDivElement>(null);
  useModalContract(true, onClose, panelRef);

  const steps = [
    {
      key: "drafted",
      label: t("partners:settlements.step_drafted"),
      at: settlement.created_at,
      done: true,
    },
    {
      key: "approved",
      label: t("partners:settlements.step_approved"),
      at: settlement.approved_at,
      done: Boolean(settlement.approved_at),
    },
    {
      key: "sent",
      label: t("partners:settlements.step_sent"),
      at: null,
      done: settlement.status === "SENT" || settlement.status === "PAID",
    },
    {
      key: "paid",
      label: t("partners:settlements.step_paid"),
      at: null,
      done: settlement.status === "PAID",
    },
  ];

  return (
    <div
      className={styles.drawerBackdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={partnerName}
        className={styles.drawerPanel}
      >
        <div className={styles.drawerHeader}>
          <div>
            <h2 className={styles.cardTitle}>{partnerName}</h2>
            <p className={styles.cardSub}>
              <bdi dir="ltr">{settlement.period}</bdi> ·{" "}
              <bdi dir="ltr" className={styles.moneyMono}>
                {formatMoney(settlement.total)}
              </bdi>
            </p>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label={t("common:actions.close")}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <ul className={styles.timeline}>
          {steps.map((st) => (
            <li key={st.key} className={styles.timelineItem}>
              <span
                className={`${styles.timelineDot} ${
                  !st.done ? styles.timelineDotPending : ""
                }`}
                aria-hidden="true"
              />
              <div>
                <div>{st.label}</div>
                <div className={styles.muted}>
                  {st.at ? (
                    <bdi dir="ltr">{formatDate(st.at)}</bdi>
                  ) : st.done ? (
                    t("common:labels.yes")
                  ) : (
                    t("partners:settlements.not_yet")
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>

        {settlement.lines && settlement.lines.length > 0 && (
          <div>
            <h3 className={styles.cardTitle}>
              {t("partners:settlements.lines_title")}
            </h3>
            <table className={styles.table}>
              <tbody>
                {settlement.lines.map((ln) => (
                  <tr key={ln.id}>
                    <td>
                      <bdi dir="ltr">{ln.entry_period}</bdi>
                    </td>
                    <td className={styles.amountCol}>
                      <bdi dir="ltr" className={styles.moneyMono}>
                        {formatMoney(ln.amount)}
                      </bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div>
          <Link
            to={`/settlements/${settlement.id}`}
            className={styles.primaryBtn}
          >
            {t("partners:settlements.open_full_detail")}
          </Link>
        </div>
      </div>
    </div>
  );
}
export default SettlementsScreen;
