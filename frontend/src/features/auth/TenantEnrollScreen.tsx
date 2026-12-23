import { useEffect, useRef, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";

import enroll from "../enroll/EnrollScreen.module.css";
import { QrCard } from "../enroll/QrCard";
import { RecoveryCodes } from "../enroll/RecoveryCodes";
import { useNarrow } from "../enroll/useNarrow";
import { roleHome } from "./access";
import { AuthControls } from "./AuthControls";
import form from "./AuthForm.module.css";
import { AuthShell } from "./AuthShell";
import { useAuthStore } from "./authStore";
import { emptyOtp } from "./otp";
import { OtpCells } from "./OtpCells";
import { formatWait, useRetryCountdown } from "./useRetryCountdown";
import { useTenantInfo } from "./useTenantInfo";

/**
 * Mandatory two-step set-up for someone who is already signed in, at
 * /login/enroll: reached after an Owner or Manager's authenticator is reset.
 */
export function TenantEnrollScreen(): ReactElement {
  const { t } = useTranslation(["auth", "common"]);
  const navigate = useNavigate();
  const tenant = useTenantInfo();
  const narrow = useNarrow();
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const setSession = useAuthStore((state) => state.setSession);
  const logout = useAuthStore((state) => state.logout);

  const [totp, setTotp] = useState<{
    secret: string;
    otpauthUri: string;
  } | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [digits, setDigits] = useState<string[]>(emptyOtp);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  // A translation key, so the banner follows a language switch.
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [wait, startWait] = useRetryCountdown();
  const inFlight = useRef(false);

  const post = (path: string, body?: unknown): Promise<Response> =>
    fetch(`/api/v1/auth/totp/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      credentials: "include",
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  useEffect(() => {
    if (!accessToken) {
      navigate("/login", { replace: true });
      return;
    }

    let cancelled = false;
    post("enroll")
      .then((response) => {
        if (!response.ok) throw new Error("start_enrolment_failed");
        return response.json();
      })
      .then((data) => {
        if (!cancelled) {
          setTotp({ secret: data.secret, otpauthUri: data.otpauth_uri });
        }
      })
      .catch(() => {
        if (!cancelled) setError("auth:enroll.start_failed");
      });

    return () => {
      cancelled = true;
    };
    // Each run issues a new secret, so it follows the session only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, navigate]);

  const confirm = async (value: string): Promise<void> => {
    if (!accessToken || value.length !== digits.length || inFlight.current) {
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setShake(false);
    try {
      const response = await post("enroll/confirm", { code: value });
      if (response.ok) {
        const data = await response.json();
        setBackupCodes(data.backup_codes);
        if (user) setSession(accessToken, { ...user, totp_enabled: true });
        return;
      }
      setShake(true);
      if (response.status === 429) {
        startWait(Number(response.headers.get("Retry-After")) || 60);
      } else if (response.status >= 500) {
        setError("auth:join.unavailable");
      } else {
        setError("auth:join.totp_mismatch");
        setDigits(emptyOtp());
        setAttempt((count) => count + 1);
      }
    } catch {
      setShake(true);
      setError("auth:join.unavailable");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  // Set-up is mandatory, so the only way out is to end this session; going
  // back while signed in would only return here.
  const leave = async (): Promise<void> => {
    if (leaving) return;
    setLeaving(true);
    await logout();
    navigate("/login", { replace: true });
  };

  const email = user?.email ?? "";
  const step = backupCodes ? "recovery" : "totp";
  const blocked = busy || leaving || wait > 0;
  const startFailed = !totp && error !== null;
  const errorText =
    wait > 0
      ? t("auth:errors.rate_limited", { time: formatWait(wait) })
      : error
        ? t(error)
        : null;
  const qr = step === "totp" && totp ? <QrCard {...totp} /> : null;

  return (
    <AuthShell
      labName={tenant?.name ?? "LabFlow"}
      eyebrow={tenant?.city}
      controls={<AuthControls />}
      shake={shake}
      identity={
        qr && !narrow ? <div className={enroll.qrSide}>{qr}</div> : undefined
      }
    >
      <div>
        <p className={form.eyebrow}>{t(`auth:join.eyebrow_${step}`)}</p>
        <h1 className={form.title}>{t(`auth:join.title_${step}`)}</h1>
        <p className={form.subtitle}>{t(`auth:join.body_${step}`)}</p>
      </div>

      {errorText ? (
        <div role="alert" className={form.banner}>
          <AlertCircle size={16} aria-hidden="true" />
          <span className={form.bannerText}>{errorText}</span>
        </div>
      ) : null}

      {backupCodes ? (
        <RecoveryCodes
          codes={backupCodes}
          email={email}
          onContinue={() => navigate(roleHome(user?.role), { replace: true })}
        />
      ) : (
        <form
          className={form.stack}
          onSubmit={(event) => {
            event.preventDefault();
            void confirm(digits.join(""));
          }}
        >
          {email ? (
            <p className={enroll.doneRow}>
              <bdi dir="ltr">{email}</bdi>
            </p>
          ) : null}
          {narrow ? qr : null}
          {!totp && !error ? (
            <p className={enroll.hint}>{t("auth:enroll.preparing")}</p>
          ) : null}
          {startFailed ? (
            <button
              type="button"
              className={form.primary}
              onClick={() => void leave()}
              disabled={leaving}
            >
              {t("auth:totp.sign_in_again")}
            </button>
          ) : (
            <>
              <OtpCells
                label={t("auth:join.totp_label")}
                value={digits}
                onChange={setDigits}
                onComplete={(value) => void confirm(value)}
                disabled={blocked || !totp}
                focusKey={attempt}
              />
              <button
                type="submit"
                className={form.primary}
                disabled={blocked || !totp || digits.some((digit) => !digit)}
              >
                {busy ? (
                  <Loader2 className={form.spin} size={16} />
                ) : (
                  t("auth:join.totp_confirm")
                )}
              </button>
              <div className={form.linkRow}>
                <button
                  type="button"
                  className={form.link}
                  onClick={() => void leave()}
                  disabled={busy || leaving}
                >
                  <ArrowLeft
                    size={13}
                    aria-hidden="true"
                    className={form.rtlFlip}
                  />
                  {t("auth:enroll.sign_out")}
                </button>
              </div>
            </>
          )}
        </form>
      )}
    </AuthShell>
  );
}
