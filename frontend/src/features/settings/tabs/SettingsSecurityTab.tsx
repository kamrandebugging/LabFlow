/**
 * Settings > Security (locked design 1.7 — merged from the deleted
 * Account & Security page).
 *
 * D1 fixed: the posture ring shows a REAL computed count of real checks
 * (personal password + 2FA), driven by the session flags the backend already
 * returns (`must_change_password`, `totp_enabled`). The header line and the
 * card render the interpolated number — the old locale keys used {{done}}
 * while the code passed {completed}, which is the leak that shipped the
 * literal text; both locale placeholders and call sites now agree.
 *
 * D2 fixed: the temporary-password warning appears ONCE, as the amber
 * banner below, with a "Change it now" action that focuses the Change
 * Password form. The duplicated warning pills are gone — 2FA status lives
 * in its own section.
 */

import React, { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Check, Copy } from "lucide-react";
import { useAuthStore } from "../../auth/authStore";
import { messageForError } from "../../../lib/errors";
import { accountService, AccountApiError } from "../accountService";
import { pushSuccessToast } from "../../results/resultsNotifications";
import styles from "../TenantSettingsScreen.module.css";

const MIN_PASSWORD_LENGTH = 12; // mirrors backend/apps/accounts/password_policy.py

type TotpStage = "off" | "enrolling" | "backup" | "on";

