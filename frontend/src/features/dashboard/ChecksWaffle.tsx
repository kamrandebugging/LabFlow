import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { motionDurationMs, prefersReducedMotion } from "../../lib/motion";
import styles from "./ChecksWaffle.module.css";
import type { SampleDayBucket } from "./sampleDayBuckets";

export type WaffleDay = SampleDayBucket;

type Kind = "declined" | "review" | "passed" | "capacity";

const TARGET_ROWS = 12;
const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  timeZone: "UTC",
});

/** Tiles for one day, bottom to top. */
function tilesFor(day: WaffleDay, bucket: number, rows: number): Kind[] {
  const filled = Math.min(rows, Math.ceil(day.total / bucket));
  const declined = Math.min(filled, Math.ceil(day.declined / bucket));
  const review = Math.min(filled - declined, Math.ceil(day.review / bucket));
  const kind = (index: number): Kind => {
    if (index < declined) return "declined";
    if (index < declined + review) return "review";
    return index < filled ? "passed" : "capacity";
  };
  return Array.from({ length: rows }, (_, index) => kind(index));
}

/**
 * One column per day, oldest first, and one tile per check. On a busy lab one
 * tile stands for several checks, so a column never grows past TARGET_ROWS;
 * the legend always prints the size actually used.
 */
export function ChecksWaffle({
  days,
  activeDate,
  onActiveDateChange,
}: {
  days: WaffleDay[];
  activeDate: string | null;
  onActiveDateChange: (date: string | null) => void;
}): JSX.Element {
  const { t } = useTranslation("common");
  const [shown, setShown] = useState(days);
  const [phase, setPhase] = useState<"idle" | "out" | "in">("idle");
  const scrollerRef = useRef<HTMLDivElement>(null);
  const previous = useRef(days);

  // Old columns leave before the new range arrives.
  useEffect(() => {
    if (previous.current === days) return;
    const hadDays = previous.current.length > 0;
    previous.current = days;
    if (prefersReducedMotion() || !hadDays) {
      setShown(days);
      setPhase("idle");
      return;
    }
    setPhase("out");
    const swap = window.setTimeout(
      () => {
        setShown(days);
        setPhase("in");
      },
      motionDurationMs("--motion-fast", 150),
    );
    return () => window.clearTimeout(swap);
  }, [days]);

  // On a narrow screen the range scrolls; today is the day people look for.
  useEffect(() => {
    scrollerRef.current?.lastElementChild?.lastElementChild?.scrollIntoView?.({
      block: "nearest",
      inline: "end",
    });
  }, [shown]);

  const busiest = useMemo(
    () => Math.max(0, ...shown.map((day) => day.total)),
    [shown],
  );
  const bucket = Math.max(1, Math.ceil(busiest / TARGET_ROWS));
  const rows = Math.max(3, Math.ceil(busiest / bucket));
  const labelEvery = shown.length > 14 ? 2 : 1;

  return (
    <div className={styles.wrap}>
      <div
        ref={scrollerRef}
        className={styles.scroller}
        onMouseLeave={() => onActiveDateChange(null)}
      >
        <div
          className={`${styles.grid} ${phase === "out" ? styles.gridOut : ""}`}
        >
          {shown.map((day, index) => {
            const month = MONTH.format(new Date(`${day.date}T00:00:00Z`));
            const startsMonth = index === 0 || day.date.endsWith("-01");
            return (
              <button
                key={day.date}
                type="button"
                className={`${styles.col} ${phase === "in" ? styles.colIn : ""}`}
                style={
                  phase === "in"
                    ? { animationDelay: `${Math.min(index, 12) * 15}ms` }
                    : undefined
                }
                aria-pressed={activeDate === day.date}
                aria-label={`${day.label}: ${t("dashboard.waffle.checks", { count: day.total })}`}
                onClick={() => onActiveDateChange(day.date)}
                onMouseEnter={() => onActiveDateChange(day.date)}
                onFocus={() => onActiveDateChange(day.date)}
                onBlur={() => onActiveDateChange(null)}
              >
                <span className={styles.stack}>
                  {tilesFor(day, bucket, rows).map((kind, tile) => (
                    <span
                      key={tile}
                      className={`${styles.tile} ${styles[kind]}`}
                    />
                  ))}
                </span>
                <span className={styles.dayLabel} dir="ltr">
                  {index % labelEvery === 0 || startsMonth ? (
                    <span>{Number(day.date.slice(8))}</span>
                  ) : null}
                  {startsMonth ? (
                    <span className={styles.month}>{month}</span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className={styles.legend}>
        {(["passed", "review", "declined"] as const).map((kind) => (
          <span key={kind} className={styles.legendItem}>
            <i className={`${styles.swatch} ${styles[kind]}`} />
            {t(`dashboard.waffle.${kind}`)}
          </span>
        ))}
        <span className={styles.legendBucket}>
          {t("dashboard.waffle.tile", { count: bucket })}
        </span>
      </div>
    </div>
  );
}

export default ChecksWaffle;
