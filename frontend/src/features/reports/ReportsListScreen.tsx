/**
 * Screen 26: Reports List Screen (/reports).
 * Spec: Doc 03 §5.6, §6.1, 26-reports.html.
 * Icons: lucide-react exclusively. No emojis.
 */

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  ArrowRight,
  Download,
  FileText,
  RefreshCw,
  Search,
  Send,
  X,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { reportsService } from "./reportsService";
import { formatDate, formatDateTime, statusLabel } from "../../lib/format";
import { messageForError } from "../../lib/errors";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import {
  ControlsDetailDrawer,
  ControlsTimeline,
} from "../controls/ControlsPrimitives";
import { useModalContract } from "../controls/modalContract";
import { ReportsAnalyticsPanel } from "./ReportsAnalyticsPanel";
import {
  SkeletonTableRow,
  type SkeletonColumnSpec,
} from "../../components/ui/Skeleton";
import type {
  DeliveryChannel,
  ReportDetail,
  ReportPatientContact,
  ReportStatus,
  ReportSummaryItem,
} from "./types";
import styles from "./ReportsListScreen.module.css";

const SEARCH_DEBOUNCE_MS = 300;

const REPORTS_SKELETON_COLS: ReadonlyArray<SkeletonColumnSpec> = [
  {
    layout: "stack",
    items: [
      { width: "8.5rem", height: "1.5rem" },
      { width: "2rem", height: "0.75rem" },
    ],
  },
  {
    layout: "stack",
    items: [
      { width: "8.5rem", height: "1rem" },
      { width: "6rem", height: "0.75rem" },
    ],
  },
  { items: [{ width: "7rem", height: "0.875rem" }] },
  { items: [{ width: "5rem", height: "1.5rem", variant: "pill" }] },
  { items: [{ width: "5.5rem", height: "1.5rem", variant: "pill" }] },
  { items: [{ width: "6.5rem", height: "0.875rem" }] },
  {
    align: "end",
    layout: "inline",
    items: [
      { width: "4.5rem", height: "1.75rem", variant: "pill" },
      { width: "4.5rem", height: "1.75rem", variant: "pill" },
    ],
  },
];

