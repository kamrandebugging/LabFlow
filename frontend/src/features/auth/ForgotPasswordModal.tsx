import { useEffect, useMemo, useState } from "react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";

import { requestResetLink } from "./passwordReset";
import styles from "./ForgotPasswordModal.module.css";

export interface ForgotPasswordModalProps {
  tenantName?: string;
  slug: string;
  /** Email typed on the login form (never hardcoded). */
  email: string;
  onClose: () => void;
}

const SUPPORT_NAME = "Muhammad Kamran";
const SUPPORT_EMAIL = "kamrandebugging@gmail.com";
const SUPPORT_WHATSAPP_DISPLAY = "+92 320 6744652";
const SUPPORT_WHATSAPP_NUMBER = "923206744652";

/**
 * Forgot-password chooser. Staff can have a reset link emailed to them; the
 * card never reveals whether an account exists.
 */
export function ForgotPasswordModal({
  tenantName,
  slug,
  email,
  onClose,
}: ForgotPasswordModalProps): ReactElement {
  const { t } = useTranslation(["auth", "common"]);
  const [view, setView] = useState<"chooser" | "owner" | "staff">("chooser");
  const [copied, setCopied] = useState(false);
  const [requestEmail, setRequestEmail] = useState(email);
  const [request, setRequest] = useState<
    "idle" | "sending" | "sent" | "failed"
  >("idle");

  const sendLink = async (): Promise<void> => {
    setRequest("sending");
    const reached = await requestResetLink(requestEmail.trim());
    setRequest(reached ? "sent" : "failed");
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const labName = tenantName?.trim() || "—";
  const loginEmail = email.trim() || "—";

  const whatsappHref = useMemo(() => {
    const message = [
      "LabFlow owner password reset request",
      `Lab name: ${labName}`,
      `Lab code (subdomain): ${slug}`,
      `Owner login email: ${loginEmail}`,
    ].join("\n");
    return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  }, [labName, loginEmail, slug]);

  const copyEmail = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={styles.overlay} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="forgot-password-title"
        className={styles.card}
      >
        <header className={styles.header}>
          <h2 id="forgot-password-title" className={styles.title}>
            {t("auth:forgot.title")}
          </h2>
          <button
            type="button"
            className={styles.close}
            onClick={onClose}
            aria-label={t("common:actions.close")}
          >
            ✕
          </button>
        </header>

        {view === "chooser" && (
          <>
            <p className={styles.body}>{t("auth:forgot.who")}</p>
            <div className={styles.choices}>
              <button
                type="button"
                className={styles.primary}
                onClick={() => setView("owner")}
              >
                {t("auth:forgot.i_am_owner")}
              </button>
              <button
                type="button"
                className={styles.ghost}
                onClick={() => setView("staff")}
              >
                {t("auth:forgot.i_am_staff")}
              </button>
            </div>
          </>
        )}

        {view === "owner" && (
          <>
            <h3 className={styles.subtitle}>
              {t("auth:forgot.support_title")}
            </h3>
            <p className={styles.supportName}>
              <bdi>{SUPPORT_NAME}</bdi> — {t("auth:forgot.platform_owner")}
            </p>

            <div className={styles.contactRow}>
              <div>
                <p className={styles.label}>{t("auth:forgot.email")}</p>
                <p className={styles.value} dir="ltr">
                  {SUPPORT_EMAIL}
                </p>
              </div>
              <button
                type="button"
                className={styles.ghostSmall}
                onClick={() => void copyEmail()}
              >
                {copied ? t("auth:forgot.copied") : t("auth:forgot.copy")}
              </button>
            </div>

            <div className={styles.contactRow}>
              <div>
                <p className={styles.label}>{t("auth:forgot.whatsapp")}</p>
                <p className={styles.value} dir="ltr">
                  {SUPPORT_WHATSAPP_DISPLAY}
                </p>
              </div>
              <a
                className={styles.primarySmall}
                href={whatsappHref}
                target="_blank"
                rel="noreferrer noopener"
              >
                {t("auth:forgot.chat")}
              </a>
            </div>

            <p className={styles.hint}>{t("auth:forgot.please_send")}</p>
            <p className={styles.dynamic}>
              {t("auth:forgot.details_lab")}: <bdi>{labName}</bdi> ·{" "}
              {t("auth:forgot.details_code")}: <bdi dir="ltr">{slug}</bdi> ·{" "}
              {t("auth:forgot.email")}: <bdi dir="ltr">{loginEmail}</bdi>
            </p>
            <button
              type="button"
              className={styles.back}
              onClick={() => setView("chooser")}
            >
              {t("auth:forgot.back")}
            </button>
          </>
        )}

        {view === "staff" && (
          <>
            {request === "sent" ? (
              <p className={styles.success} role="status">
                {t("auth:forgot.link_sent")}
              </p>
            ) : (
              <form
                className={styles.requestForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendLink();
                }}
              >
                <p className={styles.body}>{t("auth:forgot.link_body")}</p>
                <label className={styles.label} htmlFor="forgot-email">
                  {t("auth:login.email")}
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  required
                  dir="ltr"
                  autoComplete="username"
                  value={requestEmail}
                  onChange={(event) => setRequestEmail(event.target.value)}
                  className={styles.input}
                />
                {request === "failed" && (
                  <p className={styles.failed} role="alert">
                    {t("auth:forgot.link_failed")}
                  </p>
                )}
                <button
                  type="submit"
                  className={styles.primary}
                  disabled={request === "sending"}
                >
                  {t("auth:forgot.send_link")}
                </button>
              </form>
            )}
            <p className={styles.body}>{t("auth:forgot.staff_body")}</p>
            <a href="/enroll" className={styles.ghost}>
              {t("auth:forgot.enter_code")}
            </a>
            <button
              type="button"
              className={styles.back}
              onClick={() => setView("chooser")}
            >
              {t("auth:forgot.back")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
