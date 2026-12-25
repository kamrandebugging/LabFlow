import styles from "./TubeIcon.module.css";

/**
 * A specimen tube. The fill level shows how far the sample has come: empty is
 * awaiting receipt, half is ready for entry, full is in process. The cap stays
 * neutral on purpose, because a cap colour means an additive to a technician.
 */
export type TubeStage =
  "awaiting_receipt" | "pending_entry" | "in_process" | "rejected";

const LEVEL: Record<TubeStage, number> = {
  awaiting_receipt: 0.12,
  pending_entry: 0.5,
  in_process: 0.86,
  rejected: 0,
};

export function TubeIcon({
  stage,
  className,
}: {
  stage: TubeStage;
  className?: string;
}): JSX.Element {
  const height = 19 * LEVEL[stage];
  return (
    <svg
      viewBox="0 0 12 28"
      width="12"
      height="28"
      aria-hidden="true"
      focusable="false"
      className={[styles.tube, styles[stage], className]
        .filter(Boolean)
        .join(" ")}
    >
      <rect
        x="1"
        y="1"
        width="10"
        height="4.5"
        rx="1.5"
        className={styles.cap}
      />
      <path
        d="M2.75 6.5h6.5v16a3.25 3.25 0 0 1-6.5 0z"
        className={styles.glass}
      />
      {height > 0 ? (
        <path
          d={`M3.5 ${25 - height}h5v${height - 2.5}a2.5 2.5 0 0 1-5 0z`}
          className={styles.fluid}
        />
      ) : (
        <path d="M3.6 10.5l4.8 9M8.4 10.5l-4.8 9" className={styles.cross} />
      )}
    </svg>
  );
}
