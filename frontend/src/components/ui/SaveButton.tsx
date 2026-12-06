/**
 * SaveButton — Controlled morphing save button (idle | saving | saved).
 *
 * Fixed min-width (148px) prevents layout shift across states.
 * Respects dark mode, Urdu RTL, and prefers-reduced-motion (progress spinner
 * continues rotating while check-icon scale animation is disabled).
 */
import { Check } from "lucide-react";
import styles from "./SaveButton.module.css";

export type SaveButtonState = "idle" | "saving" | "saved";

export interface SaveButtonProps {
  state: SaveButtonState;
  label: string;
  savingLabel: string;
  savedLabel: string;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}

export function SaveButton({
  state,
  label,
  savingLabel,
  savedLabel,
  onClick,
  disabled = false,
  type = "button",
  className,
}: SaveButtonProps): JSX.Element {
  const isSaving = state === "saving";
  const isSaved = state === "saved";

  const stateClass = isSaved
    ? styles.buttonSaved
    : isSaving
      ? styles.buttonSaving
      : "";

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || isSaving}
      aria-busy={isSaving || undefined}
      className={[styles.button, stateClass, className]
        .filter(Boolean)
        .join(" ")}
    >
      {isSaving ? (
        <>
          <span className={styles.spinner} aria-hidden="true" />
          <span>{savingLabel}</span>
        </>
      ) : isSaved ? (
        <>
          <Check className={styles.checkIcon} aria-hidden="true" />
          <span>{savedLabel}</span>
        </>
      ) : (
        <span>{label}</span>
      )}
    </button>
  );
}

export default SaveButton;