export const SettingsSecurityTab: React.FC = () => {
  const { t } = useTranslation(["settings", "common", "auth"]);
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);

  // D1: real checks, computed — never a template placeholder.
  const [totpEnabled, setTotpEnabled] = useState<boolean>(
    Boolean(user?.totp_enabled),
  );
  const [isTemporary, setIsTemporary] = useState<boolean>(
    Boolean(user?.must_change_password),
  );
  const doneChecks = (isTemporary ? 0 : 1) + (totpEnabled ? 1 : 0);
  const totalChecks = 2;

  const passwordRef = useRef<HTMLInputElement | null>(null);

  /* ----------------------------- change password */
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  const focusPassword = (): void => {
    passwordRef.current?.scrollIntoView({ block: "center" });
    passwordRef.current?.focus();
  };

  const handleChangePassword = async (): Promise<void> => {
    setPwError(null);
    if (newPw.length < MIN_PASSWORD_LENGTH) {
      setPwError(t("settings:account.error_short"));
      return;
    }
    if (newPw !== confirmPw) {
      setPwError(t("settings:account.error_mismatch"));
      return;
    }
    setPwSaving(true);
    try {
      await accountService.changePassword(currentPw, newPw);
      setIsTemporary(false);
      if (user && accessToken) {
        useAuthStore.getState().setSession(accessToken, {
          ...user,
          must_change_password: false,
        });
      }
      setCurrentPw("");
      setNewPw("");
      setConfirmPw("");
      pushSuccessToast(t("settings:account.password_changed"));
    } catch (err: unknown) {
      setPwError(
        err instanceof AccountApiError
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:account.password_failed"),
      );
    } finally {
      setPwSaving(false);
    }
  };

  /* ----------------------------- 2FA (existing TOTP flow) */
  const [stage, setStage] = useState<TotpStage>(totpEnabled ? "on" : "off");
  const [enrol, setEnrol] = useState<{
    secret: string;
    otpauth_uri: string;
    qr_png_base64: string;
  } | null>(null);
  const [code, setCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [totpError, setTotpError] = useState<string | null>(null);
  const [totpBusy, setTotpBusy] = useState(false);
  const [disablePw, setDisablePw] = useState("");
  const [showSecret, setShowSecret] = useState(false);

  const startEnrol = async (): Promise<void> => {
    setTotpError(null);
    setTotpBusy(true);
    try {
      const res = await accountService.startTotpEnroll();
      setEnrol(res);
      setStage("enrolling");
    } catch (err: unknown) {
      setTotpError(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setTotpBusy(false);
    }
  };

  const confirmEnrol = async (): Promise<void> => {
    setTotpError(null);
    setTotpBusy(true);
    try {
      const res = await accountService.confirmTotpEnroll(code);
      setBackupCodes(res.backup_codes ?? []);
      setStage("backup");
    } catch (err: unknown) {
      setTotpError(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setTotpBusy(false);
    }
  };

  const finishEnrol = (): void => {
    setTotpEnabled(true);
    if (user && accessToken) {
      useAuthStore.getState().setSession(accessToken, {
        ...user,
        totp_enabled: true,
      });
    }
    setStage("on");
    setCode("");
    setBackupCodes([]);
    setEnrol(null);
    pushSuccessToast(t("settings:account.enabled_notice"));
  };

  const disableTotp = async (): Promise<void> => {
    setTotpError(null);
    setTotpBusy(true);
    try {
      const res = await accountService.disableTotp(disablePw);
      if (res.re_enrol_required) {
        // Existing rule unchanged: mandatory-TOTP roles must re-enrol, so
        // the session ends here exactly like the old page did.
        await useAuthStore.getState().logout();
        window.location.replace("/login?reason=totp_disabled");
        return;
      }
      setTotpEnabled(false);
      if (user && accessToken) {
        useAuthStore.getState().setSession(accessToken, {
          ...user,
          totp_enabled: false,
        });
      }
      setDisablePw("");
      setStage("off");
      pushSuccessToast(t("settings:account.disabled_notice"));
    } catch (err: unknown) {
      setTotpError(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setTotpBusy(false);
    }
  };

  const copy = useCallback(async (value: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      /* clipboard unavailable */
    }
  }, []);

  const ringSize = 64;
  const stroke = 6;
  const radius = (ringSize - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = doneChecks / totalChecks;

  return (
    <section className={styles.card} data-testid="settings-security">
      {/* D2: the one temp-password warning */}
      {isTemporary && (
        <div
          className={styles.bannerWarn}
          role="alert"
          data-testid="temp-password-banner"
        >
          <div className={styles.bannerWarnBody}>
            <AlertTriangle size={18} aria-hidden="true" />
            <span>
              <strong>{t("settings:account.temp_title")}</strong>{" "}
              {t("settings:account.temp_body")}
            </span>
          </div>
          <button
            type="button"
            className={styles.bannerWarnAction}
            onClick={focusPassword}
          >
            {t("settings:account.change_now")}
          </button>
        </div>
      )}

      {/* D1: real posture ring — number rendered INSIDE the ring (G-42). */}
      <div className={styles.postureCard}>
        <svg
          width={ringSize}
          height={ringSize}
          viewBox={`0 0 ${ringSize} ${ringSize}`}
          className={styles.ringSvg}
          role="img"
          aria-label={t("settings:account.meter_summary", {
            completed: doneChecks,
            total: totalChecks,
          })}
          data-testid="security-ring"
        >
          <circle
            className={styles.ringTrack}
            cx={ringSize / 2}
            cy={ringSize / 2}
            r={radius}
          />
          <circle
            className={styles.ringFill}
            cx={ringSize / 2}
            cy={ringSize / 2}
            r={radius}
            strokeDasharray={`${circumference}`}
            strokeDashoffset={`${circumference * (1 - progress)}`}
          />
          <text
            className={styles.ringLabel}
            x={ringSize / 2}
            y={ringSize / 2 + 4}
            textAnchor="middle"
          >
            {doneChecks}/{totalChecks}
          </text>
        </svg>
        <div>
          <p className={styles.ringTitle}>
            {t("settings:account.meter_title")}
          </p>
          <p className={styles.ringScore}>
            {t("settings:account.meter_summary", {
              completed: doneChecks,
              total: totalChecks,
            })}
          </p>
        </div>
      </div>

      {/* Change password */}
      <h2 className={styles.cardHeading}>
        {t("settings:account.change_title")}
      </h2>
      <p className={styles.cardSub}>
        {t("settings:account.password_subtitle")}
      </p>

      <div className={styles.twoCol}>
        <div>
          <label htmlFor="current_password" className={styles.fieldLabel}>
            {t("settings:account.current_label")}
          </label>
          <input
            id="current_password"
            ref={passwordRef}
            type="password"
            autoComplete="current-password"
            className={styles.fieldInput}
            value={currentPw}
            onChange={(e) => setCurrentPw(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="new_password" className={styles.fieldLabel}>
            {t("settings:account.new_label")}
          </label>
          <input
            id="new_password"
            type="password"
            autoComplete="new-password"
            className={styles.fieldInput}
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
          />
          <p className={styles.fieldHelp}>
            {t("settings:account.password_policy")}
          </p>
        </div>
        <div>
          <label htmlFor="confirm_password" className={styles.fieldLabel}>
            {t("settings:account.confirm_label")}
          </label>
          <input
            id="confirm_password"
            type="password"
            autoComplete="new-password"
            className={styles.fieldInput}
            value={confirmPw}
            onChange={(e) => setConfirmPw(e.target.value)}
          />
        </div>
      </div>

      {pwError ? (
        <p className={styles.fieldError} role="alert">
          {pwError}
        </p>
      ) : null}

      <div className={styles.cardFooter}>
        <button
          type="button"
          className={styles.btnPrimary}
          onClick={() => void handleChangePassword()}
          disabled={pwSaving || !currentPw || !newPw || !confirmPw}
          data-testid="account-change-password-form"
        >
          <Check size={15} aria-hidden="true" />
          {t("settings:account.update")}
        </button>
      </div>

      <hr className={styles.sectionRule} />

      {/* 2FA */}
      <h2 className={styles.cardHeading}>{t("settings:account.totp_title")}</h2>
      <p className={styles.cardSub}>{t("settings:account.totp_subtitle")}</p>

      {totpError ? (
        <div
          className={styles.errorCard}
          role="alert"
          style={{ marginBottom: "1rem" }}
        >
          {totpError}
        </div>
      ) : null}

      {(stage === "off" || stage === "on") && (
        <div className={styles.toggleRow}>
          <div>
            <p className={styles.toggleTitle}>
              {totpEnabled
                ? t("settings:account.status_on")
                : t("settings:account.status_off")}
            </p>
            <p className={styles.toggleDesc}>
              {totpEnabled
                ? t("settings:account.totp_on_desc")
                : t("settings:account.totp_off_desc")}
            </p>
          </div>
          {totpEnabled ? (
            <div
              style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}
            >
              <input
                type="password"
                aria-label={t("settings:account.disable_password_label")}
                className={styles.fieldInput}
                placeholder={t("settings:account.disable_password_placeholder")}
                value={disablePw}
                onChange={(e) => setDisablePw(e.target.value)}
                autoComplete="current-password"
              />
              <button
                type="button"
                className={styles.btnDanger}
                onClick={() => void disableTotp()}
                disabled={totpBusy || !disablePw}
              >
                {t("settings:account.disable")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className={`${styles.btnPrimary} ${
                totpBusy ? styles.btnPrimaryBusy : ""
              }`}
              onClick={() => void startEnrol()}
              disabled={totpBusy}
              aria-busy={totpBusy}
              data-testid="totp-enable"
            >
              {totpBusy
                ? t("settings:account.preparing")
                : t("settings:account.enable")}
            </button>
          )}
        </div>
      )}

      {stage === "enrolling" && enrol && (
        <div>
          <div className={styles.secretBox}>
            <span className={styles.mutedNote}>
              {t("settings:account.enrol_instructions")}
            </span>
            {/* G-41: real QR code; the otpauth URI with the live secret is
                never printed as readable text. */}
            {enrol.qr_png_base64 ? (
              <img
                src={enrol.qr_png_base64}
                alt={t("settings:account.qr_alt")}
                className={styles.qrImage}
                data-testid="totp-qr"
                width={180}
                height={180}
              />
            ) : null}
            <div className={styles.manualKeyRow}>
              <span className={styles.mutedNote}>
                {t("settings:account.manual_key")}
              </span>
              <code dir="ltr" className={styles.monoWrap}>
                {showSecret ? enrol.secret : "•••• •••• •••• ••••"}
              </code>
              <button
                type="button"
                className={styles.btnNeutral}
                onClick={() => setShowSecret((v) => !v)}
                aria-pressed={showSecret}
              >
                {showSecret
                  ? t("settings:account.hide_key")
                  : t("settings:account.reveal_key")}
              </button>
              <button
                type="button"
                className={styles.btnNeutral}
                onClick={() => void copy(enrol.secret)}
              >
                <Copy size={14} aria-hidden="true" />
                {t("settings:account.copy_secret")}
              </button>
            </div>
          </div>
          <div style={{ marginTop: "1rem", maxWidth: "20rem" }}>
            <label htmlFor="totp-code" className={styles.fieldLabel}>
              {t("settings:account.code_label")}
            </label>
            <input
              id="totp-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              dir="ltr"
              className={styles.fieldInput}
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
            />
          </div>
          <div className={styles.cardFooter}>
            <button
              type="button"
              className={styles.btnNeutral}
              onClick={() => {
                setStage("off");
                setEnrol(null);
                setTotpError(null);
              }}
            >
              {t("common:actions.cancel")}
            </button>
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={() => void confirmEnrol()}
              disabled={totpBusy || code.length !== 6}
            >
              {t("settings:account.activate")}
            </button>
          </div>
        </div>
      )}

      {stage === "backup" && (
        <div>
          <p className={styles.toggleTitle}>
            {t("settings:account.backup_title")}
          </p>
          <p className={styles.toggleDesc}>
            {t("settings:account.backup_desc")}
          </p>
          <div className={styles.backupGrid}>
            {backupCodes.map((c) => (
              <span key={c} className={styles.backupCode} dir="ltr">
                {c}
              </span>
            ))}
          </div>
          <div className={styles.cardFooter}>
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={finishEnrol}
            >
              <Check size={15} aria-hidden="true" />
              {t("settings:account.backup_done")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
