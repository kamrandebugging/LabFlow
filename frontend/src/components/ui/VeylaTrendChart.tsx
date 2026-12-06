import type { ReactElement } from "react";
import { humanizeDuration } from "../../lib/format";
import styles from "./VeylaTrendChart.module.css";

export interface TrendPoint {
  label: string;
  value: number | null;
}

export type TrendUnit = "count" | "percent" | "duration";

interface VeylaTrendChartProps {
  series: TrendPoint[];
  previousSeries?: TrendPoint[];
  compare?: boolean;
  /** @deprecated use `unit`; kept for callers not yet migrated. */
  unitSuffix?: string;
  /** Axis/value formatting mode (G-05): counts are integers, durations are humanised. */
  unit?: TrendUnit;
  /** Legend label for the dashed previous-period line (G-04). */
  previousLabel?: string;
  ariaLabel: string;
}

function formatValue(val: number, unit: TrendUnit, unitSuffix: string): string {
  if (unit === "duration") return humanizeDuration(val);
  if (unit === "percent") return `${Math.round(val * 10) / 10}%`;
  if (Number.isInteger(val)) return `${val}${unitSuffix}`;
  return `${Math.round(val * 10) / 10}${unitSuffix}`;
}

export function VeylaTrendChart({
  series,
  previousSeries = [],
  compare = true,
  unitSuffix = "",
  unit = "count",
  previousLabel,
  ariaLabel,
}: VeylaTrendChartProps): ReactElement {
  const width = 640;
  const height = 210;
  const padStart = 56;
  const padEnd = 16;
  const padTop = 14;
  const padBottom = 28;
  const plotW = width - padStart - padEnd;
  const plotH = height - padTop - padBottom;

  const numeric = (v: number | null): v is number =>
    v !== null && Number.isFinite(v);

  const allVals = [
    ...series.map((p) => p.value),
    ...(compare ? previousSeries.map((p) => p.value) : []),
  ].filter(numeric);

  const rawMax = allVals.length > 0 ? Math.max(...allVals) : 0;

  // Integer axes for counts; sensible percent steps; durations keep real
  // scale but every label is humanised (G-05).
  let maxVal: number;
  if (unit === "count") {
    maxVal = Math.max(1, Math.ceil(rawMax));
  } else if (unit === "percent") {
    maxVal = Math.min(100, Math.max(10, Math.ceil(rawMax / 25) * 25));
  } else {
    maxVal = rawMax > 0 ? rawMax : 60;
  }
  const minVal = 0;

  const toX = (idx: number, count: number): number => {
    if (count <= 1) return padStart + plotW / 2;
    return padStart + (idx / (count - 1)) * plotW;
  };

  const toY = (val: number): number => {
    const ratio = (val - minVal) / (maxVal - minVal || 1);
    return padTop + plotH - ratio * plotH;
  };

  // Null values BREAK the line instead of being faked as 0 (G-04): a day
  // with no data has no point; a real 0 keeps its point.
  const buildPaths = (pts: TrendPoint[]): string => {
    let d = "";
    let open = false;
    pts.forEach((pt, idx) => {
      if (!numeric(pt.value)) {
        open = false;
        return;
      }
      const x = toX(idx, pts.length);
      const y = toY(pt.value);
      d += open
        ? ` L ${x.toFixed(1)} ${y.toFixed(1)}`
        : `${d ? " " : ""}M ${x.toFixed(1)} ${y.toFixed(1)}`;
      open = true;
    });
    return d;
  };

  const buildArea = (pts: TrendPoint[]): string => {
    let d = "";
    let firstX: number | null = null;
    let lastX: number | null = null;
    const baseY = padTop + plotH;
    for (let idx = 0; idx < pts.length; idx++) {
      const pt = pts[idx]!;
      if (!numeric(pt.value)) {
        if (firstX !== null && lastX !== null) {
          d += ` L ${lastX.toFixed(1)} ${baseY.toFixed(1)} L ${firstX.toFixed(1)} ${baseY.toFixed(1)} Z`;
        }
        firstX = null;
        lastX = null;
        continue;
      }
      const x = toX(idx, pts.length);
      const y = toY(pt.value);
      if (firstX === null) {
        d += `M ${x.toFixed(1)} ${y.toFixed(1)}`;
        firstX = x;
      } else {
        d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
      }
      lastX = x;
    }
    if (firstX !== null && lastX !== null) {
      d += ` L ${lastX.toFixed(1)} ${baseY.toFixed(1)} L ${firstX.toFixed(1)} ${baseY.toFixed(1)} Z`;
    }
    return d;
  };

  // Tick values: 0, middle, max — integers for counts (never 1.5), a real
  // midpoint for percent, human-readable for durations (G-05).
  const midTick =
    unit === "count"
      ? Math.round(maxVal / 2)
      : unit === "percent"
        ? maxVal / 2
        : maxVal / 2;
  const tickValues =
    unit === "count" && maxVal <= 2 ? [0, maxVal] : [0, midTick, maxVal];

  const xTickIndices =
    series.length <= 4
      ? series.map((_, i) => i)
      : [0, Math.floor((series.length - 1) / 2), series.length - 1];

  const curPath = buildPaths(series);
  const curArea = buildArea(series);
  const hasPrevNumeric =
    compare && previousSeries.some((p) => numeric(p.value));
  const prevPath = hasPrevNumeric ? buildPaths(previousSeries) : "";
  const showPrevLegend = compare && previousSeries.length > 0 && previousLabel;

  return (
    <div className={styles.wrap}>
      {showPrevLegend ? (
        <div className={styles.legend} data-testid="trend-legend">
          <span className={styles.legendPrev}>
            <svg viewBox="0 0 22 6" className={styles.legendSwatch} aria-hidden>
              <line
                x1="1"
                y1="3"
                x2="21"
                y2="3"
                className={styles.legendLine}
              />
            </svg>
            {previousLabel}
          </span>
        </div>
      ) : null}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={styles.svg}
        role="img"
        aria-label={ariaLabel}
      >
        {tickValues.map((tv, i) => (
          <g key={i}>
            <line
              x1={padStart}
              y1={toY(tv)}
              x2={width - padEnd}
              y2={toY(tv)}
              className={styles.gridLine}
            />
            <text
              x={padStart - 8}
              y={toY(tv) + 4}
              textAnchor="end"
              className={styles.axisText}
            >
              {formatValue(tv, unit, unitSuffix)}
            </text>
          </g>
        ))}

        {curArea && <path d={curArea} className={styles.curArea} />}
        {curPath && (
          <path
            d={curPath}
            className={styles.curLine}
            data-testid="trend-current-line"
          />
        )}

        {prevPath && (
          <>
            {/* Halo + top layer keeps the dashed previous-period line clearly
                distinguishable above the shaded area and current line (G-04). */}
            <path d={prevPath} className={styles.prevHalo} aria-hidden />
            <path
              d={prevPath}
              className={styles.prevLine}
              data-testid="trend-previous-line"
            />
          </>
        )}

        {compare &&
          previousSeries.map((pt, idx) =>
            numeric(pt.value) ? (
              <circle
                key={`prev-${idx}`}
                cx={toX(idx, previousSeries.length)}
                cy={toY(pt.value)}
                r={3.5}
                className={styles.prevDot}
              />
            ) : null,
          )}

        {series.map((pt, idx) =>
          numeric(pt.value) ? (
            <circle
              key={idx}
              cx={toX(idx, series.length)}
              cy={toY(pt.value)}
              r={2.5}
              className={styles.curDot}
            />
          ) : null,
        )}

        {xTickIndices.map((idx) => {
          const pt = series[idx];
          if (!pt) return null;
          return (
            <text
              key={idx}
              x={toX(idx, series.length)}
              y={height - 6}
              textAnchor={
                idx === 0
                  ? "start"
                  : idx === series.length - 1
                    ? "end"
                    : "middle"
              }
              className={styles.axisText}
            >
              {pt.label}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
