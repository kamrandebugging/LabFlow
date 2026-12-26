import { waitBand, type TriageTone } from "./triage";
import styles from "./TriageTube.module.css";

export interface TriageTubeProps {
  tone: TriageTone;
  /** Minutes waited. Leave out when the API gives no time: the tube is full. */
  minutes?: number | null;
  /** Nothing is open: an empty tube, which is the good state. */
  empty?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const FLOOR = 29.5;
const DEPTH = 21.5;
const SHARE = [0.28, 0.52, 0.76, 1] as const;

/**
 * LabFlow's signature: a specimen tube that fills as an item waits. Tone is
 * drawn twice, as colour and as texture (critical is solid, failure is banded,
 * delay is pale), so it survives colour blindness and a dim screen. The cap
 * stays neutral because a cap colour means an additive to lab staff.
 *
 * Always decorative: the text beside it carries the same facts.
 */
export function TriageTube({
  tone,
  minutes,
  empty = false,
  size = "md",
  className,
}: TriageTubeProps): JSX.Element {
  const band = waitBand(minutes ?? null);
  const level = empty ? "empty" : (band ?? "full");
  const height = DEPTH * (band === null ? 1 : SHARE[band]);
  const top = FLOOR - height;
  const bands = [];
  for (let y = FLOOR - 5; y > top + 1.5; y -= 4) bands.push(y);

  return (
    <svg
      viewBox="0 0 14 32"
      aria-hidden="true"
      focusable="false"
      data-tone={tone}
      data-level={level}
      className={[styles.tube, styles[tone], styles[size], className]
        .filter(Boolean)
        .join(" ")}
    >
      <path
        d="M2.25 6.25h9.5v20a4.75 4.75 0 0 1-9.5 0z"
        className={styles.glass}
      />
      {empty ? null : (
        <>
          <path
            d={`M3.75 ${top}h6.5v${height - 3.25}a3.25 3.25 0 0 1-6.5 0z`}
            className={styles.fluid}
          />
          {tone === "failure"
            ? bands.map((y) => (
                <path key={y} d={`M3.75 ${y}h6.5`} className={styles.band} />
              ))
            : null}
          {tone === "delay" ? (
            <path d={`M3.75 ${top + 0.5}h6.5`} className={styles.surface} />
          ) : null}
        </>
      )}
      <rect
        x="1"
        y="1"
        width="12"
        height="4.5"
        rx="1.5"
        className={styles.cap}
      />
    </svg>
  );
}
