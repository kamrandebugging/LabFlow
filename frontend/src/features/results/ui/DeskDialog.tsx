import { useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useModalContract } from "../../controls/modalContract";
import desk from "./desk.module.css";
import styles from "./DeskDialog.module.css";

export interface DeskDialogProps {
  title: ReactNode;
  icon?: ReactNode;
  closeLabel: string;
  onClose: () => void;
  actions: ReactNode;
  /** "alertdialog" for a message that must be acknowledged. */
  role?: "dialog" | "alertdialog";
  children: ReactNode;
}

/**
 * The results desk dialog. Focus is trapped and returned by the shared modal
 * contract. The backdrop has no click handler on purpose: a stray click must
 * not throw away a clinical note or skip a critical check.
 */
export function DeskDialog({
  title,
  icon,
  closeLabel,
  onClose,
  actions,
  role = "dialog",
  children,
}: DeskDialogProps): JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalContract(true, onClose, panelRef);

  return (
    <div className={styles.modalBackdrop} role="presentation">
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        className={styles.panel}
      >
        <h2 id={titleId} className={styles.title}>
          {icon}
          <span>{title}</span>
        </h2>
        <div className={styles.body}>{children}</div>
        <div className={styles.actions}>{actions}</div>
        {/* Last in the DOM so the first field, not "close", takes focus. */}
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className={[desk.quiet, desk.iconOnly, styles.close].join(" ")}
        >
          <X className={desk.icon} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