export function ReportsListScreen(): JSX.Element {
  const { t } = useTranslation(["reports", "common"]);
  const [searchParams, setSearchParams] = useSearchParams();
  const viewMode = searchParams.get("view") === "list" ? "list" : "analytics";
  const setViewMode = (next: "analytics" | "list"): void => {
    const p = new URLSearchParams(searchParams);
    p.set("view", next);
    if (next === "list") {
      p.delete("metric");
      p.delete("period");
      p.delete("compare");
    }
    setSearchParams(p);
  };

  const searchInputId = useId();
  const statusSelectId = useId();

  const user = useAuthStore((state) => state.user);
  const userRole = user?.role?.toLowerCase() || "";

  const canRegenerate = ["owner", "manager", "pathologist"].includes(userRole);
  const canDeliver = ["owner", "manager", "reception"].includes(userRole);

  const [reports, setReports] = useState<ReportSummaryItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Detail Drawer
  const [drawerReport, setDrawerReport] = useState<ReportSummaryItem | null>(
    null,
  );
  const [drawerDetail, setDrawerDetail] = useState<ReportDetail | null>(null);
  const drawerTriggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!drawerReport) {
      setDrawerDetail(null);
      return;
    }
    let alive = true;
    setDrawerDetail(null);
    reportsService
      .getReport(drawerReport.sample.accession_id)
      .then((detail) => {
        if (alive) setDrawerDetail(detail);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [drawerReport]);

  // Delivery Modal State
  const [deliveringReport, setDeliveringReport] =
    useState<ReportSummaryItem | null>(null);
  const [deliveryChannel, setDeliveryChannel] =
    useState<DeliveryChannel>("whatsapp");
  const [deliveryContacts, setDeliveryContacts] = useState<
    ReportPatientContact[] | null
  >(null);
  const [isDelivering, setIsDelivering] = useState(false);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const deliverModalRef = useRef<HTMLDivElement>(null);

  useModalContract(
    Boolean(deliveringReport),
    () => setDeliveringReport(null),
    deliverModalRef,
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const fetchReports = async (reset = true, cursor?: string) => {
    try {
      if (reset) {
        setLoading(true);
        setErrorMessage(null);
      } else {
        setLoadingMore(true);
      }

      const res = await reportsService.getReports({
        q: debouncedQuery || undefined,
        status: statusFilter !== "all" ? statusFilter : undefined,
        cursor: cursor || undefined,
        limit: 50,
      });

      if (reset) {
        setReports(res.results);
      } else {
        setReports((prev) => [...prev, ...res.results]);
      }
      setNextCursor(res.next_cursor);
    } catch (err) {
      setErrorMessage(messageForError(err, (key) => t(`common:${key}`)));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void fetchReports(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery, statusFilter]);

  const handleRegenerate = async (reportId: string) => {
    if (!canRegenerate) return;
    try {
      setRegeneratingId(reportId);
      setErrorMessage(null);
      await reportsService.regenerateReport(reportId);
      pushSuccessToast(t("reports:list.regenerated"));
      void fetchReports(true);
    } catch (err) {
      setErrorMessage(messageForError(err, (key) => t(`common:${key}`)));
    } finally {
      setRegeneratingId(null);
    }
  };

  const openDeliveryModal = (report: ReportSummaryItem) => {
    setDeliveringReport(report);
    setDeliveryChannel("whatsapp");
    setDeliveryContacts(null);
    setDeliveryError(null);
    void reportsService
      .getReport(report.id)
      .then((detail) => setDeliveryContacts(detail.patient.contacts ?? []))
      .catch(() => setDeliveryContacts([]));
  };

  const handleDeliverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveringReport) return;

    const contact = deliveryContacts?.find((c) => c.kind === deliveryChannel);
    if (!contact) {
      setDeliveryError(
        t("reports:list.no_contact_channel", {
          channel:
            deliveryChannel === "whatsapp"
              ? t("reports:list.whatsapp")
              : t("reports:list.email"),
        }),
      );
      return;
    }

    try {
      setIsDelivering(true);
      setDeliveryError(null);

      await reportsService.deliverReport(deliveringReport.id, {
        channel: deliveryChannel,
        contact_id: contact.id,
      });

      pushSuccessToast(
        t("reports:list.dispatched", {
          channel: deliveryChannel.toUpperCase(),
        }),
      );
      setDeliveringReport(null);
      void fetchReports(true);
    } catch (err) {
      setDeliveryError(messageForError(err, (key) => t(`common:${key}`)));
    } finally {
      setIsDelivering(false);
    }
  };

  const activeContact =
    deliveryContacts?.find((c) => c.kind === deliveryChannel) ?? null;
  const emailContactAvailable =
    deliveryContacts?.some((c) => c.kind === "email") ?? false;

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.sample.accession_id.toLowerCase().includes(q) ||
        r.sample.patient.name.toLowerCase().includes(q) ||
        r.sample.patient.mrn.toLowerCase().includes(q)
      );
    });
  }, [reports, searchQuery, statusFilter]);

  const getStatusBadge = (status: ReportStatus) => {
    const label = statusLabel("report", status, (key) => t(`common:${key}`));
    const toneClass =
      status === "final"
        ? styles.toneSuccess
        : status === "amended"
          ? styles.toneWarning
          : status === "void"
            ? styles.toneDanger
            : styles.toneNeutral;
    return (
      <span className={`${styles.statusPill} ${toneClass ?? ""}`}>
        <span className={styles.statusDot} aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  };

  const getDeliveryBadge = (report: ReportSummaryItem) => {
    if (!report.latest_delivery) {
      return (
        <span className={styles.notSentText}>{t("reports:list.not_sent")}</span>
      );
    }
    const { status, channel } = report.latest_delivery;
    const isSuccess = status === "delivered" || status === "opened";
    const isPending = status === "pending" || status === "sent";
    const toneClass = isSuccess
      ? styles.toneInfo
      : isPending
        ? styles.toneWarning
        : styles.toneDanger;

    const channelLabel =
      channel === "whatsapp"
        ? "WhatsApp"
        : channel === "email"
          ? "Email"
          : channel;
    const statusKey = status.toLowerCase();

    return (
      <span className={`${styles.statusPill} ${toneClass ?? ""}`}>
        <span>{channelLabel}:</span>
        <span>
          {t(`reports:list.delivery.${statusKey}`, { defaultValue: status })}
        </span>
      </span>
    );
  };

  const handleExportCsv = async (): Promise<void> => {
    const metric = (searchParams.get("metric") || "checks") as
      "checks" | "pass_rate" | "median_time" | "declined";
    const period = (searchParams.get("period") || "14d") as "7d" | "14d";
    const url = reportsService.analyticsCsvUrl({ metric, period });
    const token = useAuthStore.getState().accessToken;
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = `labflow-reports-${metric}-${period}.csv`;
    a.click();
    URL.revokeObjectURL(href);
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <header className={styles.compactHeader}>
        <div>
          <h1 className={styles.pageTitle}>{t("reports:analytics.title")}</h1>
          <p className={styles.pageSubtitle}>
            {viewMode === "list"
              ? t("reports:list.subtitle")
              : t("reports:analytics.subtitle")}
          </p>
        </div>

        <div className={styles.headerActions}>
          <div
            className={styles.viewSeg}
            role="group"
            aria-label={t("reports:analytics.view_aria")}
          >
            <button
              type="button"
              aria-pressed={viewMode === "analytics"}
              className={`${styles.viewBtn} ${
                viewMode === "analytics" ? styles.viewBtnActive : ""
              }`}
              onClick={() => setViewMode("analytics")}
            >
              {t("reports:analytics.view_analytics")}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "list"}
              className={`${styles.viewBtn} ${
                viewMode === "list" ? styles.viewBtnActive : ""
              }`}
              onClick={() => setViewMode("list")}
            >
              {t("reports:analytics.view_list")}
            </button>
          </div>

          {viewMode === "analytics" ? (
            <button
              type="button"
              className={styles.neutralBtn}
              onClick={() => void handleExportCsv()}
            >
              <Download size={15} aria-hidden="true" />
              <span>{t("reports:analytics.export_csv")}</span>
            </button>
          ) : (
            <>
              <Link to="/exceptions" className={styles.neutralBtn}>
                <AlertCircle className="w-4 h-4" aria-hidden="true" />
                <span>{t("reports:list.exceptions_queue")}</span>
              </Link>
              <button
                type="button"
                onClick={() => void fetchReports(true)}
                className={styles.primaryBtn}
                title={t("reports:list.refresh_title")}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loading ? styles.spinIcon : ""}`}
                  aria-hidden="true"
                />
                <span>{t("reports:list.refresh")}</span>
              </button>
            </>
          )}
        </div>
      </header>

      {viewMode === "analytics" ? (
        <ReportsAnalyticsPanel />
      ) : (
        <>
          {errorMessage && (
            <div role="alert" className={styles.errorCard}>
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={() => void fetchReports(true)}
                className={styles.retryBtn}
              >
                {t("common:actions.retry")}
              </button>
            </div>
          )}

          <div className={styles.toolbar}>
            <div className={styles.toolbarLeft}>
              <div className={styles.searchWrap}>
                <Search className={styles.searchIcon} aria-hidden="true" />
                <input
                  ref={searchRef}
                  id={searchInputId}
                  type="text"
                  aria-label={t("reports:list.search_aria")}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t("reports:list.search_placeholder")}
                  className={styles.searchInput}
                />
              </div>

              <select
                id={statusSelectId}
                aria-label={t("reports:list.filter_aria")}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className={styles.selectInput}
              >
                <option value="all">{t("reports:list.all_statuses")}</option>
                <option value="draft">{t("common:status.report.draft")}</option>
                <option value="final">{t("common:status.report.final")}</option>
                <option value="amended">
                  {t("common:status.report.amended")}
                </option>
                <option value="void">{t("common:status.report.void")}</option>
              </select>
            </div>

            <span className={styles.channelsHint}>
              {t("reports:list.channels")}
            </span>
          </div>

          <div className={styles.tableCard}>
            {!loading && filteredReports.length === 0 ? (
              <div className={styles.stateBox}>
                <FileText className="w-8 h-8" aria-hidden="true" />
                <h3 className={styles.stateTitle}>
                  {t("reports:list.empty_title")}
                </h3>
                <p className={styles.stateBody}>
                  {searchQuery || statusFilter !== "all"
                    ? t("reports:list.empty_filtered")
                    : t("reports:list.empty_none")}
                </p>
                {(searchQuery || statusFilter !== "all") && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setStatusFilter("all");
                    }}
                    className={styles.neutralBtn}
                  >
                    {t("reports:list.clear_filters")}
                  </button>
                )}
              </div>
            ) : (
              <div className={styles.tableScroll}>
                {loading && (
                  <span className="sr-only" role="status">
                    {t("reports:list.loading")}
                  </span>
                )}
                <table
                  className={styles.table}
                  aria-busy={loading || undefined}
                  aria-label={loading ? t("reports:list.loading") : undefined}
                >
                  <thead className={styles.thead}>
                    <tr>
                      <th className={styles.th} scope="col">
                        {t("reports:list.th_report")}
                      </th>
                      <th className={styles.th} scope="col">
                        {t("reports:list.th_patient")}
                      </th>
                      <th className={styles.th} scope="col">
                        {t("reports:list.th_tests")}
                      </th>
                      <th className={styles.th} scope="col">
                        {t("reports:list.th_status")}
                      </th>
                      <th className={styles.th} scope="col">
                        {t("reports:list.th_delivery")}
                      </th>
                      <th className={styles.th} scope="col">
                        {t("reports:list.th_created")}
                      </th>
                      <th
                        className={`${styles.th} ${styles.thEnd}`}
                        scope="col"
                      >
                        {t("reports:list.th_actions")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading
                      ? Array.from({ length: 5 }).map((_, idx) => (
                          <SkeletonTableRow
                            key={idx}
                            columns={REPORTS_SKELETON_COLS}
                            rowClassName={styles.tbodyRow}
                            cellClassName={styles.td}
                            endCellClassName={`${styles.td} ${styles.tdEnd}`}
                          />
                        ))
                      : filteredReports.map((report) => (
                      <tr
                        key={report.id}
                        className={styles.tbodyRow}
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest("a,button"))
                            return;
                          drawerTriggerRef.current = e.currentTarget;
                          setDrawerReport(report);
                        }}
                      >
                        <td className={styles.td}>
                          <span className={styles.codeChip}>
                            <bdi dir="ltr">{report.sample.accession_id}</bdi>
                          </span>
                          <div className={styles.versionTag}>
                            <bdi dir="ltr">v{report.current_version}</bdi>
                          </div>
                        </td>
                        <td className={styles.td}>
                          <div className={styles.patientName}>
                            <bdi dir="ltr">{report.sample.patient.name}</bdi>
                          </div>
                          <div className={styles.patientMrn}>
                            <bdi dir="ltr">{report.sample.patient.mrn}</bdi>
                          </div>
                        </td>
                        <td className={styles.td}>
                          <span className={styles.testsCell}>
                            {report.sample.tests
                              .map((test) => test.code)
                              .join(", ") || t("reports:list.clinical_tests")}
                          </span>
                        </td>
                        <td className={styles.td}>
                          {getStatusBadge(report.status)}
                        </td>
                        <td className={styles.td}>
                          {getDeliveryBadge(report)}
                        </td>
                        <td className={`${styles.td} ${styles.dateMono}`}>
                          <bdi dir="ltr">{formatDate(report.created_at)}</bdi>
                        </td>
                        <td className={`${styles.td} ${styles.tdEnd}`}>
                          <div className={styles.rowActions}>
                            {canRegenerate && (
                              <button
                                type="button"
                                onClick={() => void handleRegenerate(report.id)}
                                disabled={regeneratingId === report.id}
                                className={styles.actionBtn}
                                title={t("reports:list.regenerate_title")}
                              >
                                <RefreshCw
                                  className={`w-3.5 h-3.5 ${
                                    regeneratingId === report.id
                                      ? styles.spinIcon
                                      : ""
                                  }`}
                                  aria-hidden="true"
                                />
                                <span>{t("reports:list.regenerate")}</span>
                              </button>
                            )}
                            {canDeliver && (
                              <button
                                type="button"
                                onClick={() => openDeliveryModal(report)}
                                className={styles.actionBtn}
                                title={t("reports:list.deliver_title")}
                              >
                                <Send
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                <span>{t("reports:list.deliver")}</span>
                              </button>
                            )}
                            <Link
                              to={`/reports/${report.sample.accession_id}`}
                              className={styles.actionBtn}
                            >
                              <span>{t("reports:list.open")}</span>
                              <ArrowRight
                                className="w-3.5 h-3.5 rtl:rotate-180"
                                aria-hidden="true"
                              />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {nextCursor && !loading && (
              <div className={styles.loadMoreWrap}>
                <button
                  type="button"
                  onClick={() => void fetchReports(false, nextCursor)}
                  disabled={loadingMore}
                  className={styles.neutralBtn}
                >
                  {loadingMore
                    ? t("reports:list.loading_more")
                    : t("reports:list.load_more")}
                </button>
              </div>
            )}
          </div>

          {/* Report Detail Drawer */}
          <ControlsDetailDrawer
            isOpen={Boolean(drawerReport)}
            onClose={() => setDrawerReport(null)}
            title={
              drawerReport ? (
                <bdi dir="ltr">{drawerReport.sample.accession_id}</bdi>
              ) : (
                ""
              )
            }
            subtitle={
              drawerReport
                ? `${drawerReport.sample.patient.name} · ${drawerReport.sample.patient.mrn}`
                : undefined
            }
            closeAriaLabel={t("common:actions.close")}
            triggerRef={drawerTriggerRef}
            footer={
              drawerReport && (
                <div className={styles.drawerFooterActions}>
                  {canRegenerate && (
                    <button
                      type="button"
                      onClick={() => void handleRegenerate(drawerReport.id)}
                      disabled={regeneratingId === drawerReport.id}
                      className={styles.neutralBtn}
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          regeneratingId === drawerReport.id
                            ? styles.spinIcon
                            : ""
                        }`}
                        aria-hidden="true"
                      />
                      <span>{t("reports:list.regenerate")}</span>
                    </button>
                  )}
                  {canDeliver && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = drawerReport;
                        setDrawerReport(null);
                        openDeliveryModal(target);
                      }}
                      className={styles.neutralBtn}
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t("reports:list.deliver")}</span>
                    </button>
                  )}
                  <Link
                    to={`/reports/${drawerReport.sample.accession_id}`}
                    className={styles.primaryBtn}
                  >
                    <span>{t("reports:list.open_full_detail")}</span>
                    <ArrowRight
                      className="w-3.5 h-3.5 rtl:rotate-180"
                      aria-hidden="true"
                    />
                  </Link>
                </div>
              )
            }
          >
            {drawerReport && (
              <>
                <div className={styles.drawerFacts}>
                  <div>
                    <p className={styles.drawerLabel}>
                      {t("reports:list.th_patient")}
                    </p>
                    <p className={styles.drawerValue}>
                      {drawerReport.sample.patient.name} ·{" "}
                      <bdi dir="ltr">{drawerReport.sample.patient.mrn}</bdi>
                    </p>
                  </div>
                  <div>
                    <p className={styles.drawerLabel}>
                      {t("reports:list.th_status")}
                    </p>
                    <p className={styles.drawerValue}>
                      {statusLabel("report", drawerReport.status, (key) =>
                        t(`common:${key}`),
                      )}
                    </p>
                  </div>
                  <div>
                    <p className={styles.drawerLabel}>
                      {t("reports:list.th_delivery")}
                    </p>
                    <p className={styles.drawerValue}>
                      {drawerReport.latest_delivery
                        ? `${
                            drawerReport.latest_delivery.channel === "whatsapp"
                              ? "WhatsApp"
                              : "Email"
                          }: ${t(
                            `reports:list.delivery.${drawerReport.latest_delivery.status.toLowerCase()}`,
                            {
                              defaultValue: drawerReport.latest_delivery.status,
                            },
                          )}`
                        : t("reports:list.not_sent")}
                    </p>
                  </div>
                </div>

                {drawerDetail && drawerDetail.results.length > 0 && (
                  <div className={styles.drawerResultsBox}>
                    <p className={styles.drawerLabel}>
                      {t("reports:list.th_tests")}
                    </p>
                    <ul className={styles.drawerResultList}>
                      {drawerDetail.results
                        .filter(
                          (r) =>
                            r.status !== "withdrawn" && r.status !== "rejected",
                        )
                        .slice(0, 6)
                        .map((res) => (
                          <li key={res.id} className={styles.drawerResultRow}>
                            <span>{res.test_name}</span>
                            <span className={styles.drawerResultVal}>
                              <bdi dir="ltr">
                                {res.value} {res.unit}
                              </bdi>
                            </span>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}

                <ControlsTimeline
                  steps={[
                    {
                      key: "created",
                      label: t("reports:list.step_created"),
                      timestamp: formatDateTime(drawerReport.created_at),
                      done: true,
                    },
                    {
                      key: "published",
                      label: t("reports:list.step_published"),
                      timestamp: drawerReport.published_at
                        ? `${formatDateTime(drawerReport.published_at)}${
                            drawerDetail?.versions?.[0]?.generated_by_email
                              ? ` · ${drawerDetail.versions[0].generated_by_email}`
                              : ""
                          }`
                        : null,
                      done: Boolean(drawerReport.published_at),
                    },
                    {
                      key: "delivered",
                      label: t("reports:list.step_delivered"),
                      timestamp: drawerReport.latest_delivery?.sent_at
                        ? formatDateTime(drawerReport.latest_delivery.sent_at)
                        : null,
                      done: Boolean(drawerReport.latest_delivery?.sent_at),
                    },
                  ]}
                  pendingLabel={t("reports:list.not_yet")}
                />
              </>
            )}
          </ControlsDetailDrawer>

          {/* Deliver Modal */}
          {deliveringReport && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="deliver-modal-title"
              className={styles.modalBackdrop}
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setDeliveringReport(null);
              }}
            >
              <div ref={deliverModalRef} className={styles.modalPanel}>
                <div className={styles.modalHeader}>
                  <div>
                    <h3 id="deliver-modal-title" className={styles.modalTitle}>
                      {t("reports:list.deliver_modal_title")}
                    </h3>
                    <p className={styles.modalSubtitle}>
                      {t("reports:list.deliver_for", {
                        name: deliveringReport.sample.patient.name,
                        accession: deliveringReport.sample.accession_id,
                      })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeliveringReport(null)}
                    aria-label={t("reports:list.close_dialog")}
                    className={styles.modalCloseBtn}
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>

                <form
                  onSubmit={handleDeliverSubmit}
                  className={styles.modalForm}
                >
                  {deliveryError && (
                    <div role="alert" className={styles.inlineError}>
                      {deliveryError}
                    </div>
                  )}

                  <div>
                    <label className={styles.fieldLabel}>
                      {t("reports:list.delivery_channel")}
                    </label>
                    <div className={styles.channelGrid}>
                      <button
                        type="button"
                        onClick={() => {
                          setDeliveryChannel("whatsapp");
                          setDeliveryError(null);
                        }}
                        className={[
                          styles.channelBtn,
                          deliveryChannel === "whatsapp"
                            ? styles.channelBtnActive
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        {t("reports:list.whatsapp")}
                      </button>
                      <button
                        type="button"
                        disabled={!emailContactAvailable}
                        title={
                          emailContactAvailable
                            ? undefined
                            : t("reports:list.no_email_title")
                        }
                        onClick={() => {
                          setDeliveryChannel("email");
                          setDeliveryError(null);
                        }}
                        className={[
                          styles.channelBtn,
                          deliveryChannel === "email"
                            ? styles.channelBtnActive
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        {t("reports:list.email")}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="destination-contact-input"
                      className={styles.fieldLabel}
                    >
                      {t("reports:list.destination_contact")}
                    </label>
                    {activeContact ? (
                      <>
                        <input
                          id="destination-contact-input"
                          type="text"
                          readOnly
                          dir="ltr"
                          value={activeContact.value}
                          className={styles.readonlyInput}
                        />
                        <p className={styles.channelsHint}>
                          {t("reports:list.stored_contact", {
                            channel: deliveryChannel,
                          })}
                        </p>
                      </>
                    ) : (
                      <div className={styles.warningBox}>
                        {deliveryContacts === null
                          ? t("reports:list.loading_contacts")
                          : t("reports:list.no_stored_contact", {
                              channel: deliveryChannel,
                            })}
                      </div>
                    )}
                  </div>

                  <div className={styles.modalFooter}>
                    <button
                      type="button"
                      onClick={() => setDeliveringReport(null)}
                      className={styles.neutralBtn}
                    >
                      {t("common:actions.cancel")}
                    </button>
                    <button
                      type="submit"
                      disabled={isDelivering || !activeContact}
                      className={styles.primaryBtn}
                    >
                      {isDelivering ? (
                        <>
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${styles.spinIcon}`}
                            aria-hidden="true"
                          />
                          <span>{t("reports:list.dispatching")}</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t("reports:list.send_report")}</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
export default ReportsListScreen;
