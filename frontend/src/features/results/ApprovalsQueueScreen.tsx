/**
 * Screen 23: Approvals Queue (/results/approvals).
 * Roles: Pathologist, Owner.
 *
 * One triage strip answers "what first?" and filters the queue at the same
 * time. Each row shows the value against its range, so the urgent ones can be
 * picked without opening them; approving still happens on the result page.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CloudOff,
  FileCheck,
  Inbox,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { useAuthStore } from "../auth/authStore";
import { ApprovalsTable } from "./approvals/ApprovalsTable";
import { RejectDialog } from "./approvals/RejectDialog";
import { isBreached } from "./approvals/waiting";
import { ResultsAlertModal } from "./ResultsAlertModal";
import { ResultsToastHost } from "./ResultsToastHost";
import {
  claimModal,
  pushErrorToast,
  pushSuccessToast,
  syncNotifications,
  type NotifyItem,
} from "./resultsNotifications";
import { resultsService } from "./resultsService";
import type { ApprovalQueueItem } from "./types";
import { DeskNotice } from "./ui/DeskNotice";
import desk from "./ui/desk.module.css";
import { directionTone } from "./ui/flags";
import styles from "./ApprovalsQueueScreen.module.css";

const BDI = { bdi: <bdi dir="ltr" /> };

type Triage = "all" | "critical" | "standard" | "tat_breach";

/** Which blocking pop-up the desk is showing, if any. */
type DeskAlert =
  | { kind: "critical"; item: ApprovalQueueItem }
  | { kind: "tat"; count: number }
  | null;

const TRIAGE = [
  {
    id: "all",
    testId: "risk-all",
    label: "results:approvals.kpi_pending",
    Icon: Inbox,
    matches: (): boolean => true,
  },
  {
    id: "critical",
    testId: "risk-critical",
    label: "results:approvals.risk_critical",
    Icon: AlertTriangle,
    matches: (item: ApprovalQueueItem): boolean => item.is_critical,
  },
  {
    id: "standard",
    testId: "risk-standard",
    label: "results:approvals.risk_standard",
    Icon: FileCheck,
    matches: (item: ApprovalQueueItem): boolean => !item.is_critical,
  },
  {
    id: "tat_breach",
    testId: "risk-tat",
    label: "results:approvals.risk_tat",
    Icon: Clock,
    matches: isBreached,
  },
] as const;

