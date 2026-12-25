import { useTranslation } from "react-i18next";
import styles from "../WorklistScreen.module.css";
import type { Stage } from "./worklistModel";

const TONE: Record<Stage, string | undefined> = {
  awaiting_receipt: styles.statusAwaitingReceipt,
  pending_entry: styles.statusPendingEntry,
  in_process: styles.statusInProcess,
  rejected: styles.statusRejected,
};

const LABEL: Record<Stage, string> = {
  awaiting_receipt: "results:worklist.badge_awaiting_receipt",
  pending_entry: "results:worklist.badge_pending_entry",
  in_process: "common:status.sample.in_process",
  rejected: "results:worklist.status_rejected",
};

export function StageBadge({ stage }: { stage: Stage }): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  return (
    <span className={[styles.statusBadge, TONE[stage]].join(" ")}>
      <span className={styles.statusDot} aria-hidden="true" />
      <span>{t(LABEL[stage])}</span>
    </span>
  );
}
