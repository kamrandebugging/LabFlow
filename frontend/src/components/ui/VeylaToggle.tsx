import { useCallback } from "react";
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
 * `[data-theme="dark"]`. Purely controlled so failed saves never leave a
 * misleading optimistic state.
 */
export function VeylaToggle({
  checked,
  onChange,
  label,
  disabled = false,
  testId,
}: VeylaToggleProps): JSX.Element {
  const flip = useCallback(() => {
    if (disabled) return;
    onChange(!checked);
  }, [disabled, checked, onChange]);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-testid={testId}
      onClick={flip}
      className={[
        styles.toggle,
        checked ? styles.toggleOn : styles.toggleOff,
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
