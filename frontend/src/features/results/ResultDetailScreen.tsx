/**
 * Screen 24: Result Detail (/results/:id).
 * Spec: Doc 03 §5.5 RS-4–RS-10, 24-result-detail.html.
 * Roles: Pathologist, Technician; Manager records critical notifications.
 * Icons: lucide-react exclusively.
 *
 * Verdict-First sign-off desk. Reading order is the decision order: what the
 * number is and where it sits against its range, then who it belongs to, then
 * the decision, then the supporting audit. Red is reserved for critical, and the
 * single filled button on the page is Submit decision.
 */

import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Edit3,
  FlaskConical,
  Info,
  PhoneCall,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { resultsService } from "./resultsService";
import type { ResultDetailRecord, ResultFlag } from "./types";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { CriticalNotificationForm } from "./CriticalNotificationForm";
import { ResultsToastHost, TOAST_REGION_ID } from "./ResultsToastHost";
import { ResultsAlertModal } from "./ResultsAlertModal";
import {
  claimModal,
  pushErrorToast,
  pushSuccessToast,
  syncNotifications,
} from "./resultsNotifications";
import styles from "./ResultDetailScreen.module.css";

const BDI = { bdi: <bdi dir="ltr" /> };

type FlagTone = "critical" | "high" | "low" | "normal" | "abnormal" | null;

/** Mirrors the Approvals five-tone mapping so one flag looks the same everywhere. */
function flagTone(flag: ResultFlag | null, isCritical: boolean): FlagTone {
  if (isCritical || flag === "critical") return "critical";
  if (flag === "critical_high" || flag === "high") return "high";
  if (flag === "critical_low" || flag === "low") return "low";
  if (flag === "normal") return "normal";
  if (flag === "abnormal") return "abnormal";
  return null;
}

const VALUE_CLASS: Record<Exclude<FlagTone, null>, string> = {
  critical: styles.heroValueCritical ?? "",
  high: styles.heroValueHigh ?? "",
  low: styles.heroValueLow ?? "",
  normal: styles.heroValueNormal ?? "",
  abnormal: styles.heroValueAbnormal ?? "",
};

const FLAG_CLASS: Record<Exclude<FlagTone, null>, string> = {
  critical: styles.flagCritical ?? "",
  high: styles.flagHigh ?? "",
  low: styles.flagLow ?? "",
  normal: styles.flagNormal ?? "",
  abnormal: styles.flagAbnormal ?? "",
};

const MARKER_CLASS: Record<Exclude<FlagTone, null>, string> = {
  critical: styles.rangeMarkerCritical ?? "",
  high: styles.rangeMarkerHigh ?? "",
  low: styles.rangeMarkerLow ?? "",
  normal: styles.rangeMarkerNormal ?? "",
  abnormal: styles.rangeMarkerAbnormal ?? "",
};

/** "3.5 – 5.1 mmol/L" -> { low: 3.5, high: 5.1 }. Null when unparseable. */
function parseRange(range: string): { low: number; high: number } | null {
  const match =
    /(-?\d+(?:[.,]\d+)?)\s*(?:–|—|\.\.|to|-)\s*(-?\d+(?:[.,]\d+)?)/i.exec(
      range,
    );
  if (!match) return null;
  const low = Number((match[1] ?? "").replace(",", "."));
  const high = Number((match[2] ?? "").replace(",", "."));
  if (!Number.isFinite(low) || !Number.isFinite(high) || high < low)
    return null;
  return { low, high };
}

function parseNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function stamp(iso: string): string {
  return new Date(iso).toLocaleString([], {
    timeZone: "Asia/Karachi",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function ResultDetailScreen(): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const canApprove = user?.role === "pathologist" || user?.role === "owner";
  const canAmend =
    user?.role === "technician" ||
    user?.role === "pathologist" ||
    user?.role === "owner";
  // Doc 03 §8.5: "no other role may" record a critical notification. The API
  // also lets the Owner through (RESULT_NOTIFY_ROLES); the documents do not.
  const canNotify = user?.role === "manager" || user?.role === "pathologist";
  const backPath =
    user?.role === "technician"
      ? "/worklist"
      : user?.role === "manager" || user?.role === "reception"
        ? "/exceptions"
        : "/results/approvals";

  const [detail, setDetail] = useState<ResultDetailRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCriticalAlert, setShowCriticalAlert] = useState(false);

  // Decision Form State
  const [decision, setDecision] = useState<"approved" | "rejected">("approved");
  const [decisionNote, setDecisionNote] = useState("");
  const [attestation, setAttestation] = useState(false);
  const [submittingDecision, setSubmittingDecision] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  /** API errors map through the catalogue; anything else uses screen text. */
  const describeError = (err: unknown, fallbackKey: string): string =>
    err instanceof ApiError
      ? messageForError(err, (key) => t(key))
      : t(fallbackKey);

  useEffect(() => {
    if (!id) return;
    // A reused route must never carry the previous result's attestation.
    setAttestation(false);
    setDecisionNote("");
    setFormError(null);
    async function loadData() {
      try {
        setLoading(true);
        const data = await resultsService.getResultDetail(id!);
        if (!data) {
          pushErrorToast(t("results:detail.not_found_body"));
        } else {
          setDetail(data);
        }
      } catch (err) {
        pushErrorToast(describeError(err, "results:detail.load_error"));
      } finally {
        setLoading(false);
      }
    }
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  /**
   * Opening a critical result raises the blocking alert exactly once per result,
   * and republishes this result to the bell. Both read the record that is
   * already loaded; nothing is fetched here.
   */
  useEffect(() => {
    if (!detail || !id) return;
    if (detail.is_critical) {
      syncNotifications([
        {
          id: `critical:${detail.id}`,
          kind: "critical",
          title: detail.test_name,
          detail: `${detail.patient_name} · ${detail.value}${detail.unit ? ` ${detail.unit}` : ""}`,
          href: `/results/${detail.id}`,
          at: Date.now(),
        },
      ]);
      if (claimModal(`detail:critical:${id}`)) setShowCriticalAlert(true);
    }
  }, [detail, id]);

  const handleSubmitDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;

    if (decision === "rejected" && !decisionNote.trim()) {
      setFormError(t("results:detail.rejection_note_required"));
      pushErrorToast(t("results:detail.rejection_note_required"));
      return;
    }
    if (decision === "approved" && !attestation) {
      setFormError(t("results:detail.attestation_required"));
      pushErrorToast(t("results:detail.attestation_required"));
      return;
    }

    try {
      setSubmittingDecision(true);
      setFormError(null);
      await resultsService.approveResult(id, {
        decision,
        note: decisionNote.trim() || undefined,
        range_override: false,
        attestation: decision === "approved" ? attestation : false,
      });

      pushSuccessToast(
        decision === "approved"
          ? t("results:detail.decision_approved_success")
          : t("results:detail.decision_rejected_success"),
      );
      if (decision === "rejected") {
        syncNotifications([
          {
            id: `rejection:${detail?.id ?? id}`,
            kind: "rejection",
            title: detail?.test_name ?? t("results:amend.test_fallback"),
            detail: detail
              ? `${detail.patient_name} · ${t("results:approvals.recollect_requested")}`
              : "",
            href: `/results/${detail?.id ?? id}`,
            at: Date.now(),
          },
        ]);
      }
      setTimeout(() => {
        navigate("/results/approvals");
      }, 1200);
    } catch (err) {
      const message = describeError(err, "results:detail.decision_error");
      setFormError(message);
      pushErrorToast(message);
    } finally {
      setSubmittingDecision(false);
    }
  };

  const handleWithdraw = async () => {
    if (!id) return;
    try {
      setWithdrawing(true);
      await resultsService.withdrawResult(id);
      pushSuccessToast(t("results:detail.withdraw_success"));
      setTimeout(() => {
        navigate("/results/approvals");
      }, 1200);
    } catch (err) {
      pushErrorToast(describeError(err, "results:detail.withdraw_error"));
    } finally {
      setWithdrawing(false);
    }
  };

  /* ---------------- Verdict derivation (from loaded data only) ------------- */

  const tone = flagTone(detail?.flag ?? null, Boolean(detail?.is_critical));
  const parsedRange = useMemo(
    () => (detail?.matched_range ? parseRange(detail.matched_range) : null),
    [detail?.matched_range],
  );
  const numericValue = detail ? parseNumber(detail.value) : null;

  /**
   * The bar's domain brackets the interval and the value, then pads it, so a
   * panic value sitting far above the range still lands inside the track.
   */
  const scale = useMemo(() => {
    if (!parsedRange || numericValue === null) return null;
    const { low, high } = parsedRange;
    const span = high - low || Math.abs(high) * 0.5 || 1;
    const min = Math.min(low, numericValue) - span * 0.5;
    const max = Math.max(high, numericValue) + span * 0.5;
    const width = max - min || 1;
    const pct = (value: number): number =>
      Math.min(100, Math.max(0, ((value - min) / width) * 100));
    return {
      bandStart: pct(low),
      bandEnd: pct(high),
      marker: pct(numericValue),
      low,
      high,
    };
  }, [parsedRange, numericValue]);

  const verdictKey =
    numericValue === null || !parsedRange
      ? null
      : numericValue > parsedRange.high
        ? "results:detail.verdict_above"
        : numericValue < parsedRange.low
          ? "results:detail.verdict_below"
          : "results:detail.verdict_within";

  /* ------------------------------ Renders ------------------------------- */

  if (loading) {
    return (
      <div className={styles.pageContainer}>
        <ResultsToastHost />
        <div className={styles.loadingPanel}>
          <RefreshCw className={styles.loadingSpinner} aria-hidden="true" />
          <span className={styles.loadingText}>
            {t("results:detail.loading")}
          </span>
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className={styles.pageContainer}>
        <ResultsToastHost />
        <div className={styles.deniedCard}>
          <AlertCircle className={styles.deniedIcon} aria-hidden="true" />
          <h2 className={styles.deniedTitle}>
            {t("results:detail.not_found_title")}
          </h2>
          <p className={styles.deniedBody}>
            {t("results:detail.not_found_body")}
          </p>
          <Link to={backPath} className={styles.neutralButton}>
            <ArrowLeft
              className={[styles.buttonIcon, "rtl:rotate-180"].join(" ")}
            />
            <span>{t("common:actions.back")}</span>
          </Link>
        </div>
      </div>
    );
  }

  /* Strip rows are dropped when their data is absent, so a missing specimen
     never reads as three consecutive "Not recorded" fields. */
  const demographic =
    detail.patient_sex === "M"
      ? t("results:sex_male")
      : detail.patient_sex === "F"
        ? t("results:sex_female")
        : null;
  const age =
    detail.patient_age_years !== undefined
      ? t("results:age_short", { age: detail.patient_age_years })
      : null;

  const stripRows: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: t("results:detail.specimen"), value: detail.specimen_type ?? "" },
    {
      label: t("results:test_code"),
      value: detail.test_code ?? "",
      mono: true,
    },
    {
      label: t("results:detail.entered_at"),
      value: detail.entered_at ? stamp(detail.entered_at) : "",
      mono: true,
    },
    {
      label: t("results:columns.entered_by"),
      value: detail.entered_by_name ?? "",
    },
    {
      label: t("results:columns.accession"),
      value: detail.accession_id ?? "",
      mono: true,
    },
    { label: t("results:detail.method_label"), value: detail.method ?? "" },
    { label: t("results:detail.analyzer_label"), value: detail.analyzer ?? "" },
  ].filter((row) => row.value.trim().length > 0);

  // Only an entered result can be decided; the server refuses the rest.
  const canShowDecisionForm = canApprove && detail.status === "entered";
  const noteInvalid = formError === t("results:detail.rejection_note_required");

  return (
    <div className={styles.pageContainer}>
      <ResultsToastHost />

      {/* 1. Header */}
      <header className={styles.headerArea}>
        <nav
          aria-label={t("results:breadcrumb_aria")}
          className={styles.breadcrumbNav}
        >
          <Link to="/results/approvals" className={styles.breadcrumbLink}>
            <ShieldCheck className={styles.breadcrumbIcon} aria-hidden="true" />
            <span>{t("common:nav.approvals")}</span>
          </Link>
          <span className={styles.breadcrumbSeparator} aria-hidden="true">
            /
          </span>
          <span className={styles.breadcrumbMono}>
            <bdi dir="ltr">{detail.accession_id}</bdi>
          </span>
          <span className={styles.breadcrumbSeparator} aria-hidden="true">
            /
          </span>
          <span className={styles.breadcrumbCurrent}>
            <bdi dir="ltr">{detail.test_name}</bdi>
          </span>
        </nav>

        <div className={styles.titleRow}>
          <div className={styles.titleGroup}>
            <h1 className={styles.pageTitle}>
              <bdi dir="ltr">{detail.test_name}</bdi>
            </h1>
            {detail.is_critical ? (
              <span className={styles.criticalPill}>
                <span className={styles.criticalDot} aria-hidden="true" />
                {t("results:critical_badge")}
              </span>
            ) : null}

            <span className={styles.patientPill}>
              <span className={styles.patientLabel}>
                {t("results:columns.patient")}
              </span>
              <span className={styles.patientName}>
                <bdi dir="ltr">{detail.patient_name}</bdi>
              </span>
              <span className={styles.patientSeparator} aria-hidden="true">
                ·
              </span>
              <span className={styles.patientMono}>
                <bdi dir="ltr">{detail.patient_mrn}</bdi>
              </span>
              {demographic || age ? (
                <>
                  <span className={styles.patientSeparator} aria-hidden="true">
                    ·
                  </span>
                  <span className={styles.patientMeta}>
                    {demographic ? <bdi dir="ltr">{demographic}</bdi> : null}
                    {demographic && age ? ", " : null}
                    {age ? <bdi dir="ltr">{age}</bdi> : null}
                  </span>
                </>
              ) : null}
            </span>
          </div>

          <div className={styles.headerActions}>
            {detail.status === "entered" &&
            canAmend &&
            detail.entered_by_name === user?.email ? (
              <button
                type="button"
                onClick={handleWithdraw}
                disabled={withdrawing}
                className={[styles.neutralButton, styles.neutralDanger].join(
                  " ",
                )}
              >
                {withdrawing ? (
                  <RefreshCw className={styles.spinner} aria-hidden="true" />
                ) : (
                  <RotateCcw className={styles.buttonIcon} aria-hidden="true" />
                )}
                <span>{t("results:detail.withdraw")}</span>
              </button>
            ) : null}

            {canAmend ? (
              <Link
                to={`/results/${id}/amend`}
                className={styles.neutralButton}
              >
                <Edit3 className={styles.buttonIcon} aria-hidden="true" />
                <span>{t("results:amend_result")}</span>
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      {/* 2. Hero verdict: the number, its flag, and where it sits */}
      <section className={[styles.panelCard, styles.heroCard].join(" ")}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <FlaskConical className={styles.cardIcon} aria-hidden="true" />
            <h2 className={styles.cardTitle}>
              {t("results:detail.card_details")}
            </h2>
          </div>
          {detail.test_code ? (
            <span className={styles.chipMono}>
              <bdi dir="ltr">{detail.test_code}</bdi>
            </span>
          ) : null}
        </div>

        <div className={styles.heroGrid}>
          <div>
            <p className={styles.heroEyebrow}>
              {t("results:detail.hero_eyebrow")}
            </p>
            <div className={styles.valueRow}>
              <span
                className={[
                  styles.heroValue,
                  tone ? VALUE_CLASS[tone] : styles.heroValueNormal,
                ].join(" ")}
                data-testid="verdict-value"
              >
                <bdi dir="ltr">{detail.value}</bdi>
              </span>
              {detail.unit ? (
                <span className={styles.heroUnit}>
                  <bdi dir="ltr">{detail.unit}</bdi>
                </span>
              ) : null}
              <span
                className={[
                  styles.flagPill,
                  tone ? FLAG_CLASS[tone] : styles.flagNeutral,
                ].join(" ")}
              >
                {detail.is_critical
                  ? t("results:detail.flag_critical")
                  : detail.flag
                    ? t(`common:status.flag.${detail.flag}`)
                    : t("results:detail.no_flag")}
              </span>
            </div>
            {verdictKey ? (
              <p className={styles.heroVerdictLine}>{t(verdictKey)}</p>
            ) : null}
          </div>

          <div className={styles.refBlock}>
            <div className={styles.refHead}>
              <span className={styles.refLabel}>
                {t("results:columns.reference")}
              </span>
              {parsedRange && detail.matched_range ? (
                <span className={styles.refValue}>
                  <bdi dir="ltr">{detail.matched_range}</bdi>
                </span>
              ) : null}
            </div>

            {scale ? (
              <>
                <div
                  className={styles.rangeBar}
                  role="img"
                  aria-label={t("results:detail.range_bar_aria", {
                    value: detail.value,
                    low: scale.low,
                    high: scale.high,
                  })}
                  data-testid="range-bar"
                >
                  <span
                    className={styles.rangeBand}
                    style={{
                      insetInlineStart: `${scale.bandStart}%`,
                      insetInlineEnd: `${100 - scale.bandEnd}%`,
                    }}
                  />
                  <span
                    className={[
                      styles.rangeMarker,
                      tone ? MARKER_CLASS[tone] : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    style={{ insetInlineStart: `${scale.marker}%` }}
                  />
                </div>
                <div className={styles.rangeScale}>
                  <span style={{ insetInlineStart: `${scale.bandStart}%` }}>
                    <bdi dir="ltr">{scale.low}</bdi>
                  </span>
                  <span style={{ insetInlineStart: `${scale.bandEnd}%` }}>
                    <bdi dir="ltr">{scale.high}</bdi>
                  </span>
                </div>
              </>
            ) : (
              <div className={styles.refMissing} data-testid="range-missing">
                <Info className={styles.missingIcon} aria-hidden="true" />
                <div className={styles.refMissingBody}>
                  <p className={styles.refMissingTitle}>
                    {t("results:detail.range_missing")}
                  </p>
                  <p className={styles.refMissingHelp}>
                    {t("results:detail.range_missing_help")}
                  </p>
                </div>
              </div>
            )}

            {detail.critical_threshold ? (
              <p className={styles.refValue}>
                <Trans
                  i18nKey="results:detail.panic_threshold"
                  values={{ range: detail.critical_threshold }}
                  components={BDI}
                />
              </p>
            ) : (
              <div className={styles.refMissing}>
                <AlertTriangle
                  className={styles.missingIcon}
                  aria-hidden="true"
                />
                <div className={styles.refMissingBody}>
                  <p className={styles.refMissingTitle}>
                    {t("results:detail.panic_missing")}
                  </p>
                  <p className={styles.refMissingHelp}>
                    {t("results:detail.panic_missing_help")}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Compact context strip — only rows that carry data */}
      {stripRows.length > 0 ? (
        <section className={[styles.panelCard, styles.stripCard].join(" ")}>
          <div className={styles.stripGrid}>
            {stripRows.map((row) => (
              <div key={row.label} className={styles.stripCell}>
                <span className={styles.stripLabel}>{row.label}</span>
                <span
                  className={
                    row.mono ? styles.stripValueMono : styles.stripValue
                  }
                >
                  <bdi dir="ltr">{row.value}</bdi>
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* 4. Secondary evidence */}
      <div className={styles.secondaryGrid}>
        <section className={styles.panelCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <TrendingUp
                className={[styles.cardIcon, styles.cardIconWarning].join(" ")}
                aria-hidden="true"
              />
              <h2 className={styles.cardTitle}>
                {t("results:detail.delta_title")}
              </h2>
            </div>
            {detail.previous_value ? (
              <span className={styles.alertBadge}>
                <AlertTriangle
                  className={styles.alertBadgeIcon}
                  aria-hidden="true"
                />
                <span>
                  {detail.delta_note ? (
                    <bdi dir="ltr">{detail.delta_note}</bdi>
                  ) : (
                    t("results:detail.prior_available")
                  )}
                </span>
              </span>
            ) : null}
          </div>

          {detail.previous_value ? (
            <div className={styles.innerPanel}>
              <div className={styles.deltaCompare}>
                <div>
                  <p className={styles.innerPanelTitle}>
                    <Trans
                      i18nKey="results:detail.previous_approved"
                      values={{ value: detail.previous_value }}
                      components={{
                        bdi: <bdi dir="ltr" className={styles.resultMono} />,
                      }}
                    />
                  </p>
                  {detail.previous_date ? (
                    <p className={styles.innerPanelMeta}>
                      <Trans
                        i18nKey="results:detail.validated_on"
                        values={{ date: detail.previous_date }}
                        components={BDI}
                      />
                    </p>
                  ) : null}
                </div>
                {detail.shift_rate ? (
                  <div className={styles.deltaRate}>
                    <span className={styles.deltaRateLabel}>
                      {t("results:detail.shift_rate_label")}
                    </span>
                    <span className={styles.deltaRateValue}>
                      <bdi dir="ltr">{detail.shift_rate}</bdi>
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <p className={styles.mutedPanel}>{t("results:detail.no_prior")}</p>
          )}
        </section>

        {detail.is_critical || detail.critical_notification ? (
          <section className={styles.panelCard}>
            <div className={styles.cardHeader}>
              <div className={styles.cardTitleGroup}>
                <PhoneCall className={styles.cardIcon} aria-hidden="true" />
                <h2 className={styles.cardTitle}>
                  {t("results:detail.critical_notification_title")}
                </h2>
              </div>
              {detail.critical_notification ? (
                <span
                  className={[
                    styles.readBackBadge,
                    detail.critical_notification.read_back
                      ? styles.readBackYes
                      : styles.readBackNo,
                  ].join(" ")}
                >
                  <Trans
                    i18nKey="results:detail.read_back"
                    values={{
                      value: detail.critical_notification.read_back
                        ? t("common:labels.yes")
                        : t("common:labels.no"),
                    }}
                    components={BDI}
                  />
                </span>
              ) : (
                <span className={styles.readBackBadge}>
                  {t("common:labels.not_recorded")}
                </span>
              )}
            </div>

            {detail.critical_notification ? (
              <div className={styles.innerPanel}>
                <span className={styles.innerPanelLabel}>
                  {t("results:detail.verbal_dispatch")}
                </span>
                <p className={styles.innerPanelTitle}>
                  <Trans
                    i18nKey="results:detail.notified"
                    values={{
                      name: detail.critical_notification.notified_name,
                    }}
                    components={BDI}
                  />
                </p>
                <p className={styles.innerPanelMeta}>
                  <Trans
                    i18nKey="results:detail.notified_at"
                    values={{
                      date: stamp(detail.critical_notification.notified_at),
                    }}
                    components={BDI}
                  />
                </p>
              </div>
            ) : (
              <>
                <p className={styles.mutedPanel}>
                  {t("results:detail.no_notification")}
                </p>
                {canNotify ? (
                  <CriticalNotificationForm
                    key={detail.id}
                    resultId={detail.id}
                    approvedAt={detail.approved_at}
                    onRecorded={(record) =>
                      setDetail((current) =>
                        current?.id === record.result_id
                          ? { ...current, critical_notification: record }
                          : current,
                      )
                    }
                  />
                ) : null}
              </>
            )}

            <div className={styles.complianceNote}>
              <ShieldCheck
                className={styles.complianceIcon}
                aria-hidden="true"
              />
              <span>
                <Trans
                  i18nKey="results:detail.iso_compliance"
                  components={BDI}
                />
              </span>
            </div>
          </section>
        ) : null}
      </div>

      {/* 5. Decision — the primary action */}
      <section className={[styles.panelCard, styles.decisionCard].join(" ")}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <ShieldCheck className={styles.cardIcon} aria-hidden="true" />
            <h2 className={styles.cardTitle}>
              {t("results:detail.decision_title")}
            </h2>
          </div>
          <span className={styles.chipMono}>
            <Clock className="w-3 h-3 me-1 rtl:rotate-180" aria-hidden="true" />
            {t("results:detail.signoff_desk")}
          </span>
        </div>

        {canShowDecisionForm ? (
          <form onSubmit={handleSubmitDecision} className={styles.decisionForm}>
            <div
              className={styles.verdictOptions}
              role="radiogroup"
              aria-label={t("results:detail.decision_title")}
            >
              <label
                className={[
                  styles.verdictOption,
                  decision === "approved" ? styles.verdictApproveSelected : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <span className={styles.verdictOptionHead}>
                  <input
                    type="radio"
                    name="decision"
                    value="approved"
                    checked={decision === "approved"}
                    onChange={() => setDecision("approved")}
                    className={styles.verdictRadio}
                  />
                  <span className={styles.verdictLabel}>
                    {t("results:detail.approve")}
                  </span>
                </span>
                <span className={styles.verdictHelp}>
                  {t("results:detail.release_to_ehr")}
                </span>
              </label>

              <label
                className={[
                  styles.verdictOption,
                  decision === "rejected" ? styles.verdictRejectSelected : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <span className={styles.verdictOptionHead}>
                  <input
                    type="radio"
                    name="decision"
                    value="rejected"
                    checked={decision === "rejected"}
                    onChange={() => setDecision("rejected")}
                    className={styles.verdictRadio}
                  />
                  <span className={styles.verdictLabel}>
                    {t("results:detail.reject")}
                  </span>
                </span>
                <span className={styles.verdictHelp}>
                  {t("results:detail.request_recollect")}
                </span>
              </label>
            </div>

            <div>
              <div className={styles.noteHead}>
                <label htmlFor="decision-note-input">
                  {t("results:detail.decision_note")}
                </label>
                {decision === "rejected" ? (
                  <span className={styles.mandatoryTag}>
                    {t("results:detail.mandatory_for_rejection")}
                  </span>
                ) : null}
              </div>
              <textarea
                id="decision-note-input"
                value={decisionNote}
                onChange={(e) => {
                  setDecisionNote(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder={t("results:detail.decision_placeholder")}
                aria-label={t("results:detail.decision_note")}
                aria-invalid={noteInvalid}
                aria-describedby={formError ? TOAST_REGION_ID : undefined}
                rows={3}
                className={styles.noteInput}
              />
            </div>

            {decision === "approved" ? (
              <label className={styles.attestationBox}>
                <input
                  type="checkbox"
                  checked={attestation}
                  onChange={(e) => setAttestation(e.target.checked)}
                  className={styles.attestationInput}
                />
                <span>{t("results:detail.attestation")}</span>
              </label>
            ) : null}

            <div className={styles.policyNote}>
              <Info className={styles.policyIcon} aria-hidden="true" />
              <span>{t("results:detail.decision_locked")}</span>
            </div>

            <button
              type="submit"
              disabled={
                submittingDecision || (decision === "approved" && !attestation)
              }
              className={styles.submitButton}
            >
              {submittingDecision ? (
                <>
                  <RefreshCw className={styles.spinner} aria-hidden="true" />
                  <span>{t("results:detail.transmitting")}</span>
                </>
              ) : (
                <>
                  <CheckCircle2
                    className={styles.buttonIcon}
                    aria-hidden="true"
                  />
                  <span>{t("results:detail.submit_decision")}</span>
                </>
              )}
            </button>
          </form>
        ) : (
          <p className={styles.mutedPanel}>
            {canApprove
              ? t("results:detail.already_decided")
              : t("results:detail.read_only")}
          </p>
        )}
      </section>

      {/* Blocking alert: this opened result is critical. */}
      {showCriticalAlert ? (
        <ResultsAlertModal
          variant="critical"
          eyebrow={t("results:notify.critical_eyebrow")}
          title={t("results:notify.critical_title")}
          value={detail.value}
          unit={detail.unit}
          flag={
            detail.is_critical
              ? t("results:detail.flag_critical")
              : detail.flag
                ? t(`common:status.flag.${detail.flag}`)
                : t("results:detail.no_flag")
          }
          lines={[
            <>
              {t("results:columns.patient")}{" "}
              <bdi dir="ltr">{detail.patient_name}</bdi> ·{" "}
              <bdi dir="ltr">{detail.patient_mrn}</bdi>
            </>,
            <>
              <bdi dir="ltr">{detail.test_name}</bdi> ·{" "}
              <bdi dir="ltr">{detail.accession_id}</bdi>
            </>,
          ]}
          protocol={
            <Trans
              i18nKey="results:approvals.critical_protocol"
              components={BDI}
            />
          }
          actionLabel={t("results:notify.review_result")}
          onAction={() => setShowCriticalAlert(false)}
          onDismiss={() => setShowCriticalAlert(false)}
        />
      ) : null}
    </div>
  );
}

export default ResultDetailScreen;
