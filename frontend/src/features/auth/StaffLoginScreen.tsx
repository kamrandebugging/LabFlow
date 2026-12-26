import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";

import type { AuthService, AuthUser, LoginSuccessSession } from "./types";
import { defaultAuthService } from "./authService";
import { authFailureOf, type AuthFailure } from "./authErrors";
import { AuthControls } from "./AuthControls";
import { AuthShell } from "./AuthShell";
import { ForgotPasswordModal } from "./ForgotPasswordModal";
import { formatWait, useRetryCountdown } from "./useRetryCountdown";
import { prefersReducedMotion } from "../../lib/motion";
import styles from "./AuthForm.module.css";

/** Matches the slab's exit animation. */
const EXIT_MS = 450;

export interface StaffLoginScreenProps {
  tenantName?: string;
  city?: string;
  authService?: AuthService;
  onSuccess?: (session: LoginSuccessSession) => void;
  onTotpRequired?: (email: string) => void;
  /** An already-restored session must be surfaced, never silently resumed. */
  currentUser?: AuthUser | null;
  onContinue?: () => void;
  onLogInAsSomeoneElse?: () => void | Promise<void>;
}

export function StaffLoginScreen({
  tenantName,
  city,
  authService = defaultAuthService,
  onSuccess,
  onTotpRequired,
  currentUser,
  onContinue,
  onLogInAsSomeoneElse,
}: StaffLoginScreenProps): JSX.Element {
  const { t } = useTranslation(["auth", "common"]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [shake, setShake] = useState(false);
  const [exitSession, setExitSession] = useState<LoginSuccessSession | null>(
    null,
  );
  const [wait, startWait] = useRetryCountdown();
  const [forgotOpen, setForgotOpen] = useState(false);
  const [endedReason, setEndedReason] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const reason = new URLSearchParams(window.location.search).get("reason");
    return reason === "session_expired" || reason === "tenant_suspended"
      ? reason
      : null;
  });

  const activeName =
    currentUser?.name ||
    currentUser?.display_name ||
    currentUser?.email ||
    currentUser?.id;

  useEffect(() => {
    if (endedReason && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("reason");
      window.history.replaceState(
        window.history.state,
        document.title,
        url.pathname + (url.search ? url.search : ""),
      );
    }
  }, [endedReason]);

  useEffect(() => {
    if (!exitSession) return;
    const timer = window.setTimeout(
      () => onSuccess?.(exitSession),
      prefersReducedMotion() ? 0 : EXIT_MS,
    );
    return () => window.clearTimeout(timer);
    // The host's callback changes identity on every render; the timer must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exitSession]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!email || !password) return;

    setIsLoading(true);
    setFailure(null);
    setShake(false);

    try {
      const result = await authService.login({ email, password });
      if (result.totpRequired) {
        onTotpRequired?.(email.trim().toLowerCase());
        return;
      }
      // Login succeeds even with mandatory TOTP pending: TenantLayout's gate
      // blocks every other route and sends the user to enrol.
      if (result.session) setExitSession(result.session);
    } catch (error) {
      const next = authFailureOf(error);
      setFailure(next);
      setShake(true);
      if (next.kind === "locked" || next.kind === "rate_limited") {
        startWait(next.retryAfter);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const throttled =
    failure?.kind === "locked" || failure?.kind === "rate_limited";
  let errorText: string | null = null;
  if (failure?.kind === "unavailable") errorText = t("auth:errors.unavailable");
  else if (failure?.kind === "suspended") {
    errorText = t("common:errors.tenant_suspended");
  } else if (failure && !throttled) errorText = t("auth:errors.generic");
  else if (failure && wait > 0) {
    errorText = t(
      failure.kind === "locked"
        ? "auth:errors.locked"
        : "auth:errors.rate_limited",
      { time: formatWait(wait) },
    );
  }

  const labName = tenantName ?? "LabFlow";
  const busy = isLoading || exitSession !== null;

  return (
    <>
      <AuthShell
        labName={labName}
        eyebrow={city}
        controls={<AuthControls />}
        shake={shake}
        exiting={exitSession !== null}
      >
        <div>
          <p className={styles.eyebrow}>{t("auth:login.staff_sign_in")}</p>
          <h1 className={styles.title}>{t("auth:login.title")}</h1>
          <p className={styles.subtitle}>
            {tenantName
              ? t("auth:login.subtitle", { lab: tenantName })
              : t("auth:login.subtitle_no_lab")}
          </p>
        </div>

        {endedReason && (
          <div role="status" className={`${styles.banner} ${styles.notice}`}>
            <AlertCircle size={16} aria-hidden="true" />
            <span className={styles.bannerText}>
              {endedReason === "tenant_suspended"
                ? t("common:errors.tenant_suspended")
                : t("auth:login.session_expired")}
            </span>
            <button
              type="button"
              onClick={() => setEndedReason(null)}
              className={styles.dismiss}
              aria-label={t("auth:login.dismiss_session_expired")}
            >
              ✕
            </button>
          </div>
        )}

        {currentUser ? (
          <section
            role="status"
            aria-label={t("auth:login.session_active_aria")}
            className={styles.stack}
          >
            <div>
              <h2 className={styles.label}>
                {t("auth:login.session_active_title")}
              </h2>
              <p>
                {t("auth:login.session_active_message", {
                  name: activeName,
                  role: t(`common:role.${currentUser.role}`),
                })}
              </p>
              <p className={styles.subtitle}>
                {t("auth:login.session_active_hint")}
              </p>
            </div>
            <button
              type="button"
              onClick={onContinue}
              className={styles.primary}
            >
              <span>{t("auth:login.continue_session")}</span>
              <ArrowRight className={styles.rtlFlip} size={16} />
            </button>
            <button
              type="button"
              onClick={() => void onLogInAsSomeoneElse?.()}
              className={styles.secondary}
            >
              {t("auth:login.log_in_as_someone_else")}
            </button>
          </section>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className={styles.stack}>
            <div className={styles.field}>
              <label htmlFor="email" className={styles.label}>
                {t("auth:login.email")}
              </label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                required
                dir="ltr"
                placeholder={t("auth:login.email_placeholder")}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={styles.input}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="password" className={styles.label}>
                {t("auth:login.password")}
              </label>
              <div className={styles.passwordWrap}>
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  placeholder={t("auth:login.password_placeholder")}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={styles.input}
                />
                <button
                  type="button"
                  aria-label={t("auth:login.toggle_password")}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword(!showPassword)}
                  className={styles.eye}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className={`${styles.linkRow} ${styles.end}`}>
              <button
                type="button"
                className={styles.link}
                onClick={() => setForgotOpen(true)}
              >
                {t("auth:login.forgot")}
              </button>
            </div>

            <button
              type="submit"
              disabled={busy || wait > 0}
              className={styles.primary}
            >
              {busy ? (
                <>
                  <Loader2 className={styles.spin} size={16} />
                  <span>{t("auth:login.authenticating")}</span>
                </>
              ) : (
                <span>{t("auth:login.sign_in")}</span>
              )}
            </button>
          </form>
        )}

        {errorText && (
          <div role="alert" className={styles.banner}>
            <AlertCircle size={16} aria-hidden="true" />
            <span className={styles.bannerText}>{errorText}</span>
          </div>
        )}

        {!currentUser && (
          <p className={`${styles.divided} ${styles.center}`}>
            {t("auth:login.new_staff")}{" "}
            <a href="/enroll" className={styles.link}>
              {t("auth:login.use_code")}
            </a>{" "}
            {t("auth:login.from_owner")}
          </p>
        )}
      </AuthShell>

      {forgotOpen && (
        <ForgotPasswordModal
          tenantName={tenantName}
          slug={window.location.hostname.split(".")[0] ?? ""}
          email={email}
          onClose={() => setForgotOpen(false)}
        />
      )}
    </>
  );
}
