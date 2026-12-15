import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
} from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  UserPlus,
} from "lucide-react";

import { AuthControls } from "../auth/AuthControls";
import { AuthShell, IdentityChip } from "../auth/AuthShell";
import { OtpCells } from "../auth/OtpCells";
import { emptyOtp } from "../auth/otp";
import { useTenantInfo } from "../auth/useTenantInfo";
import { formatWait, useRetryCountdown } from "../auth/useRetryCountdown";
import { initialsFrom } from "../../lib/initials";
import form from "../auth/AuthForm.module.css";
import styles from "./EnrollScreen.module.css";
import { captureEnrollLink, takeEnrollLink } from "./enrollLink";
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  formatSetupCode,
  isCompleteSetupCode,
  passwordMatchesEmail,
} from "./enrollRules";
import {
  EnrollError,
  enrollService,
  type EnrollService,
  type EnrollmentSessionInfo,
} from "./enrollService";
import { QrCard } from "./QrCard";
import { StepTrack } from "./StepTrack";
import type { EnrollStep } from "./steps";
import { useNarrow } from "./useNarrow";

export interface EnrollScreenProps {
  service?: EnrollService;
  /** A full page load, so the sign-in screen starts from a clean state. */
  onGoToSignIn?: () => void;
}

/** Server password rules that have their own sentence. */
const PASSWORD_CODES = [
  "password_too_short",
  "password_too_long",
  "password_matches_email",
  "password_too_common",
  "password_breached",
];

const goToLogin = (): void => window.location.assign("/login");

