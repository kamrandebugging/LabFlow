/**
 * Screen 25: Amend Result (/results/:id/amend).
 * Spec: Doc 03 §5.5 RS-9, §6.6, §5.6 RP-4, 25-amend-result.html.
 * Roles: Technician, Pathologist.
 * Icons: lucide-react exclusively.
 *
 * Amendment is a supersede, never an edit. The left card is the sealed baseline
 * and carries no editable control; the right card writes a new version; the
 * chain below is the chronological audit log. Presentation follows the same
 * Veyla token system as Worklist and Approvals.
 */

import { useEffect, useId, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { statusLabel } from "../../lib/format";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Info,
  Lock,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { resultsService } from "./resultsService";
import type { ResultDetailRecord } from "./types";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import styles from "./AmendResultScreen.module.css";

const BDI = { bdi: <bdi dir="ltr" /> };

/** The configured range is rendered in mono so digits never reflow. */
const RANGE_COMPONENTS = {
  bdi: <bdi dir="ltr" className={styles.rangeMono} />,
};

/** Baseline timestamps: 20 Oct 2026, 10:12 — never a locale-dependent guess. */
function formatStamp(iso: string): string {
  return new Date(iso).toLocaleString([], {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function AmendResultScreen(): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const errorId = useId();
  const rangeId = useId();

  const [detail, setDetail] = useState<ResultDetailRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Form inputs
  const [correctedValue, setCorrectedValue] = useState("");
  const [amendmentReason, setAmendmentReason] = useState("");
  const [confirmedProtocol, setConfirmedProtocol] = useState(true);

  /** API errors map through the catalogue; anything else uses screen text. */
  const describeError = (err: unknown, fallbackKey: string): string =>
    err instanceof ApiError
      ? messageForError(err, (key) => t(key))
      : t(fallbackKey);

  useEffect(() => {
    if (!id) return;
    async function loadData() {
      try {
        setLoading(true);
        setErrorMessage(null);
        const data = await resultsService.getResultDetail(id!);
        if (data) {
          setDetail(data);
          setCorrectedValue(data.value);
        } else {
          setErrorMessage(t("results:amend.not_found"));
        }
      } catch (err) {
        setErrorMessage(describeError(err, "results:amend.load_error"));
      } finally {
        setLoading(false);
      }
    }
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;

    if (!correctedValue.trim()) {
      setErrorMessage(t("results:amend.correction_required"));
      return;
    }
    if (!amendmentReason.trim()) {
      setErrorMessage(t("results:amend.reason_required"));
      return;
    }

    try {
      setSubmitting(true);
      setErrorMessage(null);
      await resultsService.amendResult(id, {
        value: correctedValue.trim(),
        unit: detail?.unit,
        reason: amendmentReason.trim(),
      });

      setSuccessMessage(t("results:amend.success"));
      setTimeout(() => {
        navigate("/results/approvals");
      }, 1500);
    } catch (err) {
      setErrorMessage(describeError(err, "results:amend.submit_error"));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.pageContainer}>
        <div className={styles.loadingPanel}>
          <RefreshCw className={styles.loadingSpinner} aria-hidden="true" />
          <span className={styles.loadingText}>
            {t("results:amend.loading")}
          </span>
        </div>
      </div>
    );
  }

  /** Which rule fired decides which field carries the invalid state. */
  const valueInvalid = errorMessage === t("results:amend.correction_required");
  const reasonInvalid = errorMessage === t("results:amend.reason_required");
  const hasRange = Boolean(detail?.matched_range);

  return (
    <div className={styles.pageContainer}>
      {/* Header: breadcrumb, identity chip, title, ISO + session state */}
      <header className={styles.headerArea}>
        <div className={styles.breadcrumbRow}>
          <nav
            aria-label={t("results:breadcrumb_aria")}
            className={styles.breadcrumbNav}
          >
            <Link to="/results/approvals" className={styles.breadcrumbLink}>
              {t("common:nav.approvals")}
            </Link>
            <span className={styles.breadcrumbSeparator} aria-hidden="true">
              /
            </span>
            <span>
              {detail?.test_name ? (
                <bdi dir="ltr">{detail.test_name}</bdi>
              ) : (
                t("results:amend.test_fallback")
              )}
            </span>
            <span className={styles.breadcrumbSeparator} aria-hidden="true">
              /
            </span>
            <span className={styles.breadcrumbCurrent}>
              {t("results:amend.crumb")}
            </span>
          </nav>
          <div className={styles.accessionChip}>
            <span>
              <bdi dir="ltr">{detail?.accession_id}</bdi>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {t("results:columns.patient")}{" "}
              <bdi dir="ltr">{detail?.patient_name}</bdi>
            </span>
          </div>
        </div>

        <div className={styles.titleRow}>
          <div className={styles.titleGroup}>
            <h1 className={styles.pageTitle}>{t("results:amend_result")}</h1>
            <span className={styles.isoBadge}>
              {t("results:amend.iso_badge")}
            </span>
          </div>
          <div className={styles.sessionActive}>
            <Clock className={styles.sessionIcon} aria-hidden="true" />
            <span>{t("results:amend.session_active")}</span>
          </div>
        </div>
      </header>

      {/* Success / error banners — the shared token banners */}
      {successMessage && (
        <div
          role="status"
          className={[styles.banner, styles.successBanner].join(" ")}
        >
          <CheckCircle2 className={styles.bannerIcon} aria-hidden="true" />
          <span className={styles.bannerText}>{successMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          id={errorId}
          role="alert"
          className={[styles.banner, styles.errorBanner].join(" ")}
        >
          <AlertCircle className={styles.bannerIcon} aria-hidden="true" />
          <span className={styles.bannerText}>{errorMessage}</span>
        </div>
      )}

      <div className={styles.workstationGrid}>
        {/* Immutable baseline — read-only by construction */}
        <section
          className={styles.panelCard}
          aria-label={t("results:amend.baseline_title")}
          data-testid="baseline-card"
        >
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <Lock className={styles.cardIcon} aria-hidden="true" />
              <h2 className={styles.cardTitle}>
                {t("results:amend.baseline_title")}
              </h2>
            </div>
            <span className={styles.immutableBadge}>
              {t("results:amend.immutable_badge")}
            </span>
          </div>

          <div className={styles.analyteBlock}>
            <span className={styles.analyteLabel}>
              <Trans
                i18nKey="results:amend.assayed_analyte"
                values={{
                  test: detail?.test_name || t("results:amend.test_fallback"),
                }}
                components={BDI}
              />
            </span>
            <div className={styles.valueRow}>
              <span className={styles.baselineValue}>
                <bdi dir="ltr">{detail?.value || "—"}</bdi>
              </span>
              <span className={styles.baselineUnit}>
                <bdi dir="ltr">{detail?.unit}</bdi>
              </span>
              <span
                className={[
                  styles.baselineFlag,
                  detail?.is_critical ? styles.baselineFlagCritical : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {detail?.is_critical
                  ? t("results:critical_badge")
                  : (detail?.flag || t("results:amend.no_flag")).toUpperCase()}
              </span>
            </div>
          </div>

          <div className={styles.metaCard}>
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>
                {t("results:amend.signoff_authority")}
              </span>
              <span
                className={
                  detail?.approved_by_name
                    ? styles.metaValue
                    : styles.metaMissing
                }
              >
                {detail?.approved_by_name ? (
                  <bdi dir="ltr">{detail.approved_by_name}</bdi>
                ) : (
                  t("results:amend.not_approved")
                )}
              </span>
            </div>
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>
                {t("results:amend.approved_at")}
              </span>
              <span
                className={
                  detail?.approved_at
                    ? styles.metaValueMono
                    : styles.metaMissing
                }
              >
                {detail?.approved_at ? (
                  <bdi dir="ltr">{formatStamp(detail.approved_at)}</bdi>
                ) : (
                  t("common:labels.not_recorded")
                )}
              </span>
            </div>
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>
                {t("results:amend.specimen_matrix")}
              </span>
              <span
                className={
                  detail?.specimen_type ? styles.metaValue : styles.metaMissing
                }
              >
                {detail?.specimen_type ? (
                  <bdi dir="ltr">{detail.specimen_type}</bdi>
                ) : (
                  t("common:labels.not_recorded")
                )}
              </span>
            </div>
            <div className={styles.metaRow}>
              <span className={styles.metaLabel}>{t("results:test_code")}</span>
              <span
                className={
                  detail?.test_code ? styles.metaValueMono : styles.metaMissing
                }
              >
                {detail?.test_code ? (
                  <bdi dir="ltr">{detail.test_code}</bdi>
                ) : (
                  t("common:labels.not_recorded")
                )}
              </span>
            </div>
          </div>

          <div className={styles.sealedNote}>
            <ShieldCheck className={styles.sealedNoteIcon} aria-hidden="true" />
            <p className={styles.sealedNoteText}>
              <strong className={styles.sealedNoteStrong}>
                {t("results:amend.original_never_edited")}
              </strong>{" "}
              <Trans i18nKey="results:amend.baseline_sealed" components={BDI} />
            </p>
          </div>
        </section>

        {/* Correction form */}
        <section
          className={styles.panelCard}
          aria-label={t("results:amend.correction")}
          data-testid="correction-card"
        >
          <form onSubmit={handleSubmit} className={styles.form}>
            <div className={styles.cardHeaderStack}>
              <h2 className={styles.cardTitle}>
                {t("results:amend.correction")}
              </h2>
              <p className={styles.cardHelp}>
                {t("results:amend.correction_help")}
              </p>
            </div>

            <div className={styles.field}>
              <label
                htmlFor="corrected-value-input"
                className={styles.fieldLabel}
              >
                <span>
                  {t("results:amend.corrected_value")}{" "}
                  <span className={styles.requiredMark} aria-hidden="true">
                    *
                  </span>
                </span>
                <span className={styles.fieldHint}>
                  {t("common:labels.required")}
                </span>
              </label>
              <div className={styles.inputWrap}>
                <input
                  id="corrected-value-input"
                  type="text"
                  aria-label={t("results:amend.corrected_value_aria")}
                  aria-invalid={valueInvalid}
                  aria-describedby={errorMessage ? errorId : undefined}
                  value={correctedValue}
                  onChange={(e) => setCorrectedValue(e.target.value)}
                  placeholder={t("results:amend.corrected_placeholder")}
                  className={styles.valueInput}
                  required
                />
                <span className={styles.unitSuffix}>
                  <bdi dir="ltr">{detail?.unit || "mmol/L"}</bdi>
                </span>
              </div>

              {hasRange ? (
                <p id={rangeId} className={styles.rangeNote}>
                  <Info className={styles.rangeIcon} aria-hidden="true" />
                  <Trans
                    i18nKey="results:amend.range_label"
                    values={{ range: detail?.matched_range }}
                    components={RANGE_COMPONENTS}
                  />
                </p>
              ) : (
                <div id={rangeId} className={styles.rangeMissing}>
                  <AlertCircle
                    className={styles.rangeIcon}
                    aria-hidden="true"
                  />
                  <div className={styles.rangeMissingBody}>
                    <p className={styles.rangeMissingTitle}>
                      {t("results:amend.range_missing")}
                    </p>
                    <p className={styles.rangeMissingHelp}>
                      {t("results:amend.range_missing_help")}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className={styles.field}>
              <div className={styles.fieldLabel}>
                <label htmlFor="amendment-reason-input">
                  {t("results:amend.reason")}{" "}
                  <span className={styles.requiredMark} aria-hidden="true">
                    *
                  </span>
                </label>
                <span className={styles.charCount}>
                  <bdi dir="ltr">{amendmentReason.length}</bdi>
                  {" / "}
                  <bdi dir="ltr">250</bdi>
                </span>
              </div>
              <textarea
                id="amendment-reason-input"
                aria-label={t("results:amend.reason_aria")}
                aria-invalid={reasonInvalid}
                aria-describedby={errorMessage ? errorId : undefined}
                value={amendmentReason}
                onChange={(e) => setAmendmentReason(e.target.value)}
                placeholder={t("results:amend.reason_placeholder")}
                rows={3}
                maxLength={250}
                className={styles.reasonInput}
                required
              />
              <span className={styles.fieldHelp}>
                {t("results:amend.reason_help")}
              </span>
            </div>

            <div className={styles.certifyBox}>
              <input
                id="certify-checkbox"
                type="checkbox"
                checked={confirmedProtocol}
                onChange={(e) => setConfirmedProtocol(e.target.checked)}
                className={styles.certifyInput}
                required
              />
              <label htmlFor="certify-checkbox" className={styles.certifyLabel}>
                {t("results:amend.certify")}
              </label>
            </div>

            <div className={styles.formActions}>
              <button
                type="button"
                onClick={() => navigate("/results/approvals")}
                className={styles.outlineButton}
              >
                {t("common:actions.cancel")}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={styles.primaryButton}
              >
                {submitting ? (
                  <>
                    <RefreshCw
                      className={styles.buttonSpinner}
                      aria-hidden="true"
                    />
                    <span>{t("results:amend.submitting")}</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck
                      className={styles.buttonIcon}
                      aria-hidden="true"
                    />
                    <span>{t("results:amend.submit")}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Amendment chain — chronological audit log */}
      <section
        className={styles.panelCard}
        aria-label={t("results:amend.chain_title")}
      >
        <div className={styles.chainHeader}>
          <div className={styles.cardHeaderStack}>
            <h2 className={styles.cardTitle}>
              {t("results:amend.chain_title")}
            </h2>
            <p className={styles.cardHelp}>{t("results:amend.chain_help")}</p>
          </div>
          <span className={styles.chainTime}>
            <bdi dir="ltr">{detail?.accession_id || "—"}</bdi>
          </span>
        </div>

        {detail?.audit_history && detail.audit_history.length > 0 ? (
          <ol className={styles.chainList}>
            {detail.audit_history.map((entry) => (
              <li
                className={styles.chainItem}
                key={`${entry.version}-${entry.timestamp}`}
              >
                <div className={styles.chainMarker} aria-hidden="true">
                  <span className={styles.chainDot}>
                    <Check className={styles.chainDotIcon} />
                  </span>
                </div>
                <div className={styles.chainEntry}>
                  <div className={styles.chainEntryTop}>
                    <div className={styles.chainEntryMeta}>
                      <span className={styles.chainVersion}>
                        <bdi dir="ltr">{entry.version}</bdi>
                      </span>
                      <span
                        className={styles.chainDotSeparator}
                        aria-hidden="true"
                      >
                        ·
                      </span>
                      <span className={styles.chainValue}>
                        <bdi dir="ltr">
                          {entry.value || "—"} {entry.unit || ""}
                        </bdi>
                      </span>
                      <span className={styles.chainStatus}>
                        {statusLabel("result", entry.status.toLowerCase(), t)}
                      </span>
                    </div>
                    <span className={styles.chainTime}>
                      <bdi dir="ltr">{formatStamp(entry.timestamp)}</bdi>
                    </span>
                  </div>
                  <p className={styles.chainActor}>
                    {entry.actor_name ? (
                      <bdi dir="ltr">{entry.actor_name}</bdi>
                    ) : (
                      t("results:amend.unknown_actor")
                    )}
                    {entry.note ? (
                      <>
                        {" · "}
                        <bdi dir="ltr">{entry.note}</bdi>
                      </>
                    ) : (
                      ""
                    )}
                    {entry.reason ? (
                      <>
                        {" · "}
                        <bdi dir="ltr">{entry.reason}</bdi>
                      </>
                    ) : (
                      ""
                    )}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.chainEmpty}>{t("results:amend.empty")}</p>
        )}
      </section>
    </div>
  );
}

export default AmendResultScreen;
