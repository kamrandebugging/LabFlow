/**
 * VeylaEmptyState — Calm, centred Veyla empty-state card.
 *
 * Shows a 56px pale-teal icon circle, 16px semibold near-black title,
 * 13px muted hint, and an optional primary CTA pill button.
 */
import type { ReactNode } from "react";
import styles from "./VeylaEmptyState.module.css";

export interface VeylaEmptyStateProps {
  icon: ReactNode;
  title: string;
  hint: string;
  ctaLabel?: string;
  ctaIcon?: ReactNode;
  onCtaClick?: () => void;
  className?: string;
}

export function VeylaEmptyState({
  icon,
  title,
  hint,
  ctaLabel,
  ctaIcon,
  onCtaClick,
  className,
}: VeylaEmptyStateProps): JSX.Element {
  return (
    <div className={[styles.card, className].filter(Boolean).join(" ")}>
      <div className={styles.iconCircle} aria-hidden="true">
        {icon}
      </div>
      <h2 className={styles.title}>{title}</h2>
      <p className={styles.hint}>{hint}</p>
      {ctaLabel && onCtaClick ? (
        <button
          type="button"
          onClick={onCtaClick}
          className={styles.ctaButton}
        >
          {ctaIcon}
          <span>{ctaLabel}</span>
        </button>
      ) : null}
    </div>
  );
}

export default VeylaEmptyState;
