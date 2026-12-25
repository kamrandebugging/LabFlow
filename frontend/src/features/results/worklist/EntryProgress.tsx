import { useTranslation } from "react-i18next";
import { CheckCircle2 } from "lucide-react";
import type { WorklistItem } from "../types";
import desk from "../ui/desk.module.css";
import styles from "../WorklistScreen.module.css";
import { isFullyEntered, stageOf } from "./worklistModel";

/** "9 of 10 entered", or that only sign-off is left. */
export function EntryProgress({
  item,
}: {
  item: WorklistItem;
}): JSX.Element | null {
  const { t } = useTranslation("results");
  if (stageOf(item) !== "in_process" || item.tests_entered == null) return null;
  return isFullyEntered(item) ? (
    <p className={styles.entryDone}>
      <CheckCircle2 className={desk.icon} aria-hidden="true" />
      {t("results:worklist.all_entered")}
    </p>
  ) : (
    <p className={styles.entryProgress}>
      {t("results:worklist.entered_count", {
        done: item.tests_entered,
        total: item.tests.length,
      })}
    </p>
  );
}
