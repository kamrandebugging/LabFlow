import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import desk from "../../../features/results/ui/desk.module.css";
import control from "./control.module.css";
import { TriageTube } from "./TriageTube";
import styles from "./TriageStates.module.css";

/** Nothing open. Three empty tubes: a clear bench, not a broken page. */
export function TriageEmpty({
  title,
  body,
  action,
  testId,
}: {
  title: string;
  body: ReactNode;
  action?: ReactNode;
  testId?: string;
}): JSX.Element {
  return (
    <div className={styles.state} role="status" data-testid={testId}>
      <span className={styles.rack}>
        <TriageTube tone="done" size="lg" empty />
        <TriageTube tone="done" size="lg" empty />
        <TriageTube tone="done" size="lg" empty />
      </span>
      <p className={styles.title}>{title}</p>
      <p className={styles.body}>{body}</p>
      {action}
    </div>
  );
}

/** The list could not be read. Says so plainly and offers the way out. */
export function TriageError({
  message,
  onRetry,
  busy = false,
}: {
  message: string;
  onRetry: () => void;
  busy?: boolean;
}): JSX.Element {
  const { t } = useTranslation(["reports", "common"]);
  return (
    <div className={styles.state} role="alert">
      <TriageTube tone="failure" size="lg" />
      <p className={styles.title}>{t("reports:triage.error_title")}</p>
      <p className={styles.body}>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        disabled={busy}
        className={[desk.primary, control.control].join(" ")}
      >
        <RefreshCw className={desk.icon} aria-hidden="true" />
        {t("common:actions.retry")}
      </button>
    </div>
  );
}

/** Flat placeholders in the shape of the rows. No shimmer (DESIGN.md §7). */
export function TriageSkeleton({ rows = 4 }: { rows?: number }): JSX.Element {
  const { t } = useTranslation("reports");
  return (
    <div className={styles.skeleton} role="status">
      <span className={styles.srOnly}>{t("reports:triage.loading")}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={styles.ghost} aria-hidden="true">
          <span className={styles.ghostEdge} />
          <span className={styles.ghostText} />
          <span className={styles.ghostChip} />
        </div>
      ))}
    </div>
  );
}
