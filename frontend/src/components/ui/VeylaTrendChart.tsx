import type { ReactElement } from "react";
import styles from "./VeylaTrendChart.module.css";

export interface TrendPoint {
  label: string;
  value: number | null;
}

interface VeylaTrendChartProps {
  series: TrendPoint[];
  previousSeries?: TrendPoint[];
  compare?: boolean;
  unitSuffix?: string;
  ariaLabel: string;
}

export function VeylaTrendChart({
  series,
  previousSeries = [],
  compare = true,
  unitSuffix = "",
  ariaLabel,
}: VeylaTrendChartProps): ReactElement {
  const width = 640;
  const height = 210;
  const padStart = 48;
  const padEnd = 16;
  const padTop = 14;
  const padBottom = 28;
  const plotW = width - padStart - padEnd;
  const plotH = height - padTop - padBottom;

  const allVals = [
    ...series.map((p) => p.value),
    ...(compare ? previousSeries.map((p) => p.value) : []),
  ].filter((v): v is number => v !== null && Number.isFinite(v));

  const maxVal = allVals.length > 0 ? Math.max(...allVals, 1) : 1;
  const minVal = 0;

  const toX = (idx: number, count: number): number => {
    if (count <= 1) return padStart + plotW / 2;
    return padStart + (idx / (count - 1)) * plotW;
  };

  const toY = (val: number): number => {
    const ratio = (val - minVal) / (maxVal - minVal || 1);
    return padTop + plotH - ratio * plotH;
  };

  const buildPath = (pts: TrendPoint[]): string => {
    let d = "";
    pts.forEach((pt, idx) => {
      const val = pt.value ?? 0;
      const x = toX(idx, pts.length);
      const y = toY(val);
      d +=
        idx === 0
          ? `M ${x.toFixed(1)} ${y.toFixed(1)}`
          : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    return d;
  };

  const buildArea = (pts: TrendPoint[]): string => {
    if (pts.length === 0) return "";
    const line = buildPath(pts);
    const lastX = toX(pts.length - 1, pts.length);
    const firstX = toX(0, pts.length);
    const baseY = padTop + plotH;
    return `${line} L ${lastX.toFixed(1)} ${baseY.toFixed(1)} L ${firstX.toFixed(1)} ${baseY.toFixed(1)} Z`;
  };

  const midVal = Math.round((maxVal / 2) * 10) / 10;
  const ticks = [
    { y: padTop, label: `${Math.round(maxVal * 10) / 10}${unitSuffix}` },
    { y: padTop + plotH / 2, label: `${midVal}${unitSuffix}` },
    { y: padTop + plotH, label: `0${unitSuffix}` },
  ];

  const xTickIndices =
    series.length <= 4
      ? series.map((_, i) => i)
      : [0, Math.floor((series.length - 1) / 2), series.length - 1];

  const curPath = buildPath(series);
  const curArea = buildArea(series);
  const prevPath =
    compare && previousSeries.length > 0 ? buildPath(previousSeries) : "";

  return (
    <div className={styles.wrap}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={styles.svg}
        role="img"
        aria-label={ariaLabel}
      >
        {ticks.map((tk, i) => (
          <g key={i}>
            <line
              x1={padStart}
              y1={tk.y}
              x2={width - padEnd}
              y2={tk.y}
              className={styles.gridLine}
            />
            <text
              x={padStart - 8}
              y={tk.y + 4}
              textAnchor="end"
              className={styles.axisText}
            >
              {tk.label}
            </text>
          </g>
        ))}

        {prevPath && (
          <path
            d={prevPath}
            className={styles.prevLine}
            data-testid="trend-previous-line"
          />
        )}

        {curArea && <path d={curArea} className={styles.curArea} />}
        {curPath && (
          <path
            d={curPath}
            className={styles.curLine}
            data-testid="trend-current-line"
          />
        )}

        {series.map((pt, idx) =>
          pt.value !== null ? (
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
