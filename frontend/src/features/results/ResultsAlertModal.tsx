/**
 * ResultsAlertModal — the one blocking pop-up for the results desk.
 *
 * Two variants: a critical result that needs immediate sign-off, and a count
 * of results past the turnaround limit. It closes with Escape, the X or a
 * button, never with a click beside it: a stray click must not hide a clinical
 * alert nobody has acknowledged. No sound and no extra fetch; it shows data
 * the page has already loaded.
 */

import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight } from "lucide-react";
import { TriageTube } from "../../components/ui/triage";
import styles from "./ResultsAlertModal.module.css";
import desk from "./ui/desk.module.css";
import { DeskDialog } from "./ui/DeskDialog";

export interface ResultsAlertModalProps {
  variant: "critical" | "tat";
  title: string;
  /** Critical variant: the value, its unit, and the flag label. */
  value?: string;
  unit?: string;
  flag?: string;
  /** Supporting lines (patient, accession). Rendered by the caller so each
   * keeps its own <bdi dir="ltr"> wrappers. */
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
  title,
  value,
  unit,
  flag,
  lines = [],
  protocol,
  count,
  actionLabel,
  onAction,
  onDismiss,
}: ResultsAlertModalProps): JSX.Element {
  const { t } = useTranslation("results");
  const actionRef = useRef<HTMLButtonElement>(null);
  const isCritical = variant === "critical";

  // Runs after the dialog's own focus handling, so Enter reviews the result.
  useEffect(() => actionRef.current?.focus(), []);

  return (
    <DeskDialog
      role="alertdialog"
      title={title}
      icon={<TriageTube tone={isCritical ? "critical" : "delay"} />}
      closeLabel={t("results:notify.close_alert")}
      onClose={onDismiss}
      actions={
        <>
          <button type="button" onClick={onDismiss} className={desk.secondary}>
            {t("results:notify.dismiss")}
          </button>
          <button
            type="button"
            ref={actionRef}
            onClick={onAction}
            className={desk.primary}
          >
            <span>{actionLabel}</span>
            <ArrowRight
              className={[desk.icon, "rtl:rotate-180"].join(" ")}
              aria-hidden="true"
            />
          </button>
        </>
      }
    >
      <p className={styles.figure} data-variant={variant}>
        <bdi dir="ltr" className={styles.value}>
          {isCritical ? value : count}
        </bdi>
        <span className={styles.unit}>
          {isCritical ? (
            <bdi dir="ltr">{unit}</bdi>
          ) : (
            t("results:notify.tat_count_unit")
          )}
        </span>
        {isCritical && flag ? (
          <span className={styles.flag}>{flag}</span>
        ) : null}
      </p>
      {lines.map((line, index) => (
        <p key={index} className={styles.line}>
          {line}
        </p>
      ))}
      {protocol ? <p className={styles.protocol}>{protocol}</p> : null}
    </DeskDialog>
  );
}

export default ResultsAlertModal;