export function EnrollScreen({
  service = enrollService,
  onGoToSignIn = goToLogin,
}: EnrollScreenProps): ReactElement {
  const { t } = useTranslation(["auth", "common"]);
  const tenant = useTenantInfo();
  const narrow = useNarrow();

  const [step, setStep] = useState<EnrollStep>("code");
  const [session, setSession] = useState<EnrollmentSessionInfo | null>(null);
  const [email, setEmail] = useState("");
  const [viaLink, setViaLink] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [totp, setTotp] = useState<{
    secret: string;
    otpauthUri: string;
  } | null>(null);
  const [digits, setDigits] = useState<string[]>(emptyOtp);
  const [attempt, setAttempt] = useState(0);
  const [mustUseTotp, setMustUseTotp] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  // A translation key, so the banner follows a language switch.
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [wait, startWait] = useRetryCountdown();
  const inFlight = useRef(false);

  const restart = useCallback((message: string | null) => {
    setStep("code");
    setSession(null);
    setViaLink(false);
    setCode("");
    setPassword("");
    setRepeat("");
    setTotp(null);
    setDigits(emptyOtp());
    setRecoveryCodes([]);
    setSaved(false);
    setMustUseTotp(false);
    setError(message);
  }, []);

  /** One request at a time, with the shared failure handling. */
  const run = async (
    action: () => Promise<void>,
    onError?: (failure: EnrollError) => boolean,
  ): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setShake(false);
    try {
      await action();
    } catch (failure) {
      setShake(true);
      if (!(failure instanceof EnrollError) || failure.status >= 500) {
        setError("auth:join.unavailable");
      } else if (failure.status === 429) {
        startWait(failure.retryAfter || 60);
      } else if (!onError?.(failure)) {
        // The session ran out, or the code or link stopped being valid.
        restart("auth:join.session_ended");
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  // An emailed link skips the code step. The same tab can receive a second
  // link without reloading, so the address is watched as well.
  const openLink = useRef<() => void>(() => undefined);
  openLink.current = () => {
    captureEnrollLink();
    const token = takeEnrollLink();
    if (!token) return;
    restart(null);
    setViaLink(true);
    setEmail("");
    void run(
      async () => {
        setSession(await service.redeemLink(token));
        setStep("password");
      },
      () => {
        restart("auth:join.link_invalid");
        return true;
      },
    );
  };
  useEffect(() => {
    const open = (): void => openLink.current();
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  const redeem = (event: FormEvent): void => {
    event.preventDefault();
    void run(
      async () => {
        setSession(await service.redeemCode(email.trim(), code));
        setStep("password");
      },
      () => {
        setError("auth:join.code_invalid");
        return true;
      },
    );
  };

  const finish = async (active: EnrollmentSessionInfo): Promise<void> => {
    await service.complete(active);
    setStep("done");
  };

  const passwordLongEnough =
    password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX;
  const matchesEmail = passwordMatchesEmail(password, email);
  const passwordReady =
    passwordLongEnough && !matchesEmail && password === repeat;

  const savePassword = (event: FormEvent): void => {
    event.preventDefault();
    if (!session || !passwordReady) return;
    void run(
      async () => {
        await service.setPassword(session, password);
        if (!session.needsTotp) {
          await finish(session);
          return;
        }
        setTotp(await service.startTotp(session));
        setStep("totp");
      },
      (failure) => {
        if (!PASSWORD_CODES.includes(failure.code)) return false;
        setError(`auth:join.${failure.code}`);
        return true;
      },
    );
  };

  const confirm = (value: string): void => {
    if (!session || value.length !== digits.length) return;
    void run(
      async () => {
        setRecoveryCodes(await service.confirmTotp(session, value));
        setStep("recovery");
      },
      (failure) => {
        if (failure.code !== "invalid_code") return false;
        setError("auth:join.totp_mismatch");
        setDigits(emptyOtp());
        setAttempt((count) => count + 1);
        return true;
      },
    );
  };

  // Only the server knows the role, so it is asked: it refuses to complete an
  // account that must have two-step verification, without using the code up.
  const skip = (): void => {
    if (!session) return;
    void run(
      () => finish(session),
      (failure) => {
        if (failure.code !== "totp_required") return false;
        setMustUseTotp(true);
        setError("auth:join.totp_mandatory");
        return true;
      },
    );
  };

  const complete = (event: FormEvent): void => {
    event.preventDefault();
    if (session && saved) void run(() => finish(session));
  };

  const copyCodes = (): void => {
    void navigator.clipboard
      ?.writeText(recoveryCodes.join("\n"))
      .then(() => setCopied(true));
  };

  const downloadCodes = (): void => {
    const url = URL.createObjectURL(
      new Blob([`${recoveryCodes.join("\n")}\n`], { type: "text/plain" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "labflow-recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  const labName = tenant?.name ?? "LabFlow";
  const blocked = busy || wait > 0;
  const errorText =
    wait > 0
      ? t("auth:errors.rate_limited", { time: formatWait(wait) })
      : error
        ? t(error)
        : null;
  const spinner = <Loader2 className={form.spin} size={16} />;
  const qr = step === "totp" && totp ? <QrCard {...totp} /> : null;
  const named = step !== "code" && email !== "";

  return (
    <AuthShell
      labName={labName}
      eyebrow={
        qr ? t("auth:join.step_of", { step: 3, total: 5 }) : tenant?.city
      }
      controls={<AuthControls />}
      shake={shake}
      identity={
        qr && !narrow ? (
          <div className={styles.qrSide}>
            {qr}
            <p className={styles.qrNext}>{t("auth:join.qr_next")}</p>
          </div>
        ) : undefined
      }
      identityExtra={
        <IdentityChip
          mark={
            named ? (
              initialsFrom(email.split("@")[0]?.replace(/[._+-]+/g, " ") ?? "")
            ) : (
              <UserPlus size={18} />
            )
          }
          title={named ? email : t("auth:join.chip_title")}
          detail={viaLink ? t("auth:join.chip_link") : t("auth:join.chip_code")}
        />
      }
    >
      <StepTrack step={step} />

      {step === "done" ? (
        <div className={styles.done}>
          <span className={styles.doneMark} aria-hidden="true">
            <Check size={28} />
          </span>
          <h1 className={form.title}>{t("auth:join.done_title")}</h1>
          <p className={form.subtitle}>
            {t("auth:join.done_body", { lab: labName })}
          </p>
          {email ? (
            <p className={styles.doneRow}>
              <bdi dir="ltr">{email}</bdi>
              <span className={styles.doneStatus}>
                {t("auth:join.enrolled")}
              </span>
            </p>
          ) : null}
          <button type="button" className={form.primary} onClick={onGoToSignIn}>
            {t("auth:join.go_sign_in")}
          </button>
        </div>
      ) : (
        <div>
          <p className={form.eyebrow}>{t(`auth:join.eyebrow_${step}`)}</p>
          <h1 className={form.title}>{t(`auth:join.title_${step}`)}</h1>
          <p className={form.subtitle}>{t(`auth:join.body_${step}`)}</p>
        </div>
      )}

      {errorText ? (
        <div role="alert" className={form.banner}>
          <AlertCircle size={16} aria-hidden="true" />
          <span className={form.bannerText}>{errorText}</span>
        </div>
      ) : null}

      {step === "code" && (
        <form className={form.stack} onSubmit={redeem}>
          <div className={form.field}>
            <label htmlFor="enroll-email" className={form.label}>
              {t("auth:join.email")}
            </label>
            <input
              id="enroll-email"
              type="email"
              required
              dir="ltr"
              autoComplete="off"
              placeholder={t("auth:login.email_placeholder")}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={form.input}
              autoFocus
            />
          </div>
          <div className={form.field}>
            <label htmlFor="enroll-code" className={form.label}>
              {t("auth:join.code")}
            </label>
            <input
              id="enroll-code"
              type="text"
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="characters"
              placeholder="XXXXX-XXXXX"
              value={code}
              onChange={(event) => setCode(formatSetupCode(event.target.value))}
              className={`${form.input} ${styles.codeInput}`}
            />
            <p className={styles.hint}>{t("auth:join.code_hint")}</p>
          </div>
          <button
            type="submit"
            className={form.primary}
            disabled={blocked || !email || !isCompleteSetupCode(code)}
          >
            {busy ? spinner : t("common:actions.continue")}
          </button>
          <button
            type="button"
            className={`${form.link} ${form.center}`}
            onClick={onGoToSignIn}
          >
            <ArrowLeft size={13} aria-hidden="true" className={form.rtlFlip} />
            {t("auth:totp.back_to_sign_in")}
          </button>
        </form>
      )}

      {step === "password" && (
        <form className={form.stack} onSubmit={savePassword}>
          <div className={form.field}>
            <label htmlFor="enroll-password" className={form.label}>
              {t("auth:join.new_password")}
            </label>
            <div className={form.passwordWrap}>
              <input
                id="enroll-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                maxLength={PASSWORD_MAX}
                placeholder={t("auth:join.password_placeholder", {
                  min: PASSWORD_MIN,
                })}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={form.input}
                autoFocus
              />
              <button
                type="button"
                className={form.eye}
                aria-label={t("auth:login.toggle_password")}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((on) => !on)}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {/* Length only: the server has the final say on strength. */}
            <div className={styles.meter} aria-hidden="true">
              {[1, 2, 3, 4].map((quarter) => (
                <span
                  key={quarter}
                  className={
                    password.length >= (PASSWORD_MIN / 4) * quarter
                      ? styles.meterOn
                      : ""
                  }
                />
              ))}
            </div>
            <ul className={styles.rules}>
              <li data-met={passwordLongEnough}>
                {t("auth:join.rule_length", { min: PASSWORD_MIN })}
              </li>
              {email ? (
                <li data-met={password !== "" && !matchesEmail}>
                  {t("auth:join.rule_email")}
                </li>
              ) : null}
              <li>{t("auth:join.rule_common")}</li>
            </ul>
          </div>
          <div className={form.field}>
            <label htmlFor="enroll-repeat" className={form.label}>
              {t("auth:join.repeat_password")}
            </label>
            <input
              id="enroll-repeat"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              maxLength={PASSWORD_MAX}
              placeholder={t("auth:join.repeat_placeholder")}
              value={repeat}
              onChange={(event) => setRepeat(event.target.value)}
              className={form.input}
              aria-invalid={repeat !== "" && repeat !== password}
            />
            {repeat !== "" && repeat !== password ? (
              <p className={styles.mismatch}>{t("auth:join.mismatch")}</p>
            ) : null}
          </div>
          <button
            type="submit"
            className={form.primary}
            disabled={blocked || !passwordReady}
          >
            {busy ? spinner : t("common:actions.continue")}
          </button>
        </form>
      )}

      {step === "totp" && (
        <form
          className={form.stack}
          onSubmit={(event) => {
            event.preventDefault();
            confirm(digits.join(""));
          }}
        >
          {narrow ? qr : null}
          <OtpCells
            label={t("auth:join.totp_label")}
            value={digits}
            onChange={setDigits}
            onComplete={confirm}
            disabled={blocked}
            focusKey={attempt}
          />
          <button
            type="submit"
            className={form.primary}
            disabled={blocked || digits.some((digit) => !digit)}
          >
            {busy ? spinner : t("auth:join.totp_confirm")}
          </button>
          {mustUseTotp || session?.totpMandatory ? null : (
            <div className={styles.skip}>
              <button
                type="button"
                className={form.link}
                onClick={skip}
                disabled={blocked}
              >
                {t("auth:join.skip")}
              </button>
              <p className={styles.hint}>{t("auth:join.skip_note")}</p>
            </div>
          )}
        </form>
      )}

      {step === "recovery" && (
        <form className={form.stack} onSubmit={complete}>
          <div className={styles.document}>
            <p className={styles.documentTitle}>
              {t("auth:join.codes_heading")}
              {email ? (
                <>
                  {" · "}
                  <bdi dir="ltr">{email}</bdi>
                </>
              ) : null}
            </p>
            <ul className={styles.codes} dir="ltr">
              {recoveryCodes.map((recoveryCode) => (
                <li key={recoveryCode}>{recoveryCode}</li>
              ))}
            </ul>
          </div>
          <div className={styles.codeActions}>
            <button
              type="button"
              className={form.secondary}
              onClick={copyCodes}
            >
              {copied ? (
                <Check size={15} aria-hidden="true" />
              ) : (
                <Copy size={15} aria-hidden="true" />
              )}
              {copied ? t("common:toast.copied") : t("auth:join.copy_codes")}
            </button>
            <button
              type="button"
              className={form.secondary}
              onClick={downloadCodes}
            >
              <Download size={15} aria-hidden="true" />
              {t("auth:join.download_codes")}
            </button>
          </div>
          <label className={styles.confirmSaved}>
            <input
              type="checkbox"
              checked={saved}
              onChange={(event) => setSaved(event.target.checked)}
            />
            <span>{t("auth:join.saved_confirm")}</span>
          </label>
          <button
            type="submit"
            className={form.primary}
            disabled={blocked || !saved}
          >
            {busy ? spinner : t("common:actions.continue")}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
