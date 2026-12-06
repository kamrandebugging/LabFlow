/**
 * SuccessBurst — Single 650ms radial burst of 16 leaf-green/teal dots and 2 rings.
 *
 * Wraps a success check icon, scales it 0.9 -> 1.0 once, and radiates 16
 * particles (4-7px, 36-56px travel) + 2 rings (1.5px stroke, scale 0.6 -> 1.4).
 * Respects prefers-reduced-motion, dark mode, and RTL.
 */
import type { CSSProperties, ReactNode } from "react";
import styles from "./SuccessBurst.module.css";

export interface SuccessBurstProps {
  /** Whether the burst should play (typically tied to popup open state). */
  active?: boolean;
  /** Icon anchor scale: "sm" for toast icons, "md" for modal hero badges. */
  size?: "sm" | "md";
  className?: string;
  children: ReactNode;
}

interface ParticleSpec {
  x: string;
  y: string;
  size: number;
  tone: "leaf" | "teal" | "tealSoft";
}

const DISTANCES_PX = [
  52, 40, 56, 44, 50, 38, 54, 42, 48, 36, 55, 43, 51, 39, 53, 45,
] as const;

const SIZES_PX = [6, 4, 7, 5, 6, 4, 7, 5, 6, 4, 7, 5, 6, 4, 7, 5] as const;

const TONES: ReadonlyArray<ParticleSpec["tone"]> = [
  "leaf",
  "teal",
  "tealSoft",
  "leaf",
];

const PARTICLES: ReadonlyArray<ParticleSpec> = DISTANCES_PX.map((dist, idx) => {
  const angle = (idx * (2 * Math.PI)) / 16 - Math.PI / 2;
  return {
    x: `${(Math.cos(angle) * dist).toFixed(2)}px`,
    y: `${(Math.sin(angle) * dist).toFixed(2)}px`,
    size: SIZES_PX[idx] ?? 5,
    tone: TONES[idx % TONES.length] ?? "leaf",
  };
});

export function SuccessBurst({
  active = true,
  size = "md",
  className,
  children,
}: SuccessBurstProps): JSX.Element {
  return (
    <span
      className={[
        styles.wrapper,
        size === "sm" ? styles.sizeSm : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {active && (
        <span className={styles.burstLayer} aria-hidden="true">
          <span className={styles.ringPrimary} />
          <span className={styles.ringSecondary} />
          {PARTICLES.map((p, idx) => {
            const toneClass =
              p.tone === "leaf"
                ? styles.dotLeaf
                : p.tone === "teal"
                  ? styles.dotTeal
                  : styles.dotTealSoft;
            const dotStyle = {
              width: `${p.size}px`,
              height: `${p.size}px`,
              "--sb-x": p.x,
              "--sb-y": p.y,
            } as CSSProperties;
            return (
              <span
                key={idx}
                className={[styles.dot, toneClass].join(" ")}
                style={dotStyle}
              />
            );
          })}
        </span>
      )}
      <span className={active ? styles.iconScale : undefined}>{children}</span>
    </span>
  );
}

export default SuccessBurst;
