import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Check, Eye, EyeOff, Loader2 } from "lucide-react";

import {
  PASSWORD_CODES,
  PASSWORD_MAX,
  PASSWORD_MIN,
} from "../enroll/enrollRules";
import enroll from "../enroll/EnrollScreen.module.css";
import { AuthControls } from "./AuthControls";
import { AuthShell } from "./AuthShell";
import form from "./AuthForm.module.css";
import { confirmReset } from "./passwordReset";
import {
  captureResetLink,
  forgetResetToken,
  readResetToken,
} from "./resetLink";
import { useTenantInfo } from "./useTenantInfo";
import { formatWait, useRetryCountdown } from "./useRetryCountdown";

export interface ResetPasswordScreenProps {
  /** A full page load, so the sign-in screen starts from a clean state. */
  onGoToSignIn?: () => void;
}

const goToLogin = (): void => window.location.assign("/login");

const tokenFromLink = (): string | null => {
  captureResetLink();
  return readResetToken();
};

export function ResetPasswordScreen({
  onGoToSignIn = goToLogin,
}: ResetPasswordScreenProps): ReactElement {
  const { t } = useTranslation(["auth", "common"]);
  const tenant = useTenantInfo();
  const [token, setToken] = useState(tokenFromLink);
  const [done, setDone] = useState(false);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  // A translation key, so the banner follows a language switch.
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [wait, startWait] = useRetryCountdown();

  // The same tab can receive a second link without reloading.
  useEffect(() => {
    const open = (): void => {
      const next = tokenFromLink();
      if (!next) return;
      setToken(next);
      setDone(false);
      setPassword("");
      setRepeat("");
      setError(null);
    };
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  const longEnough =
    password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX;
  const ready = longEnough && password === repeat;

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!token || !ready || busy) return;
    setBusy(true);
    setError(null);
    setShake(false);
    const outcome = await confirmReset(token, password);
    setBusy(false);
    if (outcome.kind === "done" || outcome.kind === "invalid") {
      forgetResetToken();
      setPassword("");
      setRepeat("");
      if (outcome.kind === "done") setDone(true);
      else setToken(null);
      return;
    }
    setShake(true);
    if (outcome.kind === "throttled") {
      startWait(outcome.retryAfter);
    } else if (
      outcome.kind === "password" &&
      PASSWORD_CODES.includes(outcome.code)
    ) {
      setError(`auth:join.${outcome.code}`);
    } else {
      setError("auth:join.unavailable");
    }
  };

  const errorText =
    wait > 0
      ? t("auth:errors.rate_limited", { time: formatWait(wait) })
      : error
        ? t(error)
        : null;
  const view = done ? "done" : token ? "form" : "invalid";

  return (
    <AuthShell
      labName={tenant?.name ?? "LabFlow"}
      eyebrow={tenant?.city}
      controls={<AuthControls />}
      shake={shake}
    >
      {view === "done" ? (
        <div className={enroll.done}>
          <span className={enroll.doneMark} aria-hidden="true">
            <Check size={28} />
          </span>
          <h1 className={form.title}>{t("auth:reset.done_title")}</h1>
          <p className={form.subtitle}>{t("auth:reset.done_body")}</p>
        </div>
      ) : (
        <div>
          <p className={form.eyebrow}>{t("auth:reset.eyebrow")}</p>
          <h1 className={form.title}>{t(`auth:reset.${view}_title`)}</h1>
          <p className={form.subtitle}>{t(`auth:reset.${view}_body`)}</p>
        </div>
      )}

      {view === "form" && errorText ? (
        <div role="alert" className={form.banner}>
          <AlertCircle size={16} aria-hidden="true" />
          <span className={form.bannerText}>{errorText}</span>
        </div>
      ) : null}

      {view === "form" ? (
        <form className={form.stack} onSubmit={(e) => void submit(e)}>
          <div className={form.field}>
            <label htmlFor="reset-password" className={form.label}>
              {t("auth:join.new_password")}
            </label>
            <div className={form.passwordWrap}>
              <input
                id="reset-password"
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
            <ul className={enroll.rules}>
              <li data-met={longEnough}>
                {t("auth:join.rule_length", { min: PASSWORD_MIN })}
              </li>
              <li>{t("auth:join.rule_common")}</li>
            </ul>
          </div>
          <div className={form.field}>
            <label htmlFor="reset-repeat" className={form.label}>
              {t("auth:join.repeat_password")}
            </label>
            <input
              id="reset-repeat"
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
              <p className={enroll.mismatch}>{t("auth:join.mismatch")}</p>
            ) : null}
          </div>
          <button
            type="submit"
            className={form.primary}
            disabled={busy || wait > 0 || !ready}
          >
            {busy ? (
              <Loader2 className={form.spin} size={16} />
            ) : (
              t("auth:reset.save")
            )}
          </button>
        </form>
      ) : (
        <button
          type="button"
          className={`${form.primary} ${form.action}`}
          onClick={onGoToSignIn}
        >
          {t("auth:join.go_sign_in")}
        </button>
      )}
    </AuthShell>
  );
}
