import { useRef, type ReactNode } from "react";
import { LayoutGrid, List, X } from "lucide-react";
import { useModalContract } from "./modalContract";
import styles from "./ControlsDesk.module.css";

export function ControlsHeaderBand({
  title,
  subtitle,
  summary,
  backLink,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  summary?: ReactNode;
  backLink?: ReactNode;
  actions?: ReactNode;
}): JSX.Element {
  return (
    <header className={styles.headerBand} data-testid="controls-header-band">
      <div className={styles.headerBandMain}>
        {backLink && <div className={styles.headerBackWrap}>{backLink}</div>}
        <h1 className={styles.title ?? styles.headerTitle}>{title}</h1>
        {subtitle && <p className={styles.headerSubtitle}>{subtitle}</p>}
        {summary && <p className={styles.headerSummary}>{summary}</p>}
      </div>
      {actions && <div className={styles.headerActions}>{actions}</div>}
    </header>
  );
}

export interface KpiItem {
  key: string;
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "default" | "success" | "warning" | "danger";
}

export function ControlsKpiStrip({
  items,
}: {
  items: readonly KpiItem[];
}): JSX.Element {
  const toneClass = (tone: KpiItem["tone"]): string => {
    if (tone === "success") return styles.kpiValueSuccess ?? "";
    if (tone === "warning") return styles.kpiValueWarning ?? "";
    if (tone === "danger") return styles.kpiValueDanger ?? "";
    return "";
  };

  return (
    <div className={styles.kpiStrip} data-testid="controls-kpi-strip">
      {items.map((item) => (
        <div key={item.key} className={styles.kpiCard}>
          <span className={styles.kpiLabel}>{item.label}</span>
          <span className={`${styles.kpiValue} ${toneClass(item.tone)}`.trim()}>
            <bdi dir="ltr">{item.value}</bdi>
          </span>
          {item.hint && <span className={styles.kpiHint}>{item.hint}</span>}
        </div>
      ))}
    </div>
  );
}

export function ControlsViewSwitcher({
  view,
  onChange,
  tableLabel,
  cardsLabel,
  ariaLabel,
}: {
  view: "table" | "cards";
  onChange: (next: "table" | "cards") => void;
  tableLabel: string;
  cardsLabel: string;
  ariaLabel: string;
}): JSX.Element {
  return (
    <div
      className={styles.viewSwitcher}
      role="group"
      aria-label={ariaLabel}
      data-testid="controls-view-switcher"
    >
      <button
        type="button"
        aria-pressed={view === "table"}
        onClick={() => onChange("table")}
        className={[
          styles.viewSwitcherBtn,
          view === "table" ? styles.viewSwitcherBtnActive : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <List className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{tableLabel}</span>
      </button>
      <button
        type="button"
        aria-pressed={view === "cards"}
        onClick={() => onChange("cards")}
        className={[
          styles.viewSwitcherBtn,
          view === "cards" ? styles.viewSwitcherBtnActive : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{cardsLabel}</span>
      </button>
    </div>
  );
}

export function ControlsDetailDrawer({
  isOpen,
  onClose,
  title,
  subtitle,
  closeAriaLabel,
  triggerRef,
  footer,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  closeAriaLabel: string;
  triggerRef?: React.RefObject<HTMLElement | null>;
  footer?: ReactNode;
  children: ReactNode;
}): JSX.Element | null {
  const drawerRef = useRef<HTMLDivElement>(null);
  useModalContract(isOpen, onClose, drawerRef, triggerRef);

  if (!isOpen) return null;

  return (
    <div
      className={styles.drawerBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="controls-drawer-title"
      data-testid="controls-detail-drawer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={drawerRef} className={styles.drawerPanel}>
        <div className={styles.drawerHeader}>
          <div>
            <h2 id="controls-drawer-title" className={styles.drawerTitle}>
              {title}
            </h2>
            {subtitle && <p className={styles.drawerSubtitle}>{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeAriaLabel}
            className={styles.drawerCloseBtn}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className={styles.drawerBody}>{children}</div>
        {footer && <div className={styles.drawerFooter}>{footer}</div>}
      </div>
    </div>
  );
}

export function ControlsConfirmModal({
  isOpen,
  title,
  body,
  confirmLabel,
  cancelLabel,
  closeAriaLabel,
  busy = false,
  confirmDisabled = false,
  onConfirm,
  onCancel,
  triggerRef,
}: {
  isOpen: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  closeAriaLabel: string;
  busy?: boolean;
  /** Keeps the confirm button off until required input (e.g. a reason) is valid. */
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
}): JSX.Element | null {
  const modalRef = useRef<HTMLDivElement>(null);
  // Destructive confirm: Escape closes, backdrop click NEVER closes
  useModalContract(isOpen, onCancel, modalRef, triggerRef);

  if (!isOpen) return null;

  return (
    <div
      className={styles.modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="controls-confirm-title"
      data-testid="controls-confirm-modal"
    >
      <div ref={modalRef} className={styles.modalPanel}>
        <div className={styles.modalHeader}>
          <h2 id="controls-confirm-title" className={styles.modalTitle}>
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label={closeAriaLabel}
            className={styles.drawerCloseBtn}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className={styles.modalBodyText}>{body}</div>
        <div className={styles.modalFooter}>
          <button
            type="button"
            onClick={onCancel}
            className={styles.neutralBtn}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
            className={styles.dangerBtn}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface TimelineStep {
  key: string;
  label: string;
  timestamp?: string | null;
  detail?: string | null;
  done: boolean;
}

export function ControlsTimeline({
  steps,
  pendingLabel,
}: {
  steps: readonly TimelineStep[];
  pendingLabel: string;
}): JSX.Element {
  return (
    <div className={styles.timeline} data-testid="controls-timeline">
      {steps.map((step) => (
        <div key={step.key} className={styles.timelineStep}>
          <span
            className={[
              styles.timelineDot,
              step.done ? styles.timelineDotDone : "",
            ]
              .filter(Boolean)
              .join(" ")}
            aria-hidden="true"
          />
          <div className={styles.timelineContent}>
            <span className={styles.timelineLabel}>{step.label}</span>
            {step.done && step.timestamp ? (
              <span className={styles.timelineMeta}>
                <bdi dir="ltr">{step.timestamp}</bdi>
                {step.detail ? ` · ${step.detail}` : ""}
              </span>
            ) : step.done && step.detail ? (
              <span className={styles.timelineMeta}>{step.detail}</span>
            ) : (
              <span className={styles.timelinePending}>{pendingLabel}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ControlsSecurityRing({
  completed,
  total,
  title,
  scoreLabel,
}: {
  completed: number;
  total: number;
  title: string;
  scoreLabel: string;
}): JSX.Element {
  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const ratio = total > 0 ? Math.min(1, Math.max(0, completed / total)) : 0;
  const offset = circumference * (1 - ratio);

  return (
    <div className={styles.securityMeter} data-testid="controls-security-ring">
      <svg className={styles.ringSvg} viewBox="0 0 68 68" aria-hidden="true">
        <circle className={styles.ringTrack} cx="34" cy="34" r={radius} />
        <circle
          className={styles.ringFill}
          cx="34"
          cy="34"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className={styles.ringMeta}>
        <h2 className={styles.ringTitle}>{title}</h2>
        <span className={styles.ringScore}>
          <bdi dir="ltr">{scoreLabel}</bdi>
        </span>
      </div>
    </div>
  );
}
