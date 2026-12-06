/**
 * HoldToConfirm — Press-and-hold confirmation button (1200ms).
 *
 * Pointer hold fills a bottom danger progress bar left -> right over 1200ms.
 * Releasing early drains the bar in 150ms without triggering onConfirm.
 * Completing the hold switches to confirmingLabel and runs onConfirm.
 * Keyboard focus + Enter opens the plain confirm button as an accessible fallback.
 */
import { useEffect, useRef, useState } from "react";
import styles from "./HoldToConfirm.module.css";

export const HOLD_CONFIRM_DURATION_MS = 1200;

export interface HoldToConfirmProps {
  label: string;
  confirmingLabel: string;
  onConfirm: () => void | Promise<void>;
  disabled?: boolean;
  isConfirming?: boolean;
  className?: string;
  fallbackClassName?: string;
}

export function HoldToConfirm({
  label,
  confirmingLabel,
  onConfirm,
  disabled = false,
  isConfirming = false,
  className,
  fallbackClassName,
}: HoldToConfirmProps): JSX.Element {
  const [holding, setHolding] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackBtnRef = useRef<HTMLButtonElement>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, []);

  useEffect(() => {
    if (disabled) {
      clearTimer();
      setHolding(false);
    }
  }, [disabled]);

  useEffect(() => {
    if (!isConfirming && completed) {
      setCompleted(false);
    }
  }, [isConfirming, completed]);

  useEffect(() => {
    if (fallbackOpen) {
      fallbackBtnRef.current?.focus();
    }
  }, [fallbackOpen]);

  const runConfirm = () => {
    void Promise.resolve(onConfirm()).finally(() => {
      setCompleted(false);
    });
  };

  const startHold = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || isConfirming || completed) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    clearTimer();
    setHolding(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setHolding(false);
      setCompleted(true);
      runConfirm();
    }, HOLD_CONFIRM_DURATION_MS);
  };

  const cancelHold = () => {
    if (!holding) return;
    clearTimer();
    setHolding(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || isConfirming || completed) return;
    if (e.key === "Enter") {
      e.preventDefault();
      clearTimer();
      setHolding(false);
      setFallbackOpen(true);
    }
  };

  const showingConfirming = isConfirming || completed;

  if (fallbackOpen) {
    return (
      <button
        ref={fallbackBtnRef}
        type="button"
        onClick={runConfirm}
        disabled={disabled || isConfirming}
        className={fallbackClassName || styles.fallbackButton}
      >
        {showingConfirming ? confirmingLabel : label}
      </button>
    );
  }

  return (
    <button
      type="button"
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onKeyDown={handleKeyDown}
      disabled={disabled || isConfirming}
      aria-busy={showingConfirming || undefined}
      className={[styles.holdButton, className].filter(Boolean).join(" ")}
    >
      <span
        aria-hidden="true"
        className={[
          styles.progressFill,
          holding ? styles.progressHolding : "",
          showingConfirming ? styles.progressComplete : "",
        ]
          .filter(Boolean)
          .join(" ")}
      />
      <span className={styles.label}>
        {showingConfirming ? confirmingLabel : label}
      </span>
      <span
        aria-hidden="true"
        className={[
          styles.progressBar,
          holding ? styles.progressHolding : "",
          showingConfirming ? styles.progressComplete : "",
        ]
          .filter(Boolean)
          .join(" ")}
      />
    </button>
  );
}

export default HoldToConfirm;
