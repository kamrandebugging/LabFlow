import { Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatWait } from "../../../features/results/ui/wait";
import { waitBand } from "./triage";
import styles from "./WaitChip.module.css";

/**
 * How long something has waited. The chip gets heavier with age: plain, then
 * outlined at 2 hours, amber at 4, and solid ink after a day. It never turns
 * red, because red is kept for critical results.
 */
export function WaitChip({
  minutes,
}: {
  minutes: number | null;
}): JSX.Element | null {
  const { t } = useTranslation("reports");
  const band = waitBand(minutes);
  if (band === null) return null;
  return (
    <span className={styles.chip} data-band={band}>
      <Clock className={styles.icon} aria-hidden="true" />
      <span className={styles.srOnly}>{t("reports:triage.waiting")}</span>
      <bdi dir="ltr">{formatWait(minutes)}</bdi>
    </span>
  );
}
