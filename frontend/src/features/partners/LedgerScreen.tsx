import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowDownToLine,
  ChevronRight,
  Lock,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { messageForError } from "../../lib/errors";
import {
  formatDateTime,
  formatMoney,
  formatMonth,
  formatPercent,
  statusLabel,
} from "../../lib/format";
import { partnerRef } from "../../lib/refs";
import {
  ControlsDetailDrawer,
  ControlsKpiStrip,
  ControlsTimeline,
  type KpiItem,
  type TimelineStep,
} from "../controls/ControlsPrimitives";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { PartnerApiError, partnersService } from "./partnersService";
import type {
  ReferralPartner,
  ShareLedgerEntry,
  ShareLedgerResponse,
} from "./types";
import styles from "./LedgerScreen.module.css";

export const LedgerScreen: React.FC = () => {
  const { t, i18n } = useTranslation(["partners", "common"]);
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const [searchParams, setSearchParams] = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const initialPartnerId = searchParams.get("partner_id") || "";
  const initialPeriod = searchParams.get("period") || "";
  const initialRuleId = searchParams.get("rule_id") || "";

  const [entries, setEntries] = useState<ShareLedgerEntry[]>([]);
  const [totals, setTotals] = useState<{ count: number; amount: string }>({
    count: 0,
    amount: "0.00",
  });
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [partners, setPartners] = useState<ReferralPartner[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedPartnerId, setSelectedPartnerId] =
    useState<string>(initialPartnerId);
  const [selectedPeriod, setSelectedPeriod] = useState<string>(initialPeriod);
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [drawerEntry, setDrawerEntry] = useState<ShareLedgerEntry | null>(null);
  const drawerTriggerRef = useRef<HTMLElement | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    let isMounted = true;
    partnersService
      .getPartners()
      .then((data) => {
        if (isMounted) setPartners(data);
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  const fetchLedger = useCallback(
    async (cursor?: string): Promise<void> => {
      const trimmedPeriod = selectedPeriod.trim();
      if (trimmedPeriod && !/^\d{4}-\d{2}$/.test(trimmedPeriod)) {
        return;
      }
      const reqId = ++reqIdRef.current;
      const isInitial = !cursor;
      if (isInitial) {
        setIsLoading(true);
        setErrorMsg(null);
      } else {
        setIsLoadingMore(true);
      }

      try {
        const response: ShareLedgerResponse =
          await partnersService.getShareLedger({
            partner_id: selectedPartnerId || undefined,
            period: trimmedPeriod || undefined,
            rule_id: initialRuleId || undefined,
            cursor: cursor || undefined,
            limit: 50,
          });
        if (reqId !== reqIdRef.current) return;

        if (isInitial) {
          setEntries(response.results);
          setTotals(response.totals);
          setErrorMsg(null);
        } else {
          setEntries((prev) => [...prev, ...response.results]);
        }
        setNextCursor(response.next_cursor);
      } catch (err: unknown) {
        if (reqId !== reqIdRef.current) return;
        setErrorMsg(
          err instanceof PartnerApiError
            ? messageForError(err, t)
            : t("partners:errors.load_ledger"),
        );
      } finally {
        if (reqId === reqIdRef.current) {
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [selectedPartnerId, selectedPeriod, initialRuleId, t],
  );

  useEffect(() => {
    fetchLedger();
  }, [fetchLedger]);

  const handlePartnerChange = (partnerId: string) => {
    setSelectedPartnerId(partnerId);
    const newParams = new URLSearchParams(searchParams);
    if (partnerId) {
      newParams.set("partner_id", partnerId);
    } else {
      newParams.delete("partner_id");
    }
    setSearchParams(newParams);
  };

  const handlePeriodChange = (period: string) => {
    setSelectedPeriod(period);
    const newParams = new URLSearchParams(searchParams);
    if (period) {
      newParams.set("period", period);
    } else {
      newParams.delete("period");
    }
    setSearchParams(newParams);
  };

  const resetFilters = () => {
    setSelectedPartnerId("");
    setSelectedPeriod("");
    setSearchTerm("");
    setSearchParams(new URLSearchParams());
  };

  const handleExportCsv = () => {
    // CSV headers stay English (finance export, not screen copy).
    const headers = [
      "ID",
      "Created At",
      "Payment ID",
      "Partner Name",
      "Basis Amount (PKR)",
      "Percent Applied",
      "Commission (PKR)",
      "Period",
      "Settlement Status",
      "Settlement Period",
    ];

    const rows = entries.map((e) => [
      e.id,
      e.created_at,
      e.payment_id,
      `"${e.referral_partner_name.replace(/"/g, '""')}"`,
      e.basis_amount,
      e.percent_applied,
      e.amount,
      e.period,
      e.settlement ? e.settlement.status : "UNSETTLED",
      e.settlement ? e.settlement.period : "",
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `revenue-share-ledger-${selectedPeriod || "all"}-${Date.now()}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredEntries = useMemo(() => {
    if (!searchTerm.trim()) return entries;
    const term = searchTerm.toLowerCase();
    return entries.filter(
      (e) =>
        (e.invoice_number ?? "").toLowerCase().includes(term) ||
        e.payment_id.toLowerCase().includes(term) ||
        e.referral_partner_name.toLowerCase().includes(term) ||
        e.id.toLowerCase().includes(term),
    );
  }, [entries, searchTerm]);

  const settledCount = useMemo(
    () => entries.filter((e) => e.settlement !== null).length,
    [entries],
  );
  const unsettledCount = useMemo(
    () => entries.filter((e) => e.settlement === null).length,
    [entries],
  );

  const kpis: KpiItem[] = [
    {
      key: "recorded_shares",
      label: t("partners:ledger.recorded_shares"),
      value: (
        <bdi dir="ltr" className={styles.moneyMono}>
          {formatMoney(totals.amount, lang)}
        </bdi>
      ),
      hint: t("partners:ledger.total_entries", { n: totals.count }),
    },
    {
      key: "filtered_period",
      label: t("partners:ledger.filtered_period"),
      value: selectedPeriod ? (
        <bdi dir="ltr">{formatMonth(selectedPeriod)}</bdi>
      ) : (
        t("partners:ledger.all_periods")
      ),
      hint: selectedPartnerId
        ? partners.find((p) => p.id === selectedPartnerId)?.name ||
          t("partners:ledger.partner_filtered")
        : t("partners:ledger.all_partners"),
    },
    {
      key: "settlement_status",
      label: t("partners:ledger.settlement_status"),
      value: t("partners:ledger.unsettled_count", { n: unsettledCount }),
      hint: t("partners:ledger.linked_settlements", { n: settledCount }),
      tone: unsettledCount > 0 ? "warning" : "success",
    },
  ];

  const drawerTimeline: TimelineStep[] = drawerEntry
    ? [
        {
          key: "recorded",
          label: t("partners:ledger.step_recorded"),
          timestamp: formatDateTime(drawerEntry.created_at),
          done: true,
        },
        {
          key: "linked",
          label: t("partners:ledger.step_linked"),
          timestamp: drawerEntry.settlement
            ? formatMonth(drawerEntry.settlement.period)
            : undefined,
          done: drawerEntry.settlement !== null,
        },
        {
          key: "paid",
          label: t("partners:ledger.step_paid"),
          done: drawerEntry.settlement?.status === "PAID",
        },
      ]
    : [];

  return (
    <div className={styles.page}>
      <ResultsToastHost />
      <main className={styles.main}>
        <nav
          className={styles.breadcrumb}
          aria-label={t("common:nav.management")}
        >
          <span>{t("common:nav.management")}</span>
          <ChevronRight className={styles.breadcrumbSep} aria-hidden="true" />
          <Link to="/partners" className={styles.breadcrumbLink}>
            {t("partners:nav.partners")}
          </Link>
          <ChevronRight className={styles.breadcrumbSep} aria-hidden="true" />
          <span className={styles.breadcrumbCurrent}>
            {t("partners:nav.share_ledger")}
          </span>
        </nav>

        <header className={styles.flatHeader}>
          <div className={styles.flatHeaderLeft}>
            <h1 className={styles.flatTitle}>{t("partners:ledger.title")}</h1>
            <p className={styles.flatSubtitle}>
              {t("partners:ledger.subtitle")} ·{" "}
              <span className={styles.flatSummary}>
                {t("partners:ledger.showing_entries", {
                  shown: filteredEntries.length,
                  total: totals.count,
                })}
              </span>
            </p>
          </div>
          <div className={styles.headerActions}>
            <div className={styles.lockChip}>
              <Lock size={14} aria-hidden="true" />
              <span>{t("partners:ledger.audit_lock")}</span>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredEntries.length === 0}
              className={styles.secondaryBtn}
            >
              <ArrowDownToLine size={14} aria-hidden="true" />
              <span>{t("partners:ledger.export_csv")}</span>
            </button>
          </div>
        </header>

        <div className={styles.complianceBanner}>
          <ShieldCheck className={styles.complianceIcon} aria-hidden="true" />
          <div>
            <p className={styles.complianceTitle}>
              {t("partners:ledger.compliance_title")}
            </p>
            <p className={styles.complianceBody}>
              {t("partners:ledger.compliance_body")}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className={styles.errorBanner} role="alert">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => fetchLedger()}
              className={styles.retryBtn}
            >
              {t("common:actions.retry")}
            </button>
          </div>
        )}

        <ControlsKpiStrip items={kpis} />

        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <Search className={styles.searchIcon} aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder={t("partners:ledger.search_placeholder")}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`${styles.input} ${styles.searchInput}`}
            />
          </div>

          <div className={styles.partnerFilter}>
            <select
              aria-label={t("partners:ledger.filter_partner_aria")}
              value={selectedPartnerId}
              onChange={(e) => handlePartnerChange(e.target.value)}
              className={styles.select}
            >
              <option value="">
                {t("partners:ledger.all_partners_option")}
              </option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.periodFilter}>
            <input
              type="text"
              placeholder={t("partners:ledger.period_placeholder")}
              value={selectedPeriod}
              onChange={(e) => handlePeriodChange(e.target.value)}
              className={`${styles.input} ${styles.monoInput}`}
            />
          </div>

          {(selectedPartnerId || selectedPeriod || searchTerm) && (
            <button
              type="button"
              onClick={resetFilters}
              className={styles.resetBtn}
              title={t("partners:ledger.reset_filters")}
              aria-label={t("partners:ledger.reset_filters")}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className={styles.tableCard}>
          {isLoading ? (
            <div
              className={styles.skeletonList}
              aria-label={t("partners:ledger.loading")}
            >
              <div className={styles.skeletonRow} />
              <div className={styles.skeletonRow} />
              <div className={styles.skeletonRow} />
              <span className={styles.loadingState}>
                {t("partners:ledger.loading")}
              </span>
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className={styles.emptyState}>
              <p className={styles.emptyTitle}>{t("partners:ledger.empty")}</p>
              <p className={styles.emptyGuidance}>
                {t("partners:ledger.empty_guidance")}
              </p>
              <div className={styles.emptyActions}>
                <Link to="/partners" className={styles.secondaryBtn}>
                  {t("partners:ledger.view_partners")}
                </Link>
                <Link to="/settlements" className={styles.secondaryBtn}>
                  {t("partners:ledger.view_settlements")}
                </Link>
              </div>
            </div>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr className={styles.theadRow}>
                    <th className={styles.th}>
                      {t("partners:ledger.date_time")}
                    </th>
                    <th className={styles.th}>
                      {t("partners:ledger.payment_ref")}
                    </th>
                    <th className={styles.th}>
                      {t("partners:ledger.partner")}
                    </th>
                    <th className={`${styles.th} ${styles.thEnd}`}>
                      {t("partners:ledger.basis_amount")}
                    </th>
                    <th className={`${styles.th} ${styles.thEnd}`}>
                      {t("partners:ledger.rate")}
                    </th>
                    <th className={`${styles.th} ${styles.thEnd}`}>
                      {t("partners:ledger.commission")}
                    </th>
                    <th className={`${styles.th} ${styles.thCenter}`}>
                      {t("partners:ledger.settlement")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEntries.map((entry) => {
                    const formattedDate = formatDateTime(entry.created_at);
                    const paymentRefLabel =
                      entry.invoice_number || entry.payment_id;
                    const partnerSlug = partnerRef({
                      id: entry.referral_partner_id,
                      name: entry.referral_partner_name,
                    });

                    return (
                      <tr
                        key={entry.id}
                        className={styles.row}
                        data-testid={`ledger-row-${entry.id}`}
                        tabIndex={0}
                        onClick={(e) => {
                          drawerTriggerRef.current = e.currentTarget;
                          setDrawerEntry(entry);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            drawerTriggerRef.current = e.currentTarget;
                            setDrawerEntry(entry);
                          }
                        }}
                      >
                        <td className={`${styles.td} ${styles.tdMono}`}>
                          <bdi dir="ltr">{formattedDate}</bdi>
                        </td>
                        <td
                          className={`${styles.td} ${styles.tdMono} ${styles.tdPrimary}`}
                        >
                          <bdi dir="ltr">{paymentRefLabel}</bdi>
                        </td>
                        <td className={styles.td}>
                          <Link
                            to={`/partners/${partnerSlug}`}
                            className={styles.partnerLink}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {entry.referral_partner_name}
                          </Link>
                        </td>
                        <td
                          className={`${styles.td} ${styles.tdMono} ${styles.tdEnd} ${styles.tdPrimary}`}
                        >
                          <bdi dir="ltr" className={styles.moneyMono}>
                            {formatMoney(entry.basis_amount, lang)}
                          </bdi>
                        </td>
                        <td
                          className={`${styles.td} ${styles.tdMono} ${styles.tdEnd}`}
                        >
                          <bdi dir="ltr">
                            {formatPercent(entry.percent_applied)}
                          </bdi>
                        </td>
                        <td
                          className={`${styles.td} ${styles.tdMono} ${styles.tdEnd} ${styles.tdPrimary}`}
                        >
                          <bdi dir="ltr" className={styles.moneyMono}>
                            {formatMoney(entry.amount, lang)}
                          </bdi>
                        </td>
                        <td className={`${styles.td} ${styles.tdCenter}`}>
                          {entry.settlement ? (
                            <Link
                              to={`/settlements/${entry.settlement.id}`}
                              className={`${styles.pill} ${styles.pillSettled}`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span className={styles.pillDot} />
                              <span>
                                {statusLabel(
                                  "settlement",
                                  entry.settlement.status.toLowerCase(),
                                  (key) => t(`common:${key}`),
                                )}
                              </span>
                            </Link>
                          ) : (
                            <span
                              className={`${styles.pill} ${styles.pillUnsettled}`}
                            >
                              <span className={styles.pillDot} />
                              <span>{t("partners:ledger.unsettled")}</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className={styles.tableFooter}>
            <div className={styles.footerCount}>
              {t("partners:ledger.showing_entries", {
                shown: filteredEntries.length,
                total: totals.count,
              })}
            </div>

            {nextCursor && (
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={() => fetchLedger(nextCursor)}
                className={styles.secondaryBtn}
              >
                {isLoadingMore
                  ? t("partners:ledger.loading_more")
                  : t("partners:ledger.load_more")}
              </button>
            )}
          </div>
        </div>
      </main>

      <ControlsDetailDrawer
        isOpen={drawerEntry !== null}
        onClose={() => setDrawerEntry(null)}
        title={drawerEntry ? drawerEntry.referral_partner_name : ""}
        subtitle={
          drawerEntry ? (
            <bdi dir="ltr">
              {drawerEntry.invoice_number || drawerEntry.payment_id}
            </bdi>
          ) : undefined
        }
        closeAriaLabel={t("common:actions.close")}
        triggerRef={drawerTriggerRef}
        footer={
          drawerEntry ? (
            <div className={styles.drawerFooterActions}>
              <Link
                to={`/partners/${partnerRef({ id: drawerEntry.referral_partner_id, name: drawerEntry.referral_partner_name })}`}
                className={styles.secondaryBtn}
              >
                {t("partners:ledger.view_partner")}
              </Link>
              {drawerEntry.settlement && (
                <Link
                  to={`/settlements/${drawerEntry.settlement.id}`}
                  className={styles.primaryLinkBtn}
                >
                  {t("partners:ledger.view_settlement")}
                </Link>
              )}
            </div>
          ) : null
        }
      >
        {drawerEntry && (
          <div className={styles.drawerSection}>
            <div className={styles.drawerFactGrid}>
              <div className={styles.drawerFact}>
                <div className={styles.drawerFactLabel}>
                  {t("partners:ledger.basis_amount")}
                </div>
                <div className={styles.drawerFactValue}>
                  <bdi dir="ltr" className={styles.moneyMono}>
                    {formatMoney(drawerEntry.basis_amount, lang)}
                  </bdi>
                </div>
              </div>
              <div className={styles.drawerFact}>
                <div className={styles.drawerFactLabel}>
                  {t("partners:ledger.rate")}
                </div>
                <div className={styles.drawerFactValue}>
                  <bdi dir="ltr">
                    {formatPercent(drawerEntry.percent_applied)}
                  </bdi>
                </div>
              </div>
              <div className={styles.drawerFact}>
                <div className={styles.drawerFactLabel}>
                  {t("partners:ledger.commission")}
                </div>
                <div className={styles.drawerFactValue}>
                  <bdi dir="ltr" className={styles.moneyMono}>
                    {formatMoney(drawerEntry.amount, lang)}
                  </bdi>
                </div>
              </div>
              <div className={styles.drawerFact}>
                <div className={styles.drawerFactLabel}>
                  {t("partners:ledger.filtered_period")}
                </div>
                <div className={styles.drawerFactValue}>
                  <bdi dir="ltr">{formatMonth(drawerEntry.period)}</bdi>
                </div>
              </div>
            </div>

            <h3 className={styles.drawerSectionTitle}>
              {t("partners:ledger.timeline_title")}
            </h3>
            <ControlsTimeline
              steps={drawerTimeline}
              pendingLabel={t("partners:ledger.not_yet")}
            />
          </div>
        )}
      </ControlsDetailDrawer>
    </div>
  );
};
