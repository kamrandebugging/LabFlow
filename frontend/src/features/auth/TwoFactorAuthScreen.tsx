import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

import type { AuthService, LoginSuccessSession } from "./types";
import { defaultAuthService } from "./authService";
import { authFailureOf, type AuthFailure } from "./authErrors";
import { AuthControls } from "./AuthControls";
import { AuthShell, IdentityChip } from "./AuthShell";
import { OtpCells } from "./OtpCells";
import { emptyOtp } from "./otp";
import { formatWait, useRetryCountdown } from "./useRetryCountdown";
import { initialsFrom } from "../../lib/initials";
import { prefersReducedMotion } from "../../lib/motion";
import styles from "./AuthForm.module.css";

const EXIT_MS = 450;

export interface TwoFactorAuthScreenProps {
  email?: string;
  tenantName?: string;
  city?: string;
  authService?: AuthService;
  onSuccess?: (session: LoginSuccessSession) => void;
  onBack?: () => void;
}

export function TwoFactorAuthScreen({
  email,
  tenantName,
  city,
  authService = defaultAuthService,
  onSuccess,
  onBack,
}: TwoFactorAuthScreenProps): JSX.Element {
  const { t } = useTranslation(["auth", "common"]);
  const [digits, setDigits] = useState<string[]>(emptyOtp);
  const [recovery, setRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [shake, setShake] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [exitSession, setExitSession] = useState<LoginSuccessSession | null>(
    null,
  );
  const [wait, startWait] = useRetryCountdown();
  const inFlight = useRef(false);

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

  const verify = async (code: string, isBackupCode: boolean): Promise<void> => {
    // Auto-submit and the button can both fire for one code.
    if (inFlight.current || wait > 0 || exitSession) return;
    inFlight.current = true;
    setVerifying(true);
    setFailure(null);
    setShake(false);
    try {
      setExitSession(await authService.verifyTotp({ code, isBackupCode }));
    } catch (error) {
      const next = authFailureOf(error);
      setFailure(next);
      setShake(true);
      setDigits(emptyOtp());
      setRecoveryCode("");
      setAttempt((count) => count + 1);
      if (next.kind === "locked" || next.kind === "rate_limited") {
        startWait(next.retryAfter);
      }
    } finally {
      inFlight.current = false;
      setVerifying(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const code = recovery ? recoveryCode.trim() : digits.join("");
    if (recovery ? !code : code.length !== digits.length) return;
    void verify(code, recovery);
  };

  const switchMode = (): void => {
    setRecovery((on) => !on);
    setDigits(emptyOtp());
    setRecoveryCode("");
    setFailure(null);
    setShake(false);
  };

  const throttled =
    failure?.kind === "locked" || failure?.kind === "rate_limited";
  let errorText: string | null = null;
  if (failure?.kind === "unavailable") errorText = t("auth:errors.unavailable");
  else if (failure?.kind === "suspended") {
    errorText = t("common:errors.tenant_suspended");
  } else if (failure?.kind === "challenge_expired") {
    errorText = t("auth:errors.challenge_expired");
  } else if (failure && !throttled) errorText = t("auth:errors.wrong_code");
  else if (failure && wait > 0) {
    errorText = t("auth:errors.rate_limited", { time: formatWait(wait) });
  }

  const expired = failure?.kind === "challenge_expired";
  const busy = verifying || exitSession !== null;

  return (
    <AuthShell
      labName={tenantName ?? "LabFlow"}
      eyebrow={city}
      controls={<AuthControls />}
      shake={shake}
      exiting={exitSession !== null}
      identityExtra={
        email ? (
          <IdentityChip
            mark={initialsFrom(
              email.split("@")[0]?.replace(/[._-]+/g, " ") ?? "",
            )}
            title={email}
            detail={t("auth:totp.password_verified")}
          />
        ) : null
      }
    >
      <div>
        <p className={styles.eyebrow}>{t("auth:totp.title")}</p>
        <h1 className={styles.title}>{t("auth:totp.heading")}</h1>
        <p className={styles.subtitle}>
          {recovery
            ? t("auth:totp.recovery_guidance")
            : t("auth:totp.guidance")}
        </p>
      </div>

      {errorText && (
        <div role="alert" className={styles.banner}>
          <AlertCircle size={16} aria-hidden="true" />
          <span className={styles.bannerText}>{errorText}</span>
        </div>
      )}

      <form onSubmit={submit} className={styles.stack}>
        {recovery ? (
          <div className={styles.field}>
            <label htmlFor="recovery-code" className={styles.label}>
              {t("auth:totp.backup_code")}
            </label>
            <input
              id="recovery-code"
              type="text"
              value={recoveryCode}
              onChange={(event) => setRecoveryCode(event.target.value)}
              className={styles.input}
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
          </div>
        ) : (
          <OtpCells
            label={t("auth:totp.code_label")}
            value={digits}
            onChange={setDigits}
            onComplete={(code) => void verify(code, false)}
            disabled={busy || expired || wait > 0}
            focusKey={attempt}
          />
        )}

        {expired ? (
          <button type="button" className={styles.primary} onClick={onBack}>
            {t("auth:totp.sign_in_again")}
          </button>
        ) : (
          <button
            type="submit"
            className={styles.primary}
            disabled={busy || wait > 0}
          >
            {busy ? (
              <>
                <Loader2 className={styles.spin} size={16} />
                <span>{t("auth:totp.verifying")}</span>
              </>
            ) : (
              <span>{t("auth:totp.verify")}</span>
            )}
          </button>
        )}

        <div className={styles.linkRow}>
          <button type="button" className={styles.link} onClick={onBack}>
            <ArrowLeft
              size={13}
              aria-hidden="true"
              className={styles.rtlFlip}
            />
            {t("auth:totp.back_to_sign_in")}
          </button>
          <button type="button" className={styles.link} onClick={switchMode}>
            {recovery
              ? t("auth:totp.use_authenticator")
              : t("auth:totp.use_backup")}
          </button>
        </div>
      </form>
    </AuthShell>
  );
}
