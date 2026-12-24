import type { CSSProperties, ReactElement, ReactNode, RefObject } from "react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";

import { useModalContract } from "../controls/modalContract";
import styles from "./StaffScreen.module.css";

/** Where the panel has to start so that it grows out of its trigger. */
function originOf(trigger: HTMLElement | null | undefined): CSSProperties {
  const box = trigger?.getBoundingClientRect();
  if (!box) return {};
  const x = box.left + box.width / 2 - window.innerWidth / 2;
  const y = box.top + box.height / 2 - window.innerHeight / 2;
  return { "--from-x": `${x}px`, "--from-y": `${y}px` } as CSSProperties;
}

export function StaffModal({
  title,
  subtitle,
  onClose,
  triggerRef,
  dismissOnBackdrop = true,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  triggerRef?: RefObject<HTMLElement | null>;
  /** Off while something shown only once is on screen. */
  dismissOnBackdrop?: boolean;
  children: ReactNode;
}): ReactElement {
  const { t } = useTranslation(["settings", "common"]);
  const panelRef = useRef<HTMLDivElement>(null);
  useModalContract(true, onClose, panelRef, triggerRef);
  const [origin] = useState(() => originOf(triggerRef?.current));

  return (
    <div
      className={styles.modalBackdrop}
      onMouseDown={(e) => {
        if (dismissOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={styles.modalPanel}
        style={origin}
      >
        <div className={styles.modalHeader}>
          <div>
            <h2 className={styles.modalTitle}>{title}</h2>
            {subtitle && <p className={styles.modalSubtitle}>{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className={styles.modalCloseBtn}
            aria-label={t("common:actions.close")}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.modalBody}>{children}</div>
      </div>
    </div>
  );
}
