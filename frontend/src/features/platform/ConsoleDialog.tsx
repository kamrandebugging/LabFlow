import { useId, type ReactNode } from "react";

import { useDialogFocus } from "../../lib/dialogFocus";

/**
 * The one dialog of the console. It is mounted only while open: focus moves
 * inside and stays there, Escape closes it, and focus goes back to the button
 * that opened it.
 */
export function ConsoleDialog({
  title,
  description,
  icon,
  danger = false,
  busy = false,
  onClose,
  children,
}: {
  title: string;
  description?: ReactNode;
  icon: string;
  danger?: boolean;
  /** While a request runs, Escape does not hide its outcome. */
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}): JSX.Element {
  const id = useId();
  const panelRef = useDialogFocus(true, () => {
    if (!busy) onClose();
  });

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={description ? `${id}-description` : undefined}
        tabIndex={-1}
        className="bg-surface-container-lowest max-w-md w-full max-h-full overflow-y-auto p-space-lg rounded-lg shadow-xl border border-outline-variant/40 flex flex-col gap-space-md animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex items-center gap-space-xs">
          <span
            aria-hidden="true"
            className={`material-symbols-outlined text-[24px] ${
              danger ? "text-error" : "text-primary"
            }`}
          >
            {icon}
          </span>
          <h3
            id={`${id}-title`}
            className="font-title-md text-title-md text-on-surface font-bold"
          >
            {title}
          </h3>
        </div>
        {description ? (
          <p
            id={`${id}-description`}
            className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed"
          >
            {description}
          </p>
        ) : null}
        {children}
      </div>
    </div>
  );
}
