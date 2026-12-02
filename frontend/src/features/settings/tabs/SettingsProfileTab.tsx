/**
 * Settings > Profile (locked design 1.2).
 *
 * Real values only: name/role/email come from the authenticated session.
 * The repo has no passkey/WebAuthn support, so the sign-in line always says
 * password — the passkey line is never shown falsely. Field editability is
 * unchanged from today: there is no self-service profile endpoint (staff
 * edits are Owner-only via /api/v1/staff/<id> and the Owner account itself
 * is immutable), so the fields render read-only with a muted note instead of
 * faking a save that writes nowhere.
 */

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "../../auth/authStore";
import { initialsFrom } from "../../../lib/initials";
import { messageForError } from "../../../lib/errors";
import {
  pushErrorToast,
  pushSuccessToast,
} from "../../results/resultsNotifications";
import { accountService } from "../accountService";
import styles from "../TenantSettingsScreen.module.css";

export const SettingsProfileTab: React.FC = () => {
  const { t } = useTranslation(["settings", "common"]);
  const user = useAuthStore((s) => s.user);
  const canEditOwnProfile = user?.role === "owner";

  const initialName = user?.display_name?.trim() || user?.email || "";
  const initialEmail = user?.email ?? "";

  const [displayName, setDisplayName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDisplayName(user?.display_name?.trim() || user?.email || "");
    setEmail(user?.email ?? "");
  }, [user?.display_name, user?.email]);

  const initials = initialsFrom(displayName || initialName || "Lab");
  const roleLabel = user ? t(`common:role.${user.role}`) : "";
  const dirty =
    displayName.trim() !== initialName ||
    email.trim().toLowerCase() !== initialEmail.toLowerCase();

  const handleDiscard = (): void => {
    setDisplayName(initialName);
    setEmail(initialEmail);
  };

  const handleSave = async (): Promise<void> => {
    if (!canEditOwnProfile) return;
    if (!displayName.trim() || !email.trim()) {
      pushErrorToast(t("settings:profile.error_required"));
      return;
    }
    setSaving(true);
    try {
      const updated = await accountService.updateMe({
        display_name: displayName.trim(),
        email: email.trim().toLowerCase(),
      });
      useAuthStore.setState((s) => ({
        user: s.user
          ? {
              ...s.user,
              display_name: updated.display_name,
              email: updated.email,
            }
          : s.user,
      }));
      pushSuccessToast(t("settings:profile.saved"));
    } catch (err: unknown) {
      pushErrorToast(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={styles.card} aria-labelledby="settings-profile-head">
      <div className={styles.profileHead}>
        <span className={styles.avatar} aria-hidden="true">
          {initials}
        </span>
        <div>
          <h2 id="settings-profile-head" className={styles.profileName}>
            {displayName || initialName}
          </h2>
          <p className={styles.profileMeta}>
            {roleLabel} · {t("settings:profile.signin_password")}
          </p>
        </div>
      </div>

      <div className={styles.grid2}>
        <div>
          <label className={styles.fieldLabel} htmlFor="profile_full_name">
            {t("settings:profile.full_name")}
          </label>
          {canEditOwnProfile ? (
            <input
              id="profile_full_name"
              type="text"
              className={styles.fieldInput}
              value={displayName}
              maxLength={255}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          ) : (
            <div className={styles.readOnlyValue} id="profile_full_name">
              {initialName || "—"}
            </div>
          )}
          {!canEditOwnProfile ? (
            <p className={styles.fieldHelp}>
              {t("settings:profile.name_note_staff")}
            </p>
          ) : null}
        </div>

        <div>
          <label className={styles.fieldLabel} htmlFor="profile_job_title">
            {t("settings:profile.job_title")}
          </label>
          <div className={styles.readOnlyValue} id="profile_job_title">
            {roleLabel}
          </div>
          <p className={styles.fieldHelp}>{t("settings:profile.job_note")}</p>
        </div>

        <div>
          <label className={styles.fieldLabel} htmlFor="profile_work_email">
            {t("settings:profile.work_email")}
          </label>
          {canEditOwnProfile ? (
            <input
              id="profile_work_email"
              type="email"
              dir="ltr"
              className={styles.fieldInput}
              value={email}
              maxLength={255}
              onChange={(e) => setEmail(e.target.value)}
            />
          ) : (
            <div
              className={styles.readOnlyValue}
              dir="ltr"
              id="profile_work_email"
            >
              {initialEmail || "—"}
            </div>
          )}
          <p className={styles.fieldHelp}>{t("settings:profile.email_note")}</p>
        </div>
      </div>

      {canEditOwnProfile ? (
        <div className={styles.cardFooter}>
          <button
            type="button"
            className={styles.btnNeutral}
            disabled={!dirty || saving}
            onClick={handleDiscard}
          >
            {t("settings:profile.discard")}
          </button>
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={!dirty || saving}
            onClick={() => void handleSave()}
          >
            {t("settings:profile.save")}
          </button>
        </div>
      ) : (
        <p className={styles.mutedNote} style={{ marginTop: "1rem" }}>
          {t("settings:profile.readonly_hint")}
        </p>
      )}
    </section>
  );
};
