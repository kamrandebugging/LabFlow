/**
 * Screen 23: Approvals Queue (/results/approvals).
 * Spec: Doc 03 §5.5 RS-4–RS-10, §6.6, 23-approvals-queue.html.
 * Roles: Pathologist / Owner.
 *
 * Pathologist clinical verification gate. Polished Samples/Worklist UI:
 * header, KPI row, queue tabs, filter card, critical banner, table card and a
 * token-driven reject modal. Approval itself stays a navigation to the
 * range-review detail screen — there are no one-click approve buttons.
 */

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileCheck,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { resultsService } from "./resultsService";
import type { ApprovalQueueItem, ResultFlag } from "./types";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { SampleKpiRow, SampleQueueTabs } from "../samples/components";
import styles from "./ApprovalsQueueScreen.module.css";

const BDI = { bdi: <bdi dir="ltr" /> };
const BDI_AND_STRONG = { bdi: <bdi dir="ltr" />, strong: <strong /> };

type PriorityFilter = "all" | "critical" | "standard";
type FlagTone = "high" | "low" | "critical" | "normal" | "abnormal";

interface RejectedNotice {
  patient: string;
  test: string;
}

/** Parses "3h 20m" / "45m" into total minutes for TAT breach detection. */
function waitingMinutes(waiting: string): number {
  const hours = Number(/(\d+)\s*h/i.exec(waiting)?.[1] ?? 0);
  const minutes = Number(/(\d+)\s*m/i.exec(waiting)?.[1] ?? 0);
  return hours * 60 + minutes;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function flagTone(flag: ResultFlag | null): FlagTone | null {
  switch (flag) {
    case "critical":
      return "critical";
    case "critical_high":
    case "high":
      return "high";
    case "critical_low":
    case "low":
      return "low";
    case "normal":
      return "normal";
    case "abnormal":
      return "abnormal";
    default:
      return null;
  }
}

function flagLabelKey(flag: ResultFlag | null): string | null {
  switch (flag) {
    case "critical":
      return "common:status.flag.critical";
    case "critical_high":
    case "high":
      return "common:status.flag.high";
    case "critical_low":
    case "low":
      return "common:status.flag.low";
    case "normal":
      return "common:status.flag.normal";
    case "abnormal":
      return "results:approvals.flag_abnormal";
    default:
      return null;
  }
}

const TONE_CLASS: Record<FlagTone, string> = {
  high: styles.flagHigh ?? "",
  low: styles.flagLow ?? "",
  critical: styles.flagCritical ?? "",
  normal: styles.flagNormal ?? "",
  abnormal: styles.flagAbnormal ?? "",
};

export function ApprovalsQueueScreen(): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const user = useAuthStore((state) => state.user);
  const isAuthorized = user?.role === "pathologist" || user?.role === "owner";

  const searchId = useId();
  const priorityFilterId = useId();
  const specimenFilterId = useId();
  const rejectErrorId = useId();

  const [queue, setQueue] = useState<ApprovalQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<RejectedNotice | null>(
    null,
  );

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>("all");
  const [specimenFilter, setSpecimenFilter] = useState("all");

  // Reject modal state
  const [rejectingItem, setRejectingItem] = useState<ApprovalQueueItem | null>(
    null,
  );
  const [rejectionNote, setRejectionNote] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [processingAction, setProcessingAction] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** API errors map through the catalogue; anything else uses screen text. */
  const describeError = (err: unknown, fallbackKey: string): string =>
    err instanceof ApiError
      ? messageForError(err, (key) => t(key))
      : t(fallbackKey);

  const loadData = async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const data = await resultsService.getApprovalsQueue();
      setQueue(Array.isArray(data) ? data : []);
    } catch (err) {
      setErrorMessage(describeError(err, "results:approvals.load_error"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current);
      }
    };
  }, []);

  // "/" focuses the approvals search field.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (
        event.key === "/" &&
        tag !== "INPUT" &&
        tag !== "TEXTAREA" &&
        tag !== "SELECT"
      ) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Escape dismisses the reject dialog.
  useEffect(() => {
    if (!rejectingItem) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setRejectingItem(null);
        setRejectionNote("");
        setRejectError(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [rejectingItem]);

  const criticalCount = useMemo(
    () => queue.filter((item) => item.is_critical).length,
    [queue],
  );
  const standardCount = queue.length - criticalCount;
  const tatBreachCount = useMemo(
    () => queue.filter((item) => waitingMinutes(item.waiting_time) > 120).length,
    [queue],
  );

  const specimenOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of queue) {
      if (item.specimen_type) set.add(item.specimen_type);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [queue]);

  const filteredQueue = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    return queue.filter((item) => {
      if (priorityFilter === "critical" && !item.is_critical) return false;
      if (priorityFilter === "standard" && item.is_critical) return false;
      if (specimenFilter !== "all" && item.specimen_type !== specimenFilter) {
        return false;
      }
      if (!query) return true;
      return (
        item.patient_name.toLowerCase().includes(query) ||
        item.patient_mrn.toLowerCase().includes(query) ||
        item.test_name.toLowerCase().includes(query) ||
        (item.accession_id?.toLowerCase().includes(query) ?? false)
      );
    });
  }, [queue, priorityFilter, specimenFilter, searchQuery]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    priorityFilter !== "all" ||
    specimenFilter !== "all";

  const tabs = useMemo(
    () => [
      {
        id: "all",
        label: t("results:worklist.tab_all"),
        count: queue.length,
      },
      {
        id: "critical",
        label: t("results:approvals.priority_critical"),
        count: criticalCount,
      },
      {
        id: "standard",
        label: t("results:approvals.priority_standard"),
        count: standardCount,
      },
    ],
    [queue.length, criticalCount, standardCount, t],
  );

  const kpiItems = useMemo(
    () => [
      {
        id: "pending",
        label: t("results:approvals.kpi_pending"),
        value: queue.length,
        subtitle: t("results:approvals.kpi_pending_sub"),
      },
      {
        id: "critical",
        label: t("results:approvals.kpi_critical"),
        value: criticalCount,
        subtitle: t("results:approvals.kpi_critical_sub"),
      },
      {
        id: "standard",
        label: t("results:approvals.kpi_standard"),
        value: standardCount,
        subtitle: t("results:approvals.kpi_standard_sub"),
      },
      {
        id: "tat_breach",
        label: t("results:approvals.kpi_tat_breach"),
        value: tatBreachCount,
        subtitle: t("results:approvals.kpi_tat_breach_sub"),
      },
    ],
    [queue.length, criticalCount, standardCount, tatBreachCount, t],
  );

  /**
   * Switching the priority tab is a fresh look at the queue: it clears the
   * free-text search and the specimen constraint so a stale filter cannot
   * leave the new tab showing zero rows. The priority itself is the tab, so it
   * is applied rather than reset.
   */
  const handleTabSelect = (tabId: string) => {
    setPriorityFilter(tabId as PriorityFilter);
    setSearchQuery("");
    setSpecimenFilter("all");
    setErrorMessage(null);
  };

  const handleRefresh = () => {
    void loadData();
  };

  const openReject = (item: ApprovalQueueItem) => {
    setRejectingItem(item);
    setRejectionNote("");
    setRejectError(null);
  };

  const closeRejectModal = () => {
    setRejectingItem(null);
    setRejectionNote("");
    setRejectError(null);
  };

  const handleConfirmReject = async () => {
    if (!rejectingItem) return;
    if (!rejectionNote.trim()) {
      setRejectError(t("results:approvals.reject_note_required"));
      return;
    }

    try {
      setProcessingAction(true);
      setRejectError(null);
      await resultsService.approveResult(rejectingItem.result_id, {
        decision: "rejected",
        note: rejectionNote.trim(),
      });

      // Update UI state only after a 2xx response.
      setQueue((prev) =>
        prev.filter((q) => q.result_id !== rejectingItem.result_id),
      );
      setActionSuccess({
        patient: rejectingItem.patient_name,
        test: rejectingItem.test_name,
      });
      setRejectingItem(null);
      setRejectionNote("");
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
      successTimerRef.current = setTimeout(() => setActionSuccess(null), 4000);
    } catch (err) {
      setRejectError(describeError(err, "results:approvals.reject_error"));
    } finally {
      setProcessingAction(false);
    }
  };

  // Role restriction view: Pathologist or Owner only.
  if (!isAuthorized) {
    return (
      <div className={styles.pageContainer}>
        <div className={styles.deniedCard}>
          <div className={styles.deniedIconCircle}>
            <ShieldAlert className={styles.deniedIcon} aria-hidden="true" />
          </div>
          <h2 className={styles.deniedTitle}>
            {t("results:access_denied.title")}
          </h2>
          <p className={styles.deniedBody}>
            <Trans i18nKey="results:approvals.denied_body" components={BDI} />
          </p>
          <Link to="/worklist" className={styles.outlinePill}>
            <ArrowLeft
              className="w-4 h-4 rtl:rotate-180"
              aria-hidden="true"
            />
            <span>{t("results:approvals.go_to_worklist")}</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.pageContainer}>
      {/* 1. Header */}
      <header className={styles.headerRow}>
        <div className={styles.titleArea}>
          <h1 className={styles.pageTitle}>{t("results:approvals.title")}</h1>
          <p className={styles.pageSubtitle}>
            {t("results:approvals.subtitle")}
          </p>
        </div>
        <div className={styles.headerActions}>
          <Link to="/worklist" className={styles.outlinePill}>
            <ArrowLeft
              className="w-4 h-4 rtl:rotate-180"
              aria-hidden="true"
            />
            <span>{t("results:approvals.go_to_worklist")}</span>
          </Link>
        </div>
      </header>

      {/* 2. KPI row */}
      <SampleKpiRow items={kpiItems} />

      {/* 3. Critical alert banner */}
      {criticalCount > 0 && (
        <div className={styles.criticalBanner} data-testid="critical-banner">
          <div className={styles.criticalBannerIcon}>
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className={styles.criticalBannerBody}>
            <p className={styles.criticalBannerTitle}>
              <bdi dir="ltr">{criticalCount}</bdi>{" "}
              {t("results:approvals.critical_banner")}
            </p>
            <p className={styles.criticalBannerNote}>
              <Trans
                i18nKey="results:approvals.critical_protocol"
                components={BDI}
              />
            </p>
          </div>
          <span className={styles.escalatedBadge}>
            {t("results:approvals.priority_escalated")}
          </span>
        </div>
      )}

      {/* 4. Action feedback banners */}
      {actionSuccess && (
        <div
          role="status"
          className={[styles.banner, styles.successBanner].join(" ")}
        >
          <CheckCircle2 className={styles.bannerIcon} aria-hidden="true" />
          <span className={styles.bannerText}>
            <Trans
              i18nKey="results:approvals.reject_success"
              values={{
                patient: actionSuccess.patient,
                test: actionSuccess.test,
              }}
              components={BDI}
            />
          </span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className={[styles.banner, styles.errorBanner].join(" ")}
        >
          <div className={styles.bannerMain}>
            <AlertCircle className={styles.bannerIcon} aria-hidden="true" />
            <span className={styles.bannerText}>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className={styles.retryButton}
          >
            {t("results:retry")}
          </button>
        </div>
      )}

      {/* 5. Queue tabs */}
      <SampleQueueTabs
        tabs={tabs}
        activeTab={priorityFilter}
        onSelectTab={handleTabSelect}
      />

      {/* 6. Filter card */}
      <div className={styles.filterCard}>
        <div className={styles.filterGroup}>
          <div className={styles.searchBox}>
            <Search className={styles.searchIcon} aria-hidden="true" />
            <input
              ref={searchInputRef}
              id={searchId}
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t("results:approvals.search_placeholder")}
              aria-label={t("results:approvals.search_placeholder")}
              className={styles.searchInput}
              autoComplete="off"
            />
            <span className={styles.shortcutHint} aria-hidden="true">
              /
            </span>
          </div>

          <select
            id={priorityFilterId}
            aria-label={t("results:approvals.priority_filter_aria")}
            value={priorityFilter}
            onChange={(event) =>
              setPriorityFilter(event.target.value as PriorityFilter)
            }
            className={styles.selectDropdown}
          >
            <option value="all">
              {t("results:approvals.all_priorities")}
            </option>
            <option value="critical">
              {t("results:approvals.priority_critical")}
            </option>
            <option value="standard">
              {t("results:approvals.priority_standard")}
            </option>
          </select>

          <select
            id={specimenFilterId}
            aria-label={t("results:approvals.specimen_filter_aria")}
            value={specimenFilter}
            onChange={(event) => setSpecimenFilter(event.target.value)}
            className={styles.selectDropdown}
          >
            <option value="all">
              {t("results:approvals.all_specimen_types")}
            </option>
            {specimenOptions.map((specimen) => (
              <option key={specimen} value={specimen}>
                {specimen}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          className={styles.outlinePill}
          title={t("results:approvals.refresh_title")}
          aria-label={t("results:approvals.refresh_title")}
        >
          <RefreshCw
            className={[
              styles.refreshIcon,
              loading ? styles.spinning : "",
            ]
              .filter(Boolean)
              .join(" ")}
            aria-hidden="true"
          />
          <span>{t("common:actions.refresh")}</span>
        </button>
      </div>

      {/* 7. Main approvals table card */}
      <div className={styles.tableCard}>
        <div className={styles.tableHeader}>
          <div className={styles.tableHeaderLeft}>
            <FileCheck
              className={styles.tableHeaderIcon}
              aria-hidden="true"
            />
            <h2 className={styles.tableHeaderTitle}>
              {t("results:approvals.signoff_title")}
            </h2>
            <span className={styles.countBadge}>
              <bdi dir="ltr">{filteredQueue.length}</bdi>{" "}
              {t("results:approvals.items_pending")}
            </span>
          </div>
        </div>

        {loading ? (
          <div className={styles.loadingPanel}>
            <RefreshCw className={styles.loadingSpinner} aria-hidden="true" />
            <span className={styles.loadingText}>
              {t("results:approvals.loading")}
            </span>
          </div>
        ) : filteredQueue.length === 0 ? (
          <div className={styles.emptyCard}>
            <div className={styles.emptyIconCircle}>
              {hasActiveFilters ? (
                <Search className="w-6 h-6" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
              )}
            </div>
            <h2 className={styles.emptyTitle}>
              {hasActiveFilters
                ? t("results:approvals.empty_search_title")
                : t("results:approvals.empty_title")}
            </h2>
            <p className={styles.emptySubtitle}>
              {hasActiveFilters
                ? t("results:approvals.empty_search_body")
                : t("results:approvals.empty_body")}
            </p>
          </div>
        ) : (
          <div className={styles.tableContainer}>
            <table className={styles.table}>
              <thead className={styles.tableHead}>
                <tr>
                  <th className={styles.th} scope="col">
                    {t("results:columns.priority")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("results:columns.patient")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("results:columns.test")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("results:columns.value_flag")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("results:columns.entered_by")}
                  </th>
                  <th className={styles.th} scope="col">
                    {t("results:columns.waiting")}
                  </th>
                  <th className={styles.thRight} scope="col">
                    {t("results:columns.action")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredQueue.map((item) => {
                  const tone = flagTone(item.flag);
                  const labelKey = flagLabelKey(item.flag);
                  const isBreach = waitingMinutes(item.waiting_time) > 120;

                  return (
                    <tr
                      key={item.result_id}
                      className={[
                        styles.tableRow,
                        item.is_critical ? styles.rowCritical : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      data-testid={`approval-row-${item.result_id}`}
                      data-critical={item.is_critical ? "true" : "false"}
                    >
                      <td className={styles.td}>
                        {item.is_critical ? (
                          <span
                            className={[
                              styles.priorityPill,
                              styles.priorityCritical,
                            ].join(" ")}
                          >
                            <span
                              className={styles.priorityDot}
                              aria-hidden="true"
                            />
                            {t("results:critical_badge")}
                          </span>
                        ) : (
                          <span
                            className={[
                              styles.priorityPill,
                              styles.priorityStandard,
                            ].join(" ")}
                          >
                            <span
                              className={styles.priorityDot}
                              aria-hidden="true"
                            />
                            {t("results:approvals.priority_standard")}
                          </span>
                        )}
                      </td>

                      <td className={styles.td}>
                        <div className={styles.patientName}>
                          <bdi dir="ltr">{item.patient_name}</bdi>
                        </div>
                        <div className={styles.patientMrn}>
                          <bdi dir="ltr">{item.patient_mrn}</bdi>
                        </div>
                      </td>

                      <td className={styles.td}>
                        <div className={styles.testName}>
                          <bdi dir="ltr">{item.test_name}</bdi>
                        </div>
                        <div className={styles.specimenType}>
                          {item.specimen_type ? (
                            <bdi dir="ltr">{item.specimen_type}</bdi>
                          ) : (
                            t("results:approvals.specimen_fallback")
                          )}
                        </div>
                      </td>

                      <td className={styles.td}>
                        <div className={styles.valueCell}>
                          <span
                            className={[
                              styles.valueBadge,
                              item.is_critical ? styles.valueCritical : "",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                          >
                            <bdi dir="ltr">
                              {item.unit
                                ? `${item.value} ${item.unit}`
                                : item.value}
                            </bdi>
                          </span>
                          {tone && labelKey && (
                            <span
                              className={[
                                styles.flagBadge,
                                TONE_CLASS[tone],
                              ].join(" ")}
                            >
                              {t(labelKey)}
                            </span>
                          )}
                          {item.delta_alert && (
                            <span className={styles.deltaAlert}>
                              <bdi dir="ltr">{item.delta_alert}</bdi>
                            </span>
                          )}
                        </div>
                      </td>

                      <td className={styles.td}>
                        <div className={styles.enteredBy}>
                          <bdi dir="ltr">
                            {item.entered_by_name || "—"}
                          </bdi>
                        </div>
                        <div className={styles.enteredAt}>
                          <bdi dir="ltr">{formatTime(item.entered_at)}</bdi>
                        </div>
                      </td>

                      <td className={styles.td}>
                        <span
                          className={[
                            styles.waitingPill,
                            isBreach ? styles.waitingPillBreach : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                        >
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          <bdi dir="ltr">{item.waiting_time}</bdi>
                        </span>
                      </td>

                      <td className={styles.tdRight}>
                        <div className={styles.actionGroup}>
                          <Link
                            to={`/results/${item.result_id}`}
                            aria-label={t(
                              "results:approvals.review_approve_aria",
                              {
                                test: item.test_name,
                                patient: item.patient_name,
                              },
                            )}
                            className={styles.reviewLink}
                          >
                            {t("results:approvals.review_approve")}
                          </Link>
                          <button
                            type="button"
                            onClick={() => openReject(item)}
                            disabled={processingAction}
                            className={styles.rejectButton}
                          >
                            {t("results:approvals.reject")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 8. Reject modal
          The backdrop deliberately has NO onClick handler. A rejection note is
          mandatory and clinical: closing the dialog by clicking outside it
          would silently discard a half-written note, which is the exact
          failure mode this safety gate exists to prevent. Dismissal is limited
          to the three explicit, intentional paths: Escape, the X button, and
          Cancel. */}
      {rejectingItem && (
        <div className={styles.modalBackdrop} role="presentation">
          <div
            className={styles.modalPanel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="reject-modal-title"
          >
            <div className={styles.modalHeader}>
              <h2 id="reject-modal-title" className={styles.modalTitle}>
                <AlertCircle
                  className={styles.modalTitleIcon}
                  aria-hidden="true"
                />
                {t("results:approvals.reject_modal_title")}
              </h2>
              <button
                type="button"
                onClick={closeRejectModal}
                aria-label={t("results:approvals.close_modal_aria")}
                className={styles.closeButton}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <p className={styles.modalBody}>
              <Trans
                i18nKey="results:approvals.reject_modal_body"
                values={{
                  patient: rejectingItem.patient_name,
                  test: rejectingItem.test_name,
                }}
                components={BDI_AND_STRONG}
              />
            </p>

            {rejectError && (
              <div id={rejectErrorId} role="alert" className={styles.modalError}>
                {rejectError}
              </div>
            )}

            <div className={styles.textareaWrap}>
              <textarea
                value={rejectionNote}
                onChange={(event) => {
                  setRejectionNote(event.target.value);
                  if (rejectError) setRejectError(null);
                }}
                placeholder={t("results:approvals.reject_placeholder")}
                aria-label={t("results:approvals.reject_placeholder")}
                aria-invalid={Boolean(rejectError)}
                aria-describedby={rejectError ? rejectErrorId : undefined}
                rows={4}
                maxLength={2000}
                className={[
                  styles.modalTextarea,
                  rejectError ? styles.modalTextareaInvalid : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              />
              <span className={styles.charCount}>
                <bdi dir="ltr">{rejectionNote.length}</bdi>
                {" / "}
                <bdi dir="ltr">2000</bdi>
              </span>
            </div>

            <div className={styles.modalActions}>
              <button
                type="button"
                onClick={closeRejectModal}
                className={styles.outlinePill}
              >
                {t("common:actions.cancel")}
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                disabled={processingAction}
                className={styles.dangerPill}
              >
                {processingAction ? (
                  <RefreshCw
                    className="w-4 h-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertCircle className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{t("results:approvals.confirm_reject")}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ApprovalsQueueScreen;
