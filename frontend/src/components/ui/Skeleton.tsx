/**
 * Skeleton — Reusable loading placeholders (Skeleton, SkeletonCard, SkeletonTableRow).
 *
 * Uses existing muted surface token as base and a 1.4s linear left -> right
 * shimmer band while loading. Respects dark mode, RTL, and prefers-reduced-motion.
 */
import type { CSSProperties } from "react";
import styles from "./Skeleton.module.css";

export interface SkeletonProps {
  width?: string;
  height?: string;
  variant?: "text" | "pill" | "circle" | "rect";
  className?: string;
}

export function Skeleton({
  width = "100%",
  height = "0.875rem",
  variant = "rect",
  className,
}: SkeletonProps): JSX.Element {
  const variantClass =
    variant === "pill"
      ? styles.pill
      : variant === "circle"
        ? styles.circle
        : "";

  const style: CSSProperties = { width, height };

  return (
    <span
      aria-hidden="true"
      className={[styles.block, variantClass, className]
        .filter(Boolean)
        .join(" ")}
      style={style}
    />
  );
}

export interface SkeletonCardProps {
  lines?: number;
  className?: string;
}

export function SkeletonCard({
  lines = 3,
  className,
}: SkeletonCardProps): JSX.Element {
  const widths = ["55%", "85%", "42%", "70%"];
  return (
    <div
      aria-hidden="true"
      className={[styles.card, className].filter(Boolean).join(" ")}
    >
      {Array.from({ length: lines }).map((_, idx) => (
        <Skeleton
          key={idx}
          height={idx === 0 ? "1rem" : "0.8125rem"}
          width={widths[idx % widths.length] ?? "65%"}
        />
      ))}
    </div>
  );
}

export interface SkeletonCellLine {
  width: string;
  height: string;
  variant?: "text" | "pill" | "circle" | "rect";
}

export interface SkeletonColumnSpec {
  align?: "start" | "center" | "end";
  layout?: "stack" | "inline";
  items: ReadonlyArray<SkeletonCellLine>;
}

export interface SkeletonTableRowProps {
  columns: ReadonlyArray<SkeletonColumnSpec>;
  rowClassName?: string;
  cellClassName?: string;
  centerCellClassName?: string;
  endCellClassName?: string;
}

export function SkeletonTableRow({
  columns,
  rowClassName,
  cellClassName,
  centerCellClassName,
  endCellClassName,
}: SkeletonTableRowProps): JSX.Element {
  return (
    <tr aria-hidden="true" className={rowClassName}>
      {columns.map((col, colIdx) => {
        const tdClass =
          col.align === "center"
            ? (centerCellClassName ?? cellClassName)
            : col.align === "end"
              ? (endCellClassName ?? cellClassName)
              : cellClassName;

        const containerClass =
          col.layout === "inline"
            ? [
                styles.inlineGroup,
                col.align === "end" ? styles.inlineEnd : "",
                col.align === "center" ? styles.inlineCenter : "",
              ]
                .filter(Boolean)
                .join(" ")
            : styles.stack;

        return (
          <td key={colIdx} className={tdClass}>
            <div className={containerClass}>
              {col.items.map((item, itemIdx) => (
                <Skeleton
                  key={itemIdx}
                  width={item.width}
                  height={item.height}
                  variant={item.variant}
                />
              ))}
            </div>
          </td>
        );
      })}
    </tr>
  );
}

export default Skeleton;
