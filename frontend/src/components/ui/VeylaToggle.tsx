import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./VeylaToggle.module.css";

interface VeylaToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Accessible name of what this switch controls. */
  label: string;
  disabled?: boolean;
  testId?: string;
}

/**
 * Veyla pill toggle — a real `role="switch"` control (Space/Enter flip it).
 * Colours resolve through tokens so the knob flips correctly under
 * `[data-theme="dark"]`.
 */
export function VeylaToggle({
  checked,
  onChange,
  label,
  disabled = false,
  testId,
}: VeylaToggleProps): JSX.Element {
  const [internal, setInternal] = useState(checked);
  const firstRun = useRef(true);

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
    }
    setInternal(checked);
  }, [checked]);

  const flip = useCallback(() => {
    if (disabled) return;
    const next = !internal;
    setInternal(next);
    onChange(next);
  }, [disabled, internal, onChange]);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={internal}
      aria-label={label}
      disabled={disabled}
      data-testid={testId}
      onClick={flip}
      className={[
        styles.toggle,
        internal ? styles.toggleOn : styles.toggleOff,
        disabled ? styles.toggleDisabled : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span className={styles.knob} aria-hidden="true" />
    </button>
  );
}

export default VeylaToggle;
