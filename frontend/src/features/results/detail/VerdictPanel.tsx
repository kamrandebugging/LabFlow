import { Trans, useTranslation } from "react-i18next";
import { AlertTriangle, Info } from "lucide-react";
import type { ResultDetailRecord } from "../types";
import desk from "../ui/desk.module.css";
import { FlagBadge } from "../ui/FlagBadge";
import { directionTone, flagTone, type FlagTone } from "../ui/flags";
import {
  isWordedRange,
  parseCriticalLimits,
  parseNumber,
  parseRange,
} from "../ui/gauge";
import { RangeGauge } from "../ui/RangeGauge";
import styles from "../ResultDetailScreen.module.css";

const BDI = { bdi: <bdi dir="ltr" /> };

const VALUE_CLASS: Record<FlagTone, string | undefined> = {
  critical: styles.heroValueCritical,
  high: styles.heroValueHigh,
  low: styles.heroValueLow,
  normal: styles.heroValueNormal,
  abnormal: styles.heroValueAbnormal,
};

/** The number, its flag and where it sits, read before anything else. */
export function VerdictPanel({
  detail,
}: {
  detail: ResultDetailRecord;
}): JSX.Element {
  const { t } = useTranslation("results");
  const tone = flagTone(detail.flag, detail.is_critical);
  const direction = tone === "critical" ? directionTone(detail.flag) : null;
  const value = parseNumber(detail.value);
  const range = parseRange(detail.matched_range);

  const verdict =
    value === null || !range
      ? null
      : value > range.high
        ? "results:detail.verdict_above"
        : value < range.low
          ? "results:detail.verdict_below"
          : "results:detail.verdict_within";

  return (
    <section
      className={[desk.card, desk.panel, styles.verdict].join(" ")}
      aria-labelledby="verdict-title"
    >
      <h2 id="verdict-title" className={desk.panelTitle}>
        {t("results:detail.hero_eyebrow")}
      </h2>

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
        <span className={styles.flags}>
          {tone ? (
            <FlagBadge tone={tone} />
          ) : (
            <span className={desk.chip}>{t("results:detail.no_flag")}</span>
          )}
          {direction ? <FlagBadge tone={direction} /> : null}
        </span>
      </div>
      {verdict ? <p className={styles.verdictLine}>{t(verdict)}</p> : null}

      {range && value !== null ? (
        <div className={styles.gauge}>
          <RangeGauge
            range={{
              ...range,
              ...parseCriticalLimits(detail.critical_threshold),
            }}
            value={value}
            tone={tone}
            testId="range-bar"
            label={t("results:detail.range_bar_aria", {
              value: detail.value,
              low: range.low,
              high: range.high,
            })}
          />
        </div>
      ) : null}

      {isWordedRange(detail.matched_range) ? (
        <p className={styles.refRow}>{t("results:worded_range")}</p>
      ) : detail.matched_range ? (
        <p className={styles.refRow}>
          <span>{t("results:columns.reference")}</span>
          <span className={styles.refValue}>
            <bdi dir="ltr">{detail.matched_range}</bdi>
          </span>
        </p>
      ) : (
        <div className={styles.refMissing} data-testid="range-missing">
          <Info className={desk.icon} aria-hidden="true" />
          <p>
            <strong>{t("results:detail.range_missing")}</strong>
            <span>{t("results:detail.range_missing_help")}</span>
          </p>
        </div>
      )}

      {isWordedRange(
        detail.matched_range,
      ) ? null : detail.critical_threshold ? (
        <p className={styles.refRow}>
          <Trans
            i18nKey="results:detail.panic_threshold"
            values={{ range: detail.critical_threshold }}
            components={BDI}
          />
        </p>
      ) : (
        <div className={styles.refMissing}>
          <AlertTriangle className={desk.icon} aria-hidden="true" />
          <p>
            <strong>{t("results:detail.panic_missing")}</strong>
            <span>{t("results:detail.panic_missing_help")}</span>
          </p>
        </div>
      )}
    </section>
  );
}
