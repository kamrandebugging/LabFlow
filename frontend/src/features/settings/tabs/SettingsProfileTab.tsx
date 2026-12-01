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

import React from "react";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "../../auth/authStore";
import { initialsFrom } from "../../../lib/initials";
import styles from "../TenantSettingsScreen.module.css";

export const SettingsProfileTab: React.FC = () => {
  const { t } = useTranslation(["settings", "common"]);
  const user = useAuthStore((s) => s.user);

  const name = user?.display_name?.trim() || user?.email || "";
  const initials = initialsFrom(name || "Lab");
  const roleLabel = user ? t(`common:role.${user.role}`) : "";
  const email = user?.email ?? "";

  return (
    <section className={styles.card} aria-labelledby="settings-profile-head">
      <div className={styles.profileHead}>
        <span className={styles.avatar} aria-hidden="true">
          {initials}
        </span>
        <div>
          <h2 id="settings-profile-head" className={styles.profileName}>
            {name}
          </h2>
          <p className={styles.profileMeta}>
            {roleLabel} ·{" "}
            {/* No passkey infrastructure exists in the backend (verified
                2026-12-01); the true statement is "signs in with a
                password" until a passkey can actually be configured. */}
            {t("settings:profile.signin_password")}
          </p>
        </div>
      </div>

      <div className={styles.grid2}>
        <div>
          <label className={styles.fieldLabel} htmlFor="profile_full_name">
            {t("settings:profile.full_name")}
          </label>
          <div className={styles.readOnlyValue} id="profile_full_name">
            {name || "—"}
          </div>
          <p className={styles.fieldHelp}>
            {user?.role === "owner"
              ? t("settings:profile.name_note_owner")
              : t("settings:profile.name_note_staff")}
          </p>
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
          <div
            className={styles.readOnlyValue}
            dir="ltr"
            id="profile_work_email"
          >
            {email || "—"}
          </div>
          <p className={styles.fieldHelp}>{t("settings:profile.email_note")}</p>
        </div>

        <div>
          <label className={styles.fieldLabel} htmlFor="profile_phone">
            {t("settings:profile.phone")}
          </label>
          <div className={styles.readOnlyValue} dir="ltr" id="profile_phone">
            {/* StaffUser has no phone column — honest empty, never a
                fabricated number. */}
            —
          </div>
          <p className={styles.fieldHelp}>{t("settings:profile.phone_note")}</p>
        </div>
      </div>

      <div className={styles.cardFooter}>
        <button type="button" className={styles.btnNeutral} disabled>
          {t("settings:profile.discard")}
        </button>
        <button type="button" className={styles.btnPrimary} disabled>
          {t("settings:profile.save")}
        </button>
      </div>
      <p className={styles.mutedNote} style={{ marginTop: "0.5rem" }}>
        {t("settings:profile.readonly_hint")}
      </p>
    </section>
  );
};
