/**
 * Screen 25: Amend Result (/results/:id/amend).
 * Roles: Technician, Pathologist, Owner.
 *
 * The old and new value sit side by side above the form, so the size of the
 * correction is seen while it is typed. The approved record stays read-only
 * beside it; the amendment is saved as a new record.
 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  FileQuestion,
  Lock,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { useAuthStore } from "../auth/authStore";
import { AuditChain } from "./amend/AuditChain";
import { ResultsToastHost } from "./ResultsToastHost";
import {
  pushErrorToast,
  pushSuccessToast,
  syncNotifications,
} from "./resultsNotifications";
import { resultsService } from "./resultsService";
import type { ResultDetailRecord } from "./types";
import { deskHome } from "./ui/deskHome";
import { DeskNotice } from "./ui/DeskNotice";
import desk from "./ui/desk.module.css";
import { FlagBadge } from "./ui/FlagBadge";
import { flagTone, type FlagTone } from "./ui/flags";
import {
  isWordedRange,
  parseCriticalLimits,
  parseNumber,
  parseRange,
} from "./ui/gauge";
import { PatientCard } from "./ui/PatientCard";
import { RangeGauge } from "./ui/RangeGauge";
import { formatStamp } from "./worklistFormat";
import styles from "./AmendResultScreen.module.css";

const REASON_LIMIT = 250;
/** The configured range is rendered in mono so digits never reflow. */
const RANGE_COMPONENTS = {
  bdi: <bdi dir="ltr" className={styles.rangeMono} />,
};

type InvalidField = "value" | "reason" | null;