export function ApprovalsQueueScreen(): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const isAuthorized = user?.role === "pathologist" || user?.role === "owner";

  const [queue, setQueue] = useState<ApprovalQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [deskAlert, setDeskAlert] = useState<DeskAlert>(null);
  const [rejecting, setRejecting] = useState<ApprovalQueueItem | null>(null);

  const [query, setQuery] = useState("");
  const [triage, setTriage] = useState<Triage>("all");
  const [specimen, setSpecimen] = useState("all");

  const searchRef = useRef<HTMLInputElement>(null);
  /** Ids already alerted this session, so a refresh never re-pops old items. */
  const seenIdsRef = useRef<Set<string> | null>(null);

  /** API errors map through the catalogue; anything else uses screen text. */
  const describeError = (err: unknown, fallbackKey: string): string =>
    err instanceof ApiError
      ? messageForError(err, (key) => t(key))
      : t(fallbackKey);

  const loadData = async (): Promise<void> => {
    setLoading(true);
    try {
      const data = await resultsService.getApprovalsQueue();
      setQueue(Array.isArray(data) ? data : []);
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      pushErrorToast(describeError(err, "results:approvals.load_error"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Publish the bell list and raise blocking pop-ups.
   *
   * The first load only seeds the bell: items that were already waiting when the
   * pathologist arrived are not "new". Every later load (Refresh) pops for
   * criticals and turnaround breaches it has not seen before, which is exactly
   * the "a new item entered the queue" trigger. No polling and no extra call —
   * this runs off data that was just loaded.
   */
  useEffect(() => {
    if (loading) return;

    const breached = queue.filter(isBreached);
    const criticals = queue.filter((item) => item.is_critical);

    const items: NotifyItem[] = [
      ...criticals.map((item) => ({
        id: `critical:${item.result_id}`,
        kind: "critical" as const,
        title: item.test_name,
        detail: `${item.patient_name} · ${item.value}${item.unit ? ` ${item.unit}` : ""}`,
        href: `/results/${item.result_id}`,
        at: new Date(item.entered_at).getTime() || Date.now(),
      })),
      ...breached.map((item) => ({
        id: `tat:${item.result_id}`,
        kind: "tat_breach" as const,
        title: item.test_name,
        detail: `${item.patient_name} · ${item.waiting_time}`,
        href: `/results/${item.result_id}`,
        at: new Date(item.entered_at).getTime() || Date.now(),
      })),
    ];
    syncNotifications(items);

    const seen = seenIdsRef.current;
    if (seen === null) {
      seenIdsRef.current = new Set(items.map((item) => item.id));
      return;
    }

    const freshCriticals = criticals.filter(
      (item) => !seen.has(`critical:${item.result_id}`),
    );
    const freshBreaches = breached.filter(
      (item) => !seen.has(`tat:${item.result_id}`),
    );
    for (const item of items) seen.add(item.id);

    const newest = freshCriticals[0];
    if (newest) {
      if (claimModal(`approvals:critical:${newest.result_id}`)) {
        setDeskAlert({ kind: "critical", item: newest });
      }
      return;
    }
    if (
      freshBreaches.length > 0 &&
      claimModal(`approvals:tat:${freshBreaches.length}`)
    ) {
      setDeskAlert({ kind: "tat", count: freshBreaches.length });
    }
  }, [queue, loading]);

  // "/" jumps to search.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const tag = document.activeElement?.tagName ?? "";
      if (event.key !== "/" || /^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const specimenOptions = useMemo(
    () =>
      [...new Set(queue.flatMap((item) => item.specimen_type ?? []))].sort(
        (a, b) => a.localeCompare(b),
      ),
    [queue],
  );

  const visible = useMemo(() => {
    const text = query.toLowerCase().trim();
    const inTriage = TRIAGE.find((entry) => entry.id === triage)?.matches;
    return queue.filter((item) => {
      if (inTriage && !inTriage(item)) return false;
      if (specimen !== "all" && item.specimen_type !== specimen) return false;
      if (!text) return true;
      return [
        item.patient_name,
        item.patient_mrn,
        item.test_name,
        item.accession_id ?? "",
      ].some((field) => field.toLowerCase().includes(text));
    });
  }, [queue, triage, specimen, query]);

  const criticalCount = queue.filter((item) => item.is_critical).length;
  const hasFilters =
    query.trim() !== "" || triage !== "all" || specimen !== "all";

  /**
   * A triage press is a fresh look at the queue: it clears the search and the
   * specimen filter, so a stale one cannot leave the new view empty.
   */
  const selectTriage = (next: Triage): void => {
    setTriage(next);
    setQuery("");
    setSpecimen("all");
  };

  const reject = async (
    item: ApprovalQueueItem,
    note: string,
  ): Promise<string | null> => {
    try {
      await resultsService.approveResult(item.result_id, {
        decision: "rejected",
        note,
      });
    } catch (err) {
      const message = describeError(err, "results:approvals.reject_error");
      pushErrorToast(message);
      return message;
    }
    // The row leaves only after the server has accepted the rejection.
    setQueue((prev) => prev.filter((row) => row.result_id !== item.result_id));
    setRejecting(null);
    pushSuccessToast(
      t("results:approvals.reject_success", {
        patient: item.patient_name,
        test: item.test_name,
      }),
    );
    /* The bell keeps the rejection after the toast is gone. */
    syncNotifications([
      {
        id: `rejection:${item.result_id}`,
        kind: "rejection",
        title: item.test_name,
        detail: `${item.patient_name} · ${t("results:approvals.recollect_requested")}`,
        href: `/results/${item.result_id}`,
        at: Date.now(),
      },
    ]);
    return null;
  };

  // Role restriction view: Pathologist or Owner only.
  if (!isAuthorized) {
    return (
      <div className={desk.page}>
        <DeskNotice
          icon={<ShieldAlert />}
          title={t("results:access_denied.title")}
          body={
            <Trans i18nKey="results:approvals.denied_body" components={BDI} />
          }
          action={
            <Link to="/worklist" className={desk.secondary}>
              <ArrowLeft
                className={[desk.icon, "rtl:rotate-180"].join(" ")}
                aria-hidden="true"
              />
              <span>{t("results:approvals.go_to_worklist")}</span>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className={desk.page}>
      <header className={desk.header}>
        <div>
          <h1 className={desk.title}>{t("results:approvals.title")}</h1>
          <p className={desk.subtitle}>{t("results:approvals.subtitle")}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          aria-label={t("results:approvals.refresh_title")}
          className={desk.secondary}
        >
          <RefreshCw
            className={[desk.icon, loading ? desk.spin : ""].join(" ")}
            aria-hidden="true"
          />
          <span>{t("common:actions.refresh")}</span>
        </button>
      </header>

      <div
        role="group"
        className={styles.triage}
        aria-label={t("results:approvals.risk_strip_aria")}
      >
        {TRIAGE.map(({ id, testId, label, Icon, matches }) => {
          const count = queue.filter(matches).length;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={triage === id}
              onClick={() => selectTriage(id)}
              data-testid={testId}
              data-tone={count > 0 ? id : "none"}
              className={styles.triageItem}
            >
              <Icon className={desk.icon} aria-hidden="true" />
              <span className={styles.triageCount}>{count}</span>
              <span className={styles.triageLabel}>{t(label)}</span>
            </button>
          );
        })}
      </div>

      {criticalCount > 0 ? (
        <p className={styles.critical} data-testid="critical-banner">
          <AlertTriangle className={desk.icon} aria-hidden="true" />
          <span>
            <strong>
              {t("results:approvals.critical_banner", {
                count: criticalCount,
              })}
            </strong>{" "}
            <Trans
              i18nKey="results:approvals.critical_protocol"
              components={BDI}
            />
          </span>
        </p>
      ) : null}

      <div className={styles.toolbar}>
        <div className={styles.search}>
          <Search className={styles.searchIcon} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            name="approvals-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("results:approvals.search_placeholder")}
            aria-label={t("results:approvals.search_placeholder")}
            className={[desk.input, styles.searchInput].join(" ")}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        {/* The server does not always name the specimen; no empty menu. */}
        {specimenOptions.length > 0 ? (
          <select
            aria-label={t("results:approvals.specimen_filter_aria")}
            value={specimen}
            onChange={(event) => setSpecimen(event.target.value)}
            className={desk.select}
          >
            <option value="all">
              {t("results:approvals.all_specimen_types")}
            </option>
            {specimenOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        ) : null}
        {hasFilters ? (
          <button
            type="button"
            onClick={() => selectTriage("all")}
            className={desk.quiet}
          >
            <X className={desk.icon} aria-hidden="true" />
            <span>{t("results:worklist.clear_filters")}</span>
          </button>
        ) : null}
      </div>

      {loading && queue.length === 0 ? (
        <div role="status">
          <span className={desk.srOnly}>{t("results:approvals.loading")}</span>
          <span
            className={[desk.skeleton, desk.skeletonPanel].join(" ")}
            aria-hidden="true"
          />
        </div>
      ) : loadFailed && queue.length === 0 ? (
        <DeskNotice
          level="h2"
          icon={<CloudOff />}
          title={t("results:approvals.load_failed_title")}
          body={t("results:approvals.load_failed_body")}
          action={
            <button
              type="button"
              onClick={() => void loadData()}
              className={desk.secondary}
            >
              {t("results:retry")}
            </button>
          }
        />
      ) : visible.length === 0 ? (
        hasFilters && queue.length > 0 ? (
          <DeskNotice
            level="h2"
            icon={<Search />}
            title={t("results:approvals.empty_search_title")}
            body={t("results:approvals.empty_search_body")}
          />
        ) : (
          <DeskNotice
            level="h2"
            icon={<CheckCircle2 />}
            title={t("results:approvals.empty_title")}
            body={t("results:approvals.empty_body")}
          />
        )
      ) : (
        <ApprovalsTable items={visible} onReject={setRejecting} />
      )}

      <ResultsToastHost />

      {rejecting ? (
        <RejectDialog
          key={rejecting.result_id}
          item={rejecting}
          onReject={(note) => reject(rejecting, note)}
          onClose={() => setRejecting(null)}
        />
      ) : null}

      {/* A critical that just entered the queue. */}
      {deskAlert?.kind === "critical" ? (
        <ResultsAlertModal
          variant="critical"
          eyebrow={t("results:notify.critical_eyebrow")}
          title={t("results:notify.critical_title")}
          value={deskAlert.item.value}
          unit={deskAlert.item.unit}
          flag={t(
            `common:status.flag.${directionTone(deskAlert.item.flag) ?? "critical"}`,
          )}
          lines={[
            <>
              {t("results:columns.patient")}{" "}
              <bdi dir="ltr">{deskAlert.item.patient_name}</bdi>
            </>,
            <>
              <bdi dir="ltr">{deskAlert.item.patient_mrn}</bdi> ·{" "}
              <bdi dir="ltr">{deskAlert.item.waiting_time}</bdi>
            </>,
          ]}
          protocol={
            <Trans
              i18nKey="results:approvals.critical_protocol"
              components={BDI}
            />
          }
          actionLabel={t("results:notify.review_result")}
          onAction={() => {
            const { result_id } = deskAlert.item;
            setDeskAlert(null);
            navigate(`/results/${result_id}`);
          }}
          onDismiss={() => setDeskAlert(null)}
        />
      ) : null}

      {/* Results that just passed the two-hour turnaround. */}
      {deskAlert?.kind === "tat" ? (
        <ResultsAlertModal
          variant="tat"
          eyebrow={t("results:notify.tat_eyebrow")}
          title={t("results:notify.tat_title")}
          count={deskAlert.count}
          lines={[
            <span key="tat-help">{t("results:approvals.risk_tat_help")}</span>,
          ]}
          actionLabel={t("results:notify.view_queue")}
          onAction={() => {
            setDeskAlert(null);
            selectTriage("all");
          }}
          onDismiss={() => setDeskAlert(null)}
        />
      ) : null}
    </div>
  );
}

export default ApprovalsQueueScreen;
