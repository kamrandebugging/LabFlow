import type { FlagTone } from "./flags";
import { gaugeGeometry, type GaugeRange } from "./gauge";
import styles from "./RangeGauge.module.css";

export interface RangeGaugeProps {
  range: GaugeRange;
  value: number | null;
  tone: FlagTone | null;
  label: string;
  testId?: string;
}

/**
 * Where a value sits against its reference interval. The band is the normal
 * interval, hatched ends are the critical zones. Numbers rise left to right
 * in both languages, as they do on the analyser printout.
 */
export function RangeGauge({
  range,
  value,
  tone,
  label,
  testId,
}: RangeGaugeProps): JSX.Element | null {
  const geometry = gaugeGeometry(range, value);
  if (!geometry) return null;
  const { bandStart, bandEnd, criticalLow, criticalHigh, marker } = geometry;

  return (
    <div
      dir="ltr"
      role="img"
      aria-label={label}
      data-testid={testId}
      className={styles.gauge}
    >
      <span className={styles.track}>
        {criticalLow !== null ? (
          <span
            className={styles.criticalZone}
            style={{ insetInlineStart: 0, width: `${criticalLow}%` }}
          />
        ) : null}
        {criticalHigh !== null ? (
          <span
            className={styles.criticalZone}
            style={{ insetInlineEnd: 0, width: `${100 - criticalHigh}%` }}
          />
        ) : null}
        <span
          className={styles.rangeBand}
          style={{
            insetInlineStart: `${bandStart}%`,
            insetInlineEnd: `${100 - bandEnd}%`,
          }}
        />
      </span>
      {marker !== null ? (
        <span
          className={[styles.rangeMarker, tone ? styles[tone] : ""].join(" ")}
          style={{ insetInlineStart: `${marker}%` }}
        />
      ) : null}
    </div>
  );
}
