import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Languages,
  Lock,
  Shield,
  ShieldCheck,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { messageForError } from "../../lib/errors";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import {
  ControlsHeaderBand,
  ControlsSecurityRing,
} from "../controls/ControlsPrimitives";
import { accountService, AccountApiError } from "./accountService";
import styles from "./AccountSecurityScreen.module.css";

export const AccountSecurityScreen: React.FC = () => {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const user = useAuthStore((s) => s.user);
  const setSession = useAuthStore((s) => s.setSession);
  const logout = useAuthStore((s) => s.logout);
  const currentLanguage = i18n.resolvedLanguage?.startsWith("ur") ? "ur" : "en";

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const [totpEnabled, setTotpEnabled] = useState<boolean>(() =>
    Boolean(user?.totp_enabled),
  );
  const [totpError, setTotpError] = useState<string | null>(null);

  const [enrollOpen, setEnrollOpen] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [otpauthUri, setOtpauthUri] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [enrollBusy, setEnrollBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const [disableOpen, setDisableOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState("");
  const [disableBusy, setDisableBusy] = useState(false);

  const isTemporary = useMemo(
    () => Boolean(user?.must_change_password),
    [user],
  );

  // Completed-of-total security checklist from real loaded booleans only
  const completedChecks = (totpEnabled ? 1 : 0) + (!isTemporary ? 1 : 0);
  const totalChecks = 2;

  const handleChangePassword = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword.length < 12) {
      setPasswordError(t("settings:account.error_short"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t("settings:account.error_mismatch"));
      return;
    }

    setPasswordBusy(true);
    try {
      await accountService.changePassword(currentPassword, newPassword);
      const msg = t("settings:account.password_changed");
      setPasswordSuccess(msg);
      pushSuccessToast(msg);

      const { accessToken } = useAuthStore.getState();
      if (user) {
        setSession(accessToken ?? "", { ...user, must_change_password: false });
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: unknown) {
      setPasswordError(
        err instanceof AccountApiError
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:account.error_change_failed"),
      );
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleOpenEnroll = async (): Promise<void> => {
    setEnrollOpen(true);
    setTotpError(null);
    setBackupCodes(null);
    setTotpCode("");
    setSecret(null);
    setOtpauthUri(null);
    setEnrollBusy(true);
    try {
      const data = await accountService.startTotpEnroll();
      setSecret(data.secret);
      setOtpauthUri(data.otpauth_uri);
    } catch (err: unknown) {
      setTotpError(
        err instanceof AccountApiError
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:account.error_enrol_start"),
      );
      setEnrollOpen(false);
    } finally {
      setEnrollBusy(false);
    }
  };

  const handleConfirmEnroll = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setEnrollBusy(true);
    setTotpError(null);
    try {
      const data = await accountService.confirmTotpEnroll(totpCode);
      setBackupCodes(data.backup_codes);
      setTotpEnabled(true);
      pushSuccessToast(t("settings:account.enabled_notice"));
    } catch (err: unknown) {
      setTotpError(
        err instanceof AccountApiError
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:account.error_code_mismatch"),
      );
    } finally {
      setEnrollBusy(false);
    }
  };

  const handleCopyKey = (): void => {
    if (secret) {
      void navigator.clipboard.writeText(secret);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    }
  };

  const handleCopyCodes = (): void => {
    if (backupCodes) {
      void navigator.clipboard.writeText(backupCodes.join("\n"));
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 2000);
    }
  };

  const handleDisableTotp = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setDisableBusy(true);
    setTotpError(null);
    try {
      const result = await accountService.disableTotp(disablePassword);
      if (result.re_enrol_required) {
        await logout();
        window.location.replace("/login?reason=totp_disabled");
        return;
      }
      setTotpEnabled(false);
      setDisableOpen(false);
      setDisablePassword("");
      pushSuccessToast(t("settings:account.disabled_notice"));
    } catch (err: unknown) {
      setTotpError(
        err instanceof AccountApiError
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:account.error_disable"),
      );
    } finally {
      setDisableBusy(false);
    }
  };

  const finishEnroll = (): void => {
    setEnrollOpen(false);
    setBackupCodes(null);
    setSecret(null);
    setOtpauthUri(null);
    setTotpCode("");
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <ControlsHeaderBand
        title={t("settings:account.title")}
        subtitle={t("settings:account.subtitle")}
        summary={t("settings:account.meter_summary", {
          completed: completedChecks,
          total: totalChecks,
        })}
      />

      <ControlsSecurityRing
        completed={completedChecks}
        total={totalChecks}
        title={t("settings:account.meter_title")}
        scoreLabel={t("settings:account.meter_score", {
          completed: completedChecks,
          total: totalChecks,
        })}
      />

      <div className={styles.checklistRow}>
        <span
          className={!isTemporary ? styles.checkPillOk : styles.checkPillWarn}
        >
          {!isTemporary ? (
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>
            {!isTemporary
              ? t("settings:account.check_password_ok")
              : t("settings:account.temp_title")}
          </span>
        </span>
        <span
          className={totpEnabled ? styles.checkPillOk : styles.checkPillWarn}
        >
          {totpEnabled ? (
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>
            {totpEnabled
              ? t("settings:account.status_on")
              : t("settings:account.status_off")}
          </span>
        </span>
      </div>

      {isTemporary && (
        <div className={styles.warningCard}>
          <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <div>
            <strong>{t("settings:account.temp_title")}</strong>
            <div>{t("settings:account.temp_body")}</div>
          </div>
        </div>
      )}

      {totpError && (
        <div role="alert" className={styles.errorCard}>
          <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{totpError}</span>
        </div>
      )}

      {/* CARD 0: App Language */}
      <section className={styles.sectionCard}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>
            <Languages className="w-4 h-4" aria-hidden="true" />
            <span>{t("settings:language.title")}</span>
          </h2>
          <p className={styles.sectionDesc}>
            {t("settings:language.description")}
          </p>
        </div>
        <div className={styles.sectionBody}>
          <div className={styles.fieldRow}>
            <div>
              <label htmlFor="app_language" className={styles.fieldLabel}>
                {t("settings:language.field")}
              </label>
              <p className={styles.fieldHelp}>{t("settings:language.help")}</p>
            </div>
            <div>
              <select
                id="app_language"
                value={currentLanguage}
                onChange={(e) =>
                  void i18n.changeLanguage(
                    e.target.value === "ur" ? "ur" : "en",
                  )
                }
                className={`${styles.fieldInput} ${styles.fieldInputShort}`}
              >
                <option value="en">{t("settings:language.english")}</option>
                <option value="ur" lang="ur" dir="rtl">
                  {t("settings:language.urdu")}
                </option>
              </select>
              <p className={styles.fieldHelp}>{t("settings:language.saved")}</p>
              <p className={styles.fieldHelp}>
                {t("settings:language.same_as_switcher")}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* CARD 1: Change Password */}
      <form
        data-testid="account-change-password-form"
        onSubmit={(e) => void handleChangePassword(e)}
        className={styles.sectionCard}
      >
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>{t("settings:account.change_title")}</span>
          </h2>
          <p className={styles.sectionDesc}>
            {t("settings:account.change_desc")}
          </p>
        </div>

        <div className={styles.sectionBody}>
          <div className={styles.fieldRow}>
            <label htmlFor="current_password" className={styles.fieldLabel}>
              {t("settings:account.current_label")}
            </label>
            <input
              id="current_password"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className={styles.fieldInput}
            />
          </div>

          <div className={`${styles.fieldRow} ${styles.fieldRowDivider}`}>
            <div>
              <label htmlFor="new_password" className={styles.fieldLabel}>
                {t("settings:account.new_label")}
              </label>
              <p className={styles.fieldHelp}>
                {t("settings:account.new_help")}
              </p>
            </div>
            <input
              id="new_password"
              type="password"
              autoComplete="new-password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={styles.fieldInput}
            />
          </div>

          <div className={`${styles.fieldRow} ${styles.fieldRowDivider}`}>
            <label htmlFor="confirm_password" className={styles.fieldLabel}>
              {t("settings:account.confirm_label")}
            </label>
            <input
              id="confirm_password"
              type="password"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className={styles.fieldInput}
            />
          </div>

          {passwordError && (
            <p role="alert" className={styles.inlineError}>
              {passwordError}
            </p>
          )}
          {passwordSuccess && (
            <p role="status" className={styles.inlineSuccess}>
              {passwordSuccess}
            </p>
          )}

          <div className={styles.actionsEnd}>
            <button
              type="submit"
              disabled={passwordBusy}
              className={styles.primaryBtn}
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>
                {passwordBusy
                  ? t("settings:account.updating")
                  : t("settings:account.update")}
              </span>
            </button>
          </div>
        </div>
      </form>

      {/* CARD 2: Two-Factor Authentication */}
      <section className={styles.sectionCard}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>{t("settings:account.totp_title")}</span>
          </h2>
          <p className={styles.sectionDesc}>
            {t("settings:account.totp_desc")}
          </p>
        </div>

        <div className={styles.sectionBody}>
          {!totpEnabled && !enrollOpen && (
            <div className={styles.totpSummaryRow}>
              <div>
                <strong className={styles.fieldLabel}>
                  {t("settings:account.status_off")}
                </strong>
                <p className={styles.fieldHelp}>
                  {t("settings:account.status_off_hint")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleOpenEnroll()}
                className={styles.primaryBtn}
              >
                <Shield className="w-4 h-4" aria-hidden="true" />
                <span>{t("settings:account.enable")}</span>
              </button>
            </div>
          )}

          {totpEnabled && !enrollOpen && (
            <div className={styles.totpSummaryRow}>
              <div className={styles.totpEnabledLeft}>
                <span className={styles.totpIconBadge}>
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                </span>
                <div>
                  <strong className={styles.fieldLabel}>
                    {t("settings:account.status_on")}
                  </strong>
                  <p className={styles.fieldHelp}>
                    {t("settings:account.status_on_hint")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDisableOpen((v) => !v)}
                className={styles.dangerOutlineBtn}
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                <span>{t("settings:account.disable")}</span>
              </button>
            </div>
          )}

          {totpEnabled && disableOpen && (
            <form
              onSubmit={(e) => void handleDisableTotp(e)}
              className={styles.disableBox}
            >
              <p className={styles.fieldLabel}>
                {t("settings:account.disable_help")}
              </p>
              <div className={styles.disableRow}>
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  placeholder={t("settings:account.current_placeholder")}
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  className={styles.fieldInput}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={disableBusy}
                    className={styles.dangerBtn}
                  >
                    {disableBusy
                      ? t("settings:account.disabling")
                      : t("settings:account.confirm_disable")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDisableOpen(false)}
                    className={styles.neutralBtn}
                  >
                    {t("common:actions.cancel")}
                  </button>
                </div>
              </div>
            </form>
          )}

          {enrollOpen && !backupCodes && (
            <form
              onSubmit={(e) => void handleConfirmEnroll(e)}
              className={styles.sectionBody}
            >
              <div className={styles.enrollWell}>
                <strong className={styles.fieldLabel}>
                  {t("settings:account.enroll_title")}
                </strong>
                {otpauthUri ? (
                  <p dir="ltr" className={styles.monoUri}>
                    {otpauthUri}
                  </p>
                ) : (
                  <p className={styles.fieldHelp}>
                    {t("settings:account.preparing")}
                  </p>
                )}
                {secret ? (
                  <div className={styles.secretRow}>
                    <p className={styles.fieldHelp}>
                      {t("settings:account.manual_key")}{" "}
                      <span dir="ltr" className={styles.monoUri}>
                        {secret}
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyKey}
                      className={styles.neutralBtn}
                      title={t("settings:account.copy_manual_title")}
                    >
                      {copiedKey ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {copiedKey
                          ? t("settings:account.copied")
                          : t("settings:account.copy_key")}
                      </span>
                    </button>
                  </div>
                ) : null}
              </div>

              <div>
                <label htmlFor="totp-code" className={styles.fieldLabel}>
                  {t("settings:account.code_label")}
                </label>
                <input
                  id="totp-code"
                  inputMode="numeric"
                  dir="ltr"
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  className={`${styles.fieldInput} ${styles.totpCodeInput}`}
                  placeholder="000000"
                />
              </div>

              <div className={styles.actionsEnd}>
                <button
                  type="button"
                  onClick={finishEnroll}
                  className={styles.neutralBtn}
                >
                  {t("common:actions.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={enrollBusy || !secret}
                  className={styles.primaryBtn}
                >
                  <Shield className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {enrollBusy
                      ? t("settings:account.activating")
                      : t("settings:account.activate")}
                  </span>
                </button>
              </div>
            </form>
          )}

          {enrollOpen && backupCodes && (
            <div className={styles.sectionBody}>
              <div className={styles.backupBox}>
                <div className={styles.secretRow}>
                  <strong>{t("settings:account.backup_save")}</strong>
                  <button
                    type="button"
                    onClick={handleCopyCodes}
                    className={styles.neutralBtn}
                    title={t("settings:account.copy_codes_title")}
                  >
                    {copiedCodes ? (
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {copiedCodes
                        ? t("settings:account.copied")
                        : t("settings:account.copy_codes")}
                    </span>
                  </button>
                </div>
                <p className={styles.fieldHelp}>
                  {t("settings:account.backup_hint")}
                </p>
                <div className={styles.backupCodesGrid}>
                  {backupCodes.map((code) => (
                    <span key={code} dir="ltr">
                      {code}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={finishEnroll}
                className={styles.primaryBtn}
              >
                {t("settings:account.backup_done")}
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
export default AccountSecurityScreen;
