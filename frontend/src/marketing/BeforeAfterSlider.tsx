/**
 * BeforeAfterSlider — Interactive Paper register vs LabFlow comparison slider.
 *
 * Left panel: warm paper register (#F7F3E8) with ruled lines and generic bars.
 * Right panel: LabFlow white card (#FEFFFF) revealed by clip-path inset.
 * Supports pointer/touch drag and keyboard ArrowLeft/ArrowRight (5% steps).
 */
import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import styles from "./BeforeAfterSlider.module.css";

const RULED_LINES = Array.from({ length: 10 });
const DIGITAL_ROWS = [
  { status: "Paid", ready: false },
  { status: "Sample collected", ready: false },
  { status: "Report ready", ready: true },
] as const;

function clampSplit(value: number): number {
  return Math.min(100, Math.max(0, value));
}

export default function BeforeAfterSlider(): JSX.Element {
  const [split, setSplit] = useState(50);
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const updateFromClientX = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplit(clampSplit(Math.round(pct)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerEnd = () => {
    if (dragging) setDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setSplit((prev) => clampSplit(prev - 5));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setSplit((prev) => clampSplit(prev + 5));
    }
  };

  return (
    <div
      ref={containerRef}
      dir="ltr"
      className={styles.container}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
    >
      {/* Left panel: Paper register */}
      <div className={[styles.panel, styles.paperPanel].join(" ")}>
        <div className={styles.ruledLayer} aria-hidden="true">
          {RULED_LINES.map((_, idx) => (
            <div key={idx} className={styles.ruledLine} />
          ))}
        </div>
        <span className={styles.chipTopLeft}>Paper register</span>
        <div className={styles.paperRows} aria-hidden="true">
          <div className={styles.paperRow}>
            <span className={styles.paperBarPrimary} />
            <span className={styles.paperBarSecondary} />
          </div>
          <div className={styles.paperRow}>
            <span className={styles.paperBarPrimary} />
            <span className={styles.paperBarSecondary} />
          </div>
          <div className={styles.paperRow}>
            <span className={styles.paperBarPrimary} />
            <span className={styles.paperBarSecondary} />
          </div>
        </div>
      </div>

      {/* Right panel: LabFlow */}
      <div
        className={[styles.panel, styles.digitalPanel].join(" ")}
        style={{ clipPath: `inset(0 0 0 ${split}%)` }}
      >
        <span className={styles.chipTopRight}>LabFlow</span>
        <div className={styles.digitalRows}>
          {DIGITAL_ROWS.map((row) => (
            <div key={row.status} className={styles.digitalRow}>
              <div className={styles.digitalBarGroup} aria-hidden="true">
                <span className={styles.digitalBarLong} />
                <span className={styles.digitalBarShort} />
              </div>
              <span
                className={[
                  styles.statusPill,
                  row.ready ? styles.statusPillReady : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {row.status}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Interactive slider handle */}
      <div
        role="slider"
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={split}
        aria-label="Compare paper register and LabFlow"
        className={styles.handle}
        style={{ left: `${split}%` }}
        onKeyDown={handleKeyDown}
      >
        <span className={styles.handleLine} aria-hidden="true" />
        <span className={styles.handleCircle} aria-hidden="true">
          <ChevronLeft size={16} />
          <ChevronRight size={16} />
        </span>
      </div>
    </div>
  );
}