export function AmendResultScreen(): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const role = useAuthStore((state) => state.user?.role);

  const [detail, setDetail] = useState<ResultDetailRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [invalid, setInvalid] = useState<InvalidField>(null);

  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [certified, setCertified] = useState(true);

  // A late redirect must never fire after the user has already left.
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    },
    [],
  );

  /** API errors map through the catalogue; anything else uses screen text. */
  const describeError = (err: unknown, fallbackKey: string): string =>
    err instanceof ApiError
      ? messageForError(err, (key) => t(key))
      : t(fallbackKey);

  useEffect(() => {
    if (!id) return;
    let active = true;
    void (async () => {
      setLoading(true);
      try {
        const data = await resultsService.getResultDetail(id);
        if (!active) return;
        if (data) {
          setDetail(data);
          setValue(data.value);
        } else {
          pushErrorToast(t("results:amend.not_found"));
        }
      } catch (err) {
        if (active) {
          pushErrorToast(describeError(err, "results:amend.load_error"));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const isDirty =
    !saved &&
    detail !== null &&
    (reason.trim() !== "" || value.trim() !== detail.value.trim());

  // The browser's own warning covers closing the tab or reloading.
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const refuse = (field: "value" | "reason"): void => {
    setInvalid(field);
    pushErrorToast(
      t(
        field === "value"
          ? "results:amend.correction_required"
          : "results:amend.reason_required",
      ),
    );
    document
      .getElementById(
        field === "value" ? "corrected-value-input" : "amendment-reason-input",
      )
      ?.focus();
  };

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!id || !detail) return;
    if (!value.trim()) return refuse("value");
    if (!reason.trim()) return refuse("reason");

    setSubmitting(true);
    setInvalid(null);
    try {
      await resultsService.amendResult(id, {
        value: value.trim(),
        unit: detail.unit,
        reason: reason.trim(),
      });
      setSaved(true);
      pushSuccessToast(t("results:amend.success"));
      syncNotifications([
        {
          id: `amendment:${detail.id}`,
          kind: "amendment",
          title: detail.test_name,
          detail: `${detail.patient_name} · ${detail.value} → ${value.trim()}`,
          href: `/results/${detail.id}`,
          at: Date.now(),
        },
      ]);
      leaveTimer.current = setTimeout(() => navigate(deskHome(role)), 1500);
    } catch (err) {
      pushErrorToast(describeError(err, "results:amend.submit_error"));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className={desk.page} role="status">
        <span className={desk.srOnly}>{t("results:amend.loading")}</span>
        <div className={desk.split} aria-hidden="true">
          <span className={[desk.skeleton, desk.skeletonPanel].join(" ")} />
          <span className={[desk.skeleton, desk.skeletonPanel].join(" ")} />
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className={desk.page}>
        <ResultsToastHost />
        <DeskNotice
          icon={<FileQuestion />}
          title={t("results:detail.not_found_title")}
          body={t("results:detail.not_found_help")}
          action={
            <Link to={deskHome(role)} className={desk.secondary}>
              {t("common:actions.back")}
            </Link>
          }
        />
      </div>
    );
  }

  const baselineTone = flagTone(detail.flag, detail.is_critical);
  const range = parseRange(detail.matched_range);
  const nextNumber = parseNumber(value);
  const { criticalLow, criticalHigh } = parseCriticalLimits(
    detail.critical_threshold,
  );
  const nextTone = ((): FlagTone | null => {
    if (nextNumber === null) return null;
    if (criticalLow !== null && nextNumber < criticalLow) return "critical";
    if (criticalHigh !== null && nextNumber > criticalHigh) return "critical";
    if (!range) return null;
    if (nextNumber > range.high) return "high";
    return nextNumber < range.low ? "low" : "normal";
  })();
  const change = describeChange(detail.value, value);

  const record = [
    {
      label: t("results:amend.signoff_authority"),
      value: detail.approved_by_name,
      missing: t("results:amend.not_approved"),
    },
    {
      label: t("results:amend.approved_at"),
      value: detail.approved_at ? formatStamp(detail.approved_at) : "",
    },
    {
      label: t("results:amend.specimen_matrix"),
      value: detail.specimen_type,
    },
    { label: t("results:test_code"), value: detail.test_code },
  ];

  return (
    <div className={desk.page}>
      <ResultsToastHost />

      <header className={desk.header}>
        <div>
          <Link to={`/results/${id}`} className={desk.backLink}>
            <ArrowLeft
              className={[desk.icon, "rtl:rotate-180"].join(" ")}
              aria-hidden="true"
            />
            <bdi dir="ltr">{detail.test_name}</bdi>
          </Link>
          <h1 className={desk.title}>{t("results:amend_result")}</h1>
        </div>
      </header>

      <div className={desk.split}>
        <div className={desk.column}>
          <section
            className={[desk.card, desk.panel, styles.correction].join(" ")}
            aria-label={t("results:amend.correction")}
            data-testid="correction-card"
          >
            <div className={styles.diff} data-testid="amend-diff">
              <div className={styles.diffCell}>
                <span className={styles.diffLabel}>
                  {t("results:amend.diff_baseline")}
                </span>
                <span className={styles.diffOld}>
                  <bdi dir="ltr">{detail.value || "—"}</bdi>
                </span>
              </div>
              <ArrowRight className={styles.diffArrow} aria-hidden="true" />
              <div className={styles.diffCell}>
                <span className={styles.diffLabel}>
                  {t("results:amend.diff_corrected")}
                </span>
                <span
                  className={[
                    styles.diffNew,
                    change === "none" ? "" : styles.diffChanged,
                  ].join(" ")}
                >
                  <bdi dir="ltr">{value.trim() || "—"}</bdi>
                </span>
              </div>
              <div className={[styles.diffCell, styles.diffDelta].join(" ")}>
                <span className={styles.diffLabel}>
                  {t("results:amend.diff_change")}
                </span>
                <span
                  className={[
                    styles.diffChange,
                    change === "none" || change === "text"
                      ? ""
                      : styles.diffNumber,
                  ].join(" ")}
                >
                  {change === "none" ? (
                    t("results:amend.diff_unchanged")
                  ) : change === "text" ? (
                    t("results:amend.diff_modified")
                  ) : (
                    <bdi dir="ltr">{change}</bdi>
                  )}
                </span>
              </div>
            </div>

            <form
              onSubmit={(event) => void handleSubmit(event)}
              className={styles.form}
            >
              <div>
                <label htmlFor="corrected-value-input" className={desk.label}>
                  {t("results:amend.corrected_value_field")}
                </label>
                <div className={styles.valueRow}>
                  <input
                    id="corrected-value-input"
                    type="text"
                    dir="ltr"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={t("results:amend.corrected_value_aria")}
                    aria-invalid={invalid === "value"}
                    aria-describedby="amend-range-note"
                    value={value}
                    onChange={(event) => {
                      setValue(event.target.value);
                      setInvalid(null);
                    }}
                    className={[desk.input, styles.valueInput].join(" ")}
                    required
                  />
                  {detail.unit ? (
                    <span className={styles.unit}>
                      <bdi dir="ltr">{detail.unit}</bdi>
                    </span>
                  ) : null}
                  {nextTone ? <FlagBadge tone={nextTone} /> : null}
                </div>

                <div id="amend-range-note" className={styles.rangeBlock}>
                  {range ? (
                    <RangeGauge
                      range={{ ...range, criticalLow, criticalHigh }}
                      value={nextNumber}
                      tone={nextTone}
                      label={t("results:detail.range_bar_aria", {
                        value: value.trim() || "—",
                        low: range.low,
                        high: range.high,
                      })}
                    />
                  ) : null}
                  {isWordedRange(detail.matched_range) ? (
                    <p className={styles.rangeNote}>
                      {t("results:worded_range")}
                    </p>
                  ) : detail.matched_range ? (
                    <p className={styles.rangeNote}>
                      <Trans
                        i18nKey="results:amend.range_label"
                        values={{ range: detail.matched_range }}
                        components={RANGE_COMPONENTS}
                      />
                    </p>
                  ) : (
                    <div className={styles.rangeMissing}>
                      <AlertCircle className={desk.icon} aria-hidden="true" />
                      <p>
                        <strong>{t("results:amend.range_missing")}</strong>
                        <span>{t("results:amend.range_missing_help")}</span>
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="amendment-reason-input" className={desk.label}>
                  {t("results:amend.reason")}
                </label>
                <textarea
                  id="amendment-reason-input"
                  aria-invalid={invalid === "reason"}
                  aria-describedby="amend-reason-help"
                  value={reason}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setInvalid(null);
                  }}
                  placeholder={t("results:amend.reason_placeholder")}
                  rows={3}
                  maxLength={REASON_LIMIT}
                  className={desk.input}
                  required
                />
                <p id="amend-reason-help" className={styles.reasonHelp}>
                  <span>{t("results:amend.reason_help")}</span>
                  <bdi dir="ltr" className={styles.charCount}>
                    {reason.length} / {REASON_LIMIT}
                  </bdi>
                </p>
              </div>

              <label className={styles.certify}>
                <input
                  type="checkbox"
                  checked={certified}
                  onChange={(event) => setCertified(event.target.checked)}
                  required
                />
                <span>{t("results:amend.certify")}</span>
              </label>

              <div className={styles.actions}>
                <Link to={`/results/${id}`} className={desk.secondary}>
                  {t("common:actions.cancel")}
                </Link>
                <button
                  type="submit"
                  disabled={submitting || saved}
                  className={desk.primary}
                >
                  {submitting ? (
                    <RefreshCw
                      className={[desk.icon, desk.spin].join(" ")}
                      aria-hidden="true"
                    />
                  ) : (
                    <ShieldCheck className={desk.icon} aria-hidden="true" />
                  )}
                  <span>
                    {submitting
                      ? t("results:amend.submitting")
                      : t("results:amend.submit")}
                  </span>
                </button>
              </div>
            </form>
          </section>

          <AuditChain entries={detail.audit_history ?? []} />
        </div>

        <div className={[desk.column, desk.sideColumn].join(" ")}>
          <PatientCard
            className={desk.patientFirst}
            name={detail.patient_name}
            sex={detail.patient_sex}
            age={detail.patient_age_years}
            facts={[
              {
                label: t("results:columns.accession"),
                value: detail.accession_id,
              },
              {
                label: t("results:entry.mrn_label"),
                value: detail.patient_mrn,
              },
            ]}
          />

          {/* Read-only by construction: this card holds no form control. */}
          <section
            className={[desk.card, desk.panel, styles.baseline].join(" ")}
            aria-labelledby="baseline-title"
            data-testid="baseline-card"
          >
            <h2 id="baseline-title" className={desk.panelTitle}>
              <Lock className={desk.icon} aria-hidden="true" />
              {t("results:amend.baseline_title")}
            </h2>
            <div className={styles.baselineRow}>
              <span className={styles.baselineValue}>
                <bdi dir="ltr">{detail.value || "—"}</bdi>
              </span>
              {detail.unit ? (
                <span className={styles.unit}>
                  <bdi dir="ltr">{detail.unit}</bdi>
                </span>
              ) : null}
              {baselineTone ? <FlagBadge tone={baselineTone} /> : null}
            </div>
            <dl className={styles.record}>
              {record.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd className={row.value ? undefined : styles.missing}>
                    {row.value ? (
                      <bdi dir="ltr">{row.value}</bdi>
                    ) : (
                      (row.missing ?? t("common:labels.not_recorded"))
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            <p className={desk.hint}>
              <strong>{t("results:amend.original_never_edited")}</strong>{" "}
              {t("results:amend.baseline_sealed")}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

/** "none", "text" for a change that is not numeric, or a signed difference. */
function describeChange(before: string, after: string): string {
  if (before.trim() === after.trim()) return "none";
  const from = parseNumber(before);
  const to = parseNumber(after);
  if (from === null || to === null) return "text";
  const delta = Number((to - from).toFixed(6));
  return `${delta > 0 ? "+" : ""}${delta}`;
}

export default AmendResultScreen;
