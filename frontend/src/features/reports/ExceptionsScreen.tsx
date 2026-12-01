/**
 * Screen 30: Exceptions Triage Desk (/exceptions).
 * Spec: Doc 03 §5.6, §6.7, 30-exceptions.html.
 * Icons: lucide-react exclusively. No emojis.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  RefreshCw,
  Search,
  Send,
  Truck,
} from "lucide-react";
import { statusLabel } from "../../lib/format";
import { messageForError } from "../../lib/errors";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushErrorToast } from "../results/resultsNotifications";
import { reportsService } from "./reportsService";
import type { ExceptionItem, ExceptionKind, ExceptionsResponse } from "./types";
import styles from "./ExceptionsScreen.module.css";

const TRIAGE_ORDER: readonly ExceptionKind[] = [
  "critical_unacknowledged",
  "failed_generation",
  "failed_delivery",
  "late_transfer",
  "stuck_sample",
] as const;

type TriageFilter = "all" | ExceptionKind;

function getDetail(
  details: Record<string, unknown>,
  key: string,
  fallback = "—",
): string {
  const val = details[key];
  if (val === null || val === undefined || val === "") return fallback;
  return String(val);
}

function formatDurationMinutes(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes < 1) return "<1m";
  if (totalMinutes < 60) return `${Math.round(totalMinutes)}m`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = Math.round(totalMinutes % 60);
  if (hours < 24) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

function computeWaitMinutes(createdAt: string, nowMs: number): number | null {
  const ts = Date.parse(createdAt);
  if (Number.isNaN(ts)) return null;
  return Math.max(0, (nowMs - ts) / 60_000);
}

interface GroupMeta {
  kind: ExceptionKind;
  titleKey: string;
  subtitleKey: string;
  stripLabelKey: string;
  toneClass: string;
  iconBoxClass: string;
  icon: typeof Activity;
}

const GROUP_META: Record<ExceptionKind, GroupMeta> = {
  critical_unacknowledged: {
    kind: "critical_unacknowledged",
    titleKey: "reports:exceptions.critical_title",
    subtitleKey: "reports:exceptions.critical_subtitle",
    stripLabelKey: "reports:exceptions.strip_critical",
    toneClass: styles.toneCritical ?? "",
    iconBoxClass: styles.groupIconCritical ?? "",
    icon: Activity,
  },
  failed_generation: {
    kind: "failed_generation",
    titleKey: "reports:exceptions.failed_gen_title",
    subtitleKey: "reports:exceptions.failed_gen_subtitle",
    stripLabelKey: "reports:exceptions.strip_failed_gen",
    toneClass: styles.toneFailedGen ?? "",
    iconBoxClass: styles.groupIconFailedGen ?? "",
    icon: FileText,
  },
  failed_delivery: {
    kind: "failed_delivery",
    titleKey: "reports:exceptions.failed_del_title",
    subtitleKey: "reports:exceptions.failed_del_subtitle",
    stripLabelKey: "reports:exceptions.strip_failed_del",
    toneClass: styles.toneAmber ?? "",
    iconBoxClass: styles.groupIconAmber ?? "",
    icon: Send,
  },
  late_transfer: {
    kind: "late_transfer",
    titleKey: "reports:exceptions.late_title",
    subtitleKey: "reports:exceptions.late_subtitle",
    stripLabelKey: "reports:exceptions.strip_late",
    toneClass: styles.toneAmber ?? "",
    iconBoxClass: styles.groupIconAmber ?? "",
    icon: Truck,
  },
  stuck_sample: {
    kind: "stuck_sample",
    titleKey: "reports:exceptions.stuck_title",
    subtitleKey: "reports:exceptions.stuck_subtitle",
    stripLabelKey: "reports:exceptions.strip_stuck",
    toneClass: styles.toneNeutral ?? "",
    iconBoxClass: "",
    icon: Clock,
  },
};

function matchesSearch(item: ExceptionItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const mrn = getDetail(item.details, "patient_mrn", "").toLowerCase();
  const accession = getDetail(item.details, "accession_id", "").toLowerCase();
  return (
    item.reference_code.toLowerCase().includes(q) ||
    item.title.toLowerCase().includes(q) ||
    (item.patient_name ?? "").toLowerCase().includes(q) ||
    (item.branch_name ?? "").toLowerCase().includes(q) ||
    mrn.includes(q) ||
    accession.includes(q)
  );
}

interface ExceptionRowProps {
  item: ExceptionItem;
  nowMs: number;
}

function ExceptionRow({ item, nowMs }: ExceptionRowProps): JSX.Element {
  const { t } = useTranslation(["reports", "common"]);
  const waitMins = computeWaitMinutes(item.created_at, nowMs);
  const mrn = getDetail(item.details, "patient_mrn", "");

  let actionTo = `/reports/${item.reference_id}`;
  let actionLabel = t("reports:exceptions.open_report");
  let issueText: string = item.title;

  if (item.kind === "critical_unacknowledged") {
    actionTo = `/results/${getDetail(item.details, "result_id", item.reference_id)}`;
    actionLabel = t("reports:exceptions.review_result");
    issueText = t("reports:exceptions.issue_critical");
  } else if (item.kind === "failed_generation") {
    actionTo = `/reports/${item.reference_id}`;
    actionLabel = t("reports:exceptions.open_report");
    issueText = getDetail(
      item.details,
      "generation_error",
      t("reports:exceptions.generation_error"),
    );
  } else if (item.kind === "failed_delivery") {
    actionTo = `/reports/${item.reference_id}`;
    actionLabel = t("reports:exceptions.open_report");
    const contact = getDetail(
      item.details,
      "contact",
      t("reports:exceptions.no_destination"),
    );
    const err = getDetail(
      item.details,
      "last_error",
      t("reports:exceptions.dispatch_failed"),
    );
    issueText = `${contact} · ${err}`;
  } else if (item.kind === "late_transfer") {
    actionTo = `/samples/${item.reference_id}`;
    actionLabel = t("reports:exceptions.track_sample");
    issueText = t("reports:exceptions.hours_overdue", {
      hours: getDetail(item.details, "hours_late", "0"),
    });
  } else if (item.kind === "stuck_sample") {
    actionTo = `/samples/${item.reference_id}`;
    actionLabel = t("reports:exceptions.open_sample");
    const sampleStatus = statusLabel(
      "sample",
      getDetail(item.details, "sample_status", "pending").toLowerCase(),
      (key) => t(`common:${key}`),
    );
    issueText = `${t("common:labels.status")}: ${sampleStatus}`;
  }

  return (
    <div className={styles.row} data-testid={`exception-row-${item.kind}`}>
      <div className={styles.rowMain}>
        <div className={styles.rowTopLine}>
          <span className={styles.refChip}>
            <bdi dir="ltr">{item.reference_code}</bdi>
          </span>
          <span
            className={[
              styles.rowTitle,
              item.kind === "critical_unacknowledged"
                ? styles.rowTitleCritical
                : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {item.title}
          </span>
        </div>

        <div className={styles.rowIssue}>{issueText}</div>

        <div className={styles.rowMeta}>
          <span>
            {t("reports:exceptions.patient")}:{" "}
            <strong>{item.patient_name || t("common:labels.unknown")}</strong>
          </span>
          {mrn && (
            <span>
              {t("reports:exceptions.mrn_label")}: <bdi dir="ltr">{mrn}</bdi>
            </span>
          )}
          <span>
            {t("reports:exceptions.branch")}:{" "}
            {item.branch_name || t("reports:exceptions.main_lab")}
          </span>
          {waitMins !== null && (
            <span className={styles.waitBadge}>
              {t("reports:exceptions.waiting_for")}{" "}
              <bdi dir="ltr">{formatDurationMinutes(waitMins)}</bdi>
            </span>
          )}
        </div>
      </div>

      <Link
        to={actionTo}
        className={[
          styles.rowAction,
          item.kind === "critical_unacknowledged"
            ? styles.rowActionCritical
            : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <span>{actionLabel}</span>
        <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
      </Link>
    </div>
  );
}

interface ExceptionGroupCardProps {
  kind: ExceptionKind;
  items: ExceptionItem[];
  nowMs: number;
}

function ExceptionGroupCard({
  kind,
  items,
  nowMs,
}: ExceptionGroupCardProps): JSX.Element {
  const { t } = useTranslation(["reports"]);
  const meta = GROUP_META[kind];
  const Icon = meta.icon;
  const isCritical = kind === "critical_unacknowledged";

  return (
    <section
      className={[styles.groupCard, isCritical ? styles.groupCardCritical : ""]
        .filter(Boolean)
        .join(" ")}
      data-testid={`exception-group-${kind}`}
    >
      <div
        className={[
          styles.groupHeader,
          isCritical ? styles.groupHeaderCritical : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div className={styles.groupHeaderLeft}>
          <div
            className={[styles.groupIconBox, meta.iconBoxClass]
              .filter(Boolean)
              .join(" ")}
          >
            <Icon className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <div className={styles.groupTitleRow}>
              <h2 className={styles.groupTitle}>{t(meta.titleKey)}</h2>
              <span
                className={[
                  styles.groupCount,
                  isCritical ? styles.groupCountCritical : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <bdi dir="ltr">{items.length}</bdi>
              </span>
            </div>
            <p className={styles.groupSubtitle}>{t(meta.subtitleKey)}</p>
          </div>
        </div>
      </div>

      <div className={styles.rowsContainer}>
        {items.map((item) => (
          <ExceptionRow key={item.id} item={item} nowMs={nowMs} />
        ))}
      </div>
    </section>
  );
}

export function ExceptionsScreen(): JSX.Element {
  const { t, i18n } = useTranslation(["reports", "common"]);
  const [data, setData] = useState<ExceptionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeKind, setActiveKind] = useState<TriageFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const fetchExceptions = useCallback(
    async (isRefresh = false) => {
      try {
        setLoading(true);
        if (!isRefresh) setErrorMessage(null);
        const res = await reportsService.getExceptions();
        setData(res);
        setErrorMessage(null);
        setLastCheckedAt(new Date());
      } catch (err) {
        const msg = messageForError(err, (key) => t(`common:${key}`));
        if (isRefresh && data) {
          pushErrorToast(msg);
        } else {
          setErrorMessage(msg);
        }
      } finally {
        setLoading(false);
      }
    },
    [data, t],
  );

  useEffect(() => {
    void fetchExceptions(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // '/' focuses search when not inside an input/textarea/select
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

  const totalCount = data?.counts.total ?? 0;
  const nowMs = lastCheckedAt?.getTime() ?? Date.now();

  const lastCheckedFormatted = useMemo(() => {
    if (!lastCheckedAt) return "—";
    const locale = i18n.resolvedLanguage === "ur" ? "ur-PK" : "en-GB";
    return lastCheckedAt.toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
    });
  }, [i18n.resolvedLanguage, lastCheckedAt]);

  const oldestWaitingFormatted = useMemo(() => {
    if (!data?.results.length) return "—";
    let maxMins = -1;
    for (const item of data.results) {
      const mins = computeWaitMinutes(item.created_at, nowMs);
      if (mins !== null && mins > maxMins) maxMins = mins;
    }
    return maxMins >= 0 ? formatDurationMinutes(maxMins) : "—";
  }, [data, nowMs]);

  const filteredResults = useMemo(() => {
    const items = data?.results ?? [];
    return items.filter((item) => {
      if (activeKind !== "all" && item.kind !== activeKind) return false;
      return matchesSearch(item, searchQuery);
    });
  }, [activeKind, data, searchQuery]);

  const groupedByTriageOrder = useMemo(() => {
    return TRIAGE_ORDER.map((kind) => ({
      kind,
      items: filteredResults.filter((item) => item.kind === kind),
    })).filter((group) => group.items.length > 0);
  }, [filteredResults]);

  const handleToggleKind = (kind: ExceptionKind) => {
    setActiveKind((prev) => (prev === kind ? "all" : kind));
  };

  const hasActiveFilter = activeKind !== "all" || searchQuery.trim() !== "";

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      {/* Header */}
      <header className={styles.header}>
        <div>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{t("reports:exceptions.title")}</h1>
            <span
              className={[
                styles.statusBadge,
                totalCount > 0
                  ? styles.statusBadgeActive
                  : styles.statusBadgeClear,
              ].join(" ")}
            >
              {t("reports:exceptions.actionable", { count: totalCount })}
            </span>
          </div>
          <p className={styles.subtitle}>{t("reports:exceptions.subtitle")}</p>
        </div>

        <div className={styles.headerActions}>
          <button
            type="button"
            onClick={() => void fetchExceptions(Boolean(data))}
            disabled={loading}
            className={styles.refreshBtn}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? styles.spinIcon : ""}`}
              aria-hidden="true"
            />
            <span>{t("common:actions.refresh")}</span>
          </button>
        </div>
      </header>

      {/* Top Triage Strip (critical -> failed_generation -> failed_delivery -> late_transfer -> stuck_sample) */}
      <div
        className={styles.triageStrip}
        role="group"
        aria-label={t("reports:exceptions.triage_strip_aria")}
      >
        {TRIAGE_ORDER.map((kind) => {
          const meta = GROUP_META[kind];
          const Icon = meta.icon;
          const count = data?.counts[kind] ?? 0;
          const isActive = activeKind === kind;
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={isActive}
              data-testid={`triage-filter-${kind}`}
              onClick={() => handleToggleKind(kind)}
              className={[
                styles.triageItem,
                meta.toneClass,
                isActive ? styles.triageItemActive : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <Icon className={styles.triageIcon} aria-hidden="true" />
              <span className={styles.triageBody}>
                <span className={styles.triageCount}>
                  <bdi dir="ltr">{count}</bdi>
                </span>
                <span className={styles.triageLabel}>
                  {t(meta.stripLabelKey)}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* KPI Row */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>
            {t("reports:exceptions.kpi_total")}
          </span>
          <span className={styles.kpiValue}>
            <bdi dir="ltr">{totalCount}</bdi>
          </span>
        </div>
        <div
          className={[
            styles.kpiCard,
            (data?.counts.critical_unacknowledged ?? 0) > 0
              ? styles.kpiCardCritical
              : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <span className={styles.kpiLabel}>
            {t("reports:exceptions.kpi_critical")}
          </span>
          <span className={styles.kpiValue}>
            <bdi dir="ltr">{data?.counts.critical_unacknowledged ?? 0}</bdi>
          </span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>
            {t("reports:exceptions.kpi_oldest")}
          </span>
          <span className={styles.kpiValue}>
            <bdi dir="ltr">{oldestWaitingFormatted}</bdi>
          </span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>
            {t("reports:exceptions.kpi_last_checked")}
          </span>
          <span className={styles.kpiValue}>
            <bdi dir="ltr">{lastCheckedFormatted}</bdi>
          </span>
        </div>
      </div>

      {/* Search & Active Filter Toolbar */}
      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <Search className={styles.searchIcon} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("reports:exceptions.search_placeholder")}
            aria-label={t("reports:exceptions.search_placeholder")}
            className={styles.searchInput}
          />
        </div>
        {hasActiveFilter && (
          <div className={styles.filterMeta}>
            <span>
              {t("reports:exceptions.showing_count", {
                shown: filteredResults.length,
                total: totalCount,
              })}
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveKind("all");
                setSearchQuery("");
              }}
              className={styles.clearFilterBtn}
            >
              {t("reports:exceptions.clear_filters")}
            </button>
          </div>
        )}
      </div>

      {/* Error Card */}
      {errorMessage && !data && (
        <div role="alert" className={styles.errorCard}>
          <div className={styles.errorCardLeft}>
            <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchExceptions(false)}
            className={styles.retryBtn}
          >
            {t("common:actions.retry")}
          </button>
        </div>
      )}

      {/* Body States */}
      {loading && !data ? (
        <div
          className={styles.skeletonStack}
          aria-label={t("reports:exceptions.scanning")}
        >
          <div className={styles.skeletonCard} />
          <div className={styles.skeletonRow} />
          <div className={styles.skeletonRow} />
        </div>
      ) : !errorMessage && totalCount === 0 ? (
        <section
          className={styles.stateCard}
          data-testid="exceptions-empty-state"
        >
          <div className={styles.emptyHeroIcon}>
            <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
          </div>
          <h2 className={styles.stateTitle}>
            {t("reports:exceptions.empty_title")}
          </h2>
          <p className={styles.stateBody}>
            {t("reports:exceptions.empty_body")}
          </p>
          <div className={styles.lastCheckedText}>
            {t("reports:exceptions.last_checked_at")}:{" "}
            <bdi dir="ltr">{lastCheckedFormatted}</bdi>
          </div>
          <div className={styles.emptyCountsGrid}>
            {TRIAGE_ORDER.map((kind) => (
              <div key={kind} className={styles.emptyCountPill}>
                <span>{t(GROUP_META[kind].stripLabelKey)}</span>
                <span className={styles.emptyCountZero}>
                  <bdi dir="ltr">0</bdi>
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : groupedByTriageOrder.length === 0 ? (
        <section className={styles.stateCard}>
          <h2 className={styles.stateTitle}>
            {t("reports:exceptions.filtered_empty_title")}
          </h2>
          <p className={styles.stateBody}>
            {t("reports:exceptions.filtered_empty_body")}
          </p>
          <button
            type="button"
            onClick={() => {
              setActiveKind("all");
              setSearchQuery("");
            }}
            className={styles.clearFilterBtn}
          >
            {t("reports:exceptions.clear_filters")}
          </button>
        </section>
      ) : (
        <div className={styles.groupsList}>
          {groupedByTriageOrder.map((group) => (
            <ExceptionGroupCard
              key={group.kind}
              kind={group.kind}
              items={group.items}
              nowMs={nowMs}
            />
          ))}
        </div>
      )}
    </div>
  );
}
export default ExceptionsScreen;
