import { useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { DialogStepContext } from "./dialogStep";
import { useDialogLayer } from "./useDialogLayer";
import ui from "./catalog.module.css";
import styles from "./CatalogDialog.module.css";

export interface CatalogDialogProps {
  title: ReactNode;
  /** One line under the title: which test or panel this is about. */
  subtitle?: ReactNode;
  size?: "small" | "medium" | "large";
  onClose: () => void;
  closeLabel?: string;
  /** Off for confirmations: a stray click must not answer the question. */
  closeOnBackdrop?: boolean;
  role?: "dialog" | "alertdialog";
  /** Buttons that stay in view while the body scrolls. */
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * The catalog popup. It is drawn at the end of the page body, because the page
 * transition leaves a transform on the screen and a fixed layer inside that
 * would be placed against the screen instead of the window.
 */
export function CatalogDialog({
  title,
  subtitle,
  size = "medium",
  onClose,
  closeLabel,
  closeOnBackdrop = true,
  role = "dialog",
  footer,
  children,
}: CatalogDialogProps): JSX.Element {
  const { t } = useTranslation("common");
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  const stepBackRef = useRef<(() => void) | null>(null);
  useDialogLayer(panelRef, onClose, stepBackRef);

  return createPortal(
    <div
      className={styles.backdrop}
      role="presentation"
      data-testid="catalog-dialog-backdrop"
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
        className={[styles.panel, styles[size]].join(" ")}
      >
        <div className={styles.head}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          {subtitle ? (
            <p id={subtitleId} className={styles.subtitle}>
              {subtitle}
            </p>
          ) : null}
        </div>
        <div className={styles.body}>
          <DialogStepContext.Provider value={stepBackRef}>
            {children}
          </DialogStepContext.Provider>
        </div>
        {footer ? <footer className={styles.foot}>{footer}</footer> : null}
        {/* Last in the DOM so the first field, not "close", takes focus. */}
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel ?? t("common:actions.close")}
          className={[ui.quiet, ui.iconOnly, styles.close].join(" ")}
        >
          <X className={ui.icon} aria-hidden="true" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
