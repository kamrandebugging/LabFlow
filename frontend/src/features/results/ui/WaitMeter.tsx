import { Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LONG_WAIT_MINUTES, formatWait } from "./wait";
import styles from "./WaitMeter.module.css";

/**
 * How long a specimen has waited, as text plus a bar that is full at 2 hours.
 * A long wait also changes its icon tone and is announced in words, so colour
 * is never the only signal.
 */
export function WaitMeter({
  minutes,
}: {
  minutes: number | null;
}): JSX.Element {
  const { t } = useTranslation("results");
  const isLong = minutes !== null && minutes >= LONG_WAIT_MINUTES;
  const share = Math.min(1, (minutes ?? 0) / LONG_WAIT_MINUTES);

  return (
    <span className={[styles.meter, isLong ? styles.long : ""].join(" ")}>
      <span className={styles.text}>
        <Clock className={styles.icon} aria-hidden="true" />
        <bdi dir="ltr">{formatWait(minutes)}</bdi>
        {isLong ? (
          <span className={styles.srOnly}>
            {t("results:worklist.long_wait")}
          </span>
        ) : null}
      </span>
      <span className={styles.track} aria-hidden="true">
        <span
          className={styles.fill}
          style={{ transform: `scaleX(${share})` }}
        />
      </span>
    </span>
  );
}
