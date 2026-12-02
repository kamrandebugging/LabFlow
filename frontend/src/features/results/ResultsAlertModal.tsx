/**
 * ResultsAlertModal — the one blocking pop-up for the results desk.
 *
 * Two variants share a single shell: a critical result that needs immediate
 * sign-off, and a turnaround-time breach count. Dismissal is limited to Escape,
 * the X button and the action button. The backdrop deliberately has no onClick:
 * a click-through must never hide a clinical alert the pathologist has not
 * acknowledged. No sound, and no extra fetch — it renders data the page already
 * loaded.
 */

import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ArrowRight, Clock, X } from "lucide-react";
import styles from "./ResultsNotifications.module.css";

export interface ResultsAlertModalProps {
  variant: "critical" | "tat";
  /** Small uppercase line above the title. */
  eyebrow: string;
  title: string;
  /** Critical variant: the value, its unit, and the flag label. */
  value?: string;
  unit?: string;
  flag?: string;
  /** Supporting lines (patient, accession, protocol note). Rendered by the
   * caller so each keeps its own <bdi dir="ltr"> wrappers. */
  lines?: ReactNode[];
  protocol?: ReactNode;
  /** TAT variant: how many specimens breached. */
  count?: number;
  actionLabel: string;
  onAction: () => void;
  onDismiss: () => void;
}

export function ResultsAlertModal({
  variant,
  eyebrow,
  title,
  value,
  unit,
  flag,
  lines,
  protocol,
  count,
  actionLabel,
  onAction,
  onDismiss,
}: ResultsAlertModalProps): JSX.Element {
  const { t } = useTranslation("results");
  const actionRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    actionRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onDismiss]);

  const isCritical = variant === "critical";

  return (
    /* No onClick here on purpose: see the file header. */
    <div className={styles.modalBackdrop} role="presentation">
      <div
        className={[
          styles.modalPanel,
          isCritical ? styles.modalPanelCritical : styles.modalPanelTat,
        ].join(" ")}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="results-alert-title"
      >
        <div className={styles.modalHead}>
          <div className={styles.modalTitleGroup}>
            <span
              className={[
                styles.modalGlyph,
                isCritical ? "" : styles.modalGlyphTat,
              ]
                .filter(Boolean)
                .join(" ")}
              aria-hidden="true"
            >
              {isCritical ? (
                <AlertTriangle className={styles.modalGlyphIcon} />
              ) : (
                <Clock className={styles.modalGlyphIcon} />
              )}
            </span>
            <div className={styles.modalTitleGroup}>
              <p
                className={[
                  styles.modalEyebrow,
                  isCritical ? "" : styles.modalEyebrowTat,
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {eyebrow}
              </p>
              <h2 id="results-alert-title" className={styles.modalTitle}>
                {title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t("results:notify.close_alert")}
            className={styles.modalClose}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {isCritical && value ? (
          <div className={styles.modalValueRow}>
            <span className={styles.modalValue}>
              <bdi dir="ltr">{value}</bdi>
            </span>
            {unit ? (
              <span className={styles.modalUnit}>
                <bdi dir="ltr">{unit}</bdi>
              </span>
            ) : null}
            {flag ? <span className={styles.modalFlag}>{flag}</span> : null}
          </div>
        ) : null}

        {!isCritical && typeof count === "number" ? (
          <div className={styles.modalValueRow}>
            <span className={styles.modalCount}>
              <bdi dir="ltr">{count}</bdi>
            </span>
            <span className={styles.modalUnit}>
              {t("results:notify.tat_count_unit")}
            </span>
          </div>
        ) : null}

        {lines && lines.length > 0 ? (
          <div className={styles.modalList}>
            {lines.map((line, index) => (
              <p key={index} className={styles.modalMeta}>
                {line}
              </p>
            ))}
          </div>
        ) : null}

        {protocol ? <p className={styles.modalProtocol}>{protocol}</p> : null}

        <div className={styles.modalActions}>
          <button
            type="button"
            onClick={onDismiss}
            className={styles.modalGhost}
          >
            {t("results:notify.dismiss")}
          </button>
          <button
            type="button"
            ref={actionRef}
            onClick={onAction}
            className={styles.modalPrimary}
          >
            <span>{actionLabel}</span>
            <ArrowRight
              className="w-3.5 h-3.5 rtl:rotate-180"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
    </div>
  );
}

export default ResultsAlertModal;
