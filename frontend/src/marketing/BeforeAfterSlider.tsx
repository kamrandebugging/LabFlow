/**
 * BeforeAfterSlider — Concept A interactive Paper register vs LabFlow comparison.
 *
 * Left panel: warm ruled paper register (#F8F1DE) with handwritten entries,
 * sticky note, and missed-calls badge.
 * Right panel: LabFlow live card revealed via clip-path inset from split %.
 * Intro peek (50% -> 68% -> 50% over 1400ms) plays once on scroll into view
 * and cancels immediately on user interaction or prefers-reduced-motion.
 */
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Phone } from "lucide-react";
import styles from "./BeforeAfterSlider.module.css";

const INTRO_DURATION_MS = 1400;

function clampSplit(value: number): number {
  return Math.min(100, Math.max(0, value));
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function getDefaultSplit(): number {
  if (typeof window === "undefined") return 46;
  return window.matchMedia?.("(max-width: 640px)")?.matches ? 38 : 46;
}

export default function BeforeAfterSlider(): JSX.Element {
  const [split, setSplit] = useState<number>(getDefaultSplit);
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const introFrameRef = useRef<number | null>(null);
  const interactedRef = useRef(false);

  const cancelIntro = () => {
    interactedRef.current = true;
    if (introFrameRef.current !== null) {
      cancelAnimationFrame(introFrameRef.current);
      introFrameRef.current = null;
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const baseSplit = getDefaultSplit();
    setSplit(baseSplit);

    const reduced = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    )?.matches;
    if (reduced) return;

    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    let started = false;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry?.isIntersecting || started || interactedRef.current) return;
        started = true;
        observer.disconnect();

        const startTs = performance.now();
        const step = (now: number) => {
          if (interactedRef.current) return;
          const elapsed = now - startTs;
          const progress = Math.min(1, elapsed / INTRO_DURATION_MS);
          const half =
            progress < 0.5
              ? easeInOutQuad(progress * 2)
              : easeInOutQuad((1 - progress) * 2);
          setSplit(baseSplit + 18 * half);

          if (progress < 1) {
            introFrameRef.current = requestAnimationFrame(step);
          } else {
            introFrameRef.current = null;
            setSplit(baseSplit);
          }
        };
        introFrameRef.current = requestAnimationFrame(step);
      },
      { threshold: 0.35 },
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      if (introFrameRef.current !== null) {
        cancelAnimationFrame(introFrameRef.current);
      }
    };
  }, []);

  const updateFromClientX = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplit(clampSplit(Math.round(pct)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    cancelIntro();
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
      cancelIntro();
      setSplit((prev) => clampSplit(Math.round(prev) - 5));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      cancelIntro();
      setSplit((prev) => clampSplit(Math.round(prev) + 5));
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
      {/* LEFT PANEL — Paper register */}
      <div className={styles.paperPanel}>
        <div className={styles.redMargin} aria-hidden="true" />
        <span className={styles.chipLeft}>Paper register</span>

        <div className={styles.entries}>
          <div className={styles.entryRow}>
            1.{"  "}CBC — Ahmed{"   "}
            <span className={styles.strike}>Rs 800</span>
            {"   "}paid??
          </div>
          <div className={styles.entryRow}>
            2.{"  "}LFT — Fatima{"   "}sample taken{"   "}
            <span className={styles.circled}>report?</span>
          </div>
          <div className={styles.entryRow}>
            3.{"  "}HbA1c — Bilal{"   "}call karna hai
          </div>
          <div className={styles.entryRow}>
            4.{"  "}Urine R/E —{"   "}
            <span className={styles.strike}>name bhool gaya</span>
          </div>
        </div>

        <div className={styles.stickyNote}>
          <div>Report ready hai??</div>
          <div>Patient 3 dafa call kar chuka!</div>
        </div>

        <div className={styles.missedCalls}>
          <Phone size={14} aria-hidden="true" />
          <span>
            <span className={styles.missedCount}>12 missed calls</span> —
            &ldquo;report ready?&rdquo;
          </span>
        </div>
      </div>

      {/* RIGHT PANEL — LabFlow */}
      <div
        className={styles.digitalPanel}
        style={{ clipPath: `inset(0 0 0 ${split}%)` }}
      >
        <span className={styles.chipRight}>LabFlow</span>

        <div className={styles.dashboardCard}>
          <div className={styles.cardHeader}>
            <span className={styles.cardTitle}>Today at your lab</span>
            <span className={styles.cardMeta}>Live · all branches</span>
          </div>

          <div className={styles.statusRow}>
            <div className={styles.rowText}>
              <div className={styles.rowTitle}>CBC</div>
              <div className={styles.rowSub}>Invoice paid · receipt printed</div>
            </div>
            <span className={styles.pillPaid}>Paid</span>
          </div>

          <div className={styles.statusRow}>
            <div className={styles.rowText}>
              <div className={styles.rowTitle}>LFT</div>
              <div className={styles.rowSub}>Barcode label · sample in lab</div>
            </div>
            <span className={styles.pillCollected}>Sample collected</span>
          </div>

          <div className={styles.statusRow}>
            <div className={styles.rowText}>
              <div className={styles.rowTitle}>HbA1c</div>
              <div className={styles.rowSub}>Approved by pathologist</div>
            </div>
            <span className={styles.pillReady}>Report ready</span>
          </div>

          <div className={styles.whatsappStrip}>
            <span>
              <span className={styles.whatsappBrand}>WhatsApp</span> · Report
              sent to patient
            </span>
            <span className={styles.doubleTick} aria-hidden="true">
              ✓✓
            </span>
          </div>
        </div>
      </div>

      {/* Handle */}
      <div
        role="slider"
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(split)}
        aria-label="Compare paper register and LabFlow"
        className={styles.handle}
        style={{ left: `${split}%` }}
        onKeyDown={handleKeyDown}
      >
        <span className={styles.handleLine} aria-hidden="true" />
        <span
          className={[
            styles.handleKnob,
            dragging ? styles.handleKnobDragging : "",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-hidden="true"
        >
          <ChevronLeft size={16} />
          <ChevronRight size={16} />
        </span>
      </div>
    </div>
  );
}
