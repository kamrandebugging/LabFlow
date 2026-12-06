/**
 * ResultsToastHost — the one non-blocking toast stack for the results desk.
 *
 * Approvals, Result Detail and Amend Result each mount this component; none of
 * them build their own toast. Messages come from `resultsNotifications`, are
 * shown for 4 seconds, then dismiss themselves. A toast always pairs an icon
 * with text, so state is never carried by colour alone.
 */

import { useTranslation } from "react-i18next";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { SuccessBurst } from "../../components/ui/SuccessBurst";
import { dismissToast, useToasts } from "./resultsNotifications";
import styles from "./ResultsNotifications.module.css";

/**
 * Screens point `aria-describedby` here so a validation message raised as a
 * toast is still programmatically attached to the field that caused it.
 */
export const TOAST_REGION_ID = "results-toast-region";

export function ResultsToastHost(): JSX.Element {
  const { t } = useTranslation("results");
  const toasts = useToasts();

  return (
    <div
      id={TOAST_REGION_ID}
      className={styles.toastRegion}
      role="region"
      aria-live="polite"
      aria-label={t("results:notify.region_aria")}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.kind === "error" ? "alert" : "status"}
          className={[
            styles.toast,
            toast.kind === "error" ? styles.toastError : styles.toastSuccess,
          ].join(" ")}
        >
          {toast.kind === "error" ? (
            <AlertCircle
              className={[styles.toastIcon, styles.toastIconError].join(" ")}
              aria-hidden="true"
            />
          ) : toast.burst ? (
            <SuccessBurst active size="sm">
              <CheckCircle2
                className={[styles.toastIcon, styles.toastIconSuccess].join(" ")}
                aria-hidden="true"
              />
            </SuccessBurst>
          ) : (
            <CheckCircle2
              className={[styles.toastIcon, styles.toastIconSuccess].join(" ")}
              aria-hidden="true"
            />
          )}
          <span className={styles.toastBody}>{toast.message}</span>
          {toast.actionLabel && toast.onAction ? (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.();
                dismissToast(toast.id);
              }}
              className={styles.toastAction}
            >
              {toast.actionLabel}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label={t("results:notify.close_toast")}
            className={styles.toastClose}
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

export default ResultsToastHost;
