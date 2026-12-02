/**
 * Settings > Workspace (locked design 1.3).
 *
 * Locked card: real lab name, retention dropdown, Data region = Pakistan
 * (read-only — the backend has no region concept for a Pakistani single-
 * region deployment, so it renders exactly as the locked rule prescribes),
 * and the auto-assign toggle. Auto-assign cannot be implemented safely
 * inside this prompt: Result has no assignment column and the approvals
 * queue is a filter over real rows, so the toggle ships DISABLED with an
 * honest "Coming soon" note rather than lying (locked rule 1.3).
 *
 * The pre-existing lab operations fields (branding, billing hold, transfer,
 * patient comms) keep their old validation and messages under "More lab
 * settings" — the locked design does not cover them and removing them would
 * strand real controls, so they are preserved, not invented.
 */

import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { VeylaToggle } from "../../../components/ui/VeylaToggle";
import { pushSuccessToast } from "../../results/resultsNotifications";
import type { SettingsHub } from "../TenantSettingsScreen";
import styles from "../TenantSettingsScreen.module.css";

const DEFAULT_ACCENT = "#005C55";
const RETENTION_CHOICES = [12, 18, 24, 36, 60] as const;

export const SettingsWorkspaceTab: React.FC<{ hub: SettingsHub }> = ({
  hub,
}) => {
  const { t } = useTranslation(["settings", "common"]);
  const { settings, canEdit, save } = hub;

  const val = (key: string, fallback: unknown): unknown =>
    settings?.[key]?.value ?? fallback;

  const [labName, setLabName] = useState<string>("");
  const [retention, setRetention] = useState<number>(18);
  const [accent, setAccent] = useState<string>(DEFAULT_ACCENT);
  const [logoUrl, setLogoUrl] = useState<string>("");
  const [billingHold, setBillingHold] = useState<boolean>(false);
  const [transferHours, setTransferHours] = useState<number>(24);
  const [reportLanguage, setReportLanguage] = useState<"en" | "ur">("en");
  const [linkDays, setLinkDays] = useState<number>(7);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Seed the form from the loaded registry (once per load; edits kept in
  // state when switching tabs — nothing is silently discarded).
  useEffect(() => {
    if (!settings) return;
    setLabName(String(val("brand_display_name", "")));
    setRetention(Number(val("record_retention_months", 18)));
    setAccent(String(val("brand_accent_colour", DEFAULT_ACCENT)));
    setLogoUrl(String(val("brand_logo_url", "")));
    setBillingHold(Boolean(val("billing_hold_enabled", false)));
    setTransferHours(Number(val("transfer_late_after_hours", 24)));
    setReportLanguage(
      val("report_default_language", "en") === "ur" ? "ur" : "en",
    );
    setLinkDays(Number(val("report_link_validity_days", 7)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  const dirty = useMemo(() => {
    if (!settings) return false;
    return (
      labName !== String(val("brand_display_name", "")) ||
      retention !== Number(val("record_retention_months", 18)) ||
      accent !== String(val("brand_accent_colour", DEFAULT_ACCENT)) ||
      logoUrl !== String(val("brand_logo_url", "")) ||
      billingHold !== Boolean(val("billing_hold_enabled", false)) ||
      transferHours !== Number(val("transfer_late_after_hours", 24)) ||
      reportLanguage !==
        (val("report_default_language", "en") === "ur" ? "ur" : "en") ||
      linkDays !== Number(val("report_link_validity_days", 7))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    settings,
    labName,
    retention,
    accent,
    logoUrl,
    billingHold,
    transferHours,
    reportLanguage,
    linkDays,
  ]);

  const handleSave = async (): Promise<void> => {
    setErrorMsg(null);
    // Existing validation rules kept exactly (required / max lengths).
    if (!labName.trim() || labName.length > 120) {
      setErrorMsg(t("settings:tenant.error_brand_name"));
      return;
    }
    const hexRe = /^#[0-9a-fA-F]{6}$/;
    if (!hexRe.test(accent)) {
      setErrorMsg(t("settings:tenant.error_accent"));
      return;
    }
    if (linkDays < 1 || linkDays > 30) {
      setErrorMsg(t("settings:tenant.error_validity"));
      return;
    }
    if (transferHours < 1) {
      setErrorMsg(t("settings:tenant.error_transfer"));
      return;
    }

    setIsSaving(true);
    const ok = await save({
      brand_display_name: labName.trim(),
      record_retention_months: String(retention),
      brand_accent_colour: accent.trim(),
      brand_logo_url: logoUrl.trim(),
      billing_hold_enabled: billingHold ? "true" : "false",
      transfer_late_after_hours: String(transferHours),
      report_default_language: reportLanguage,
      report_link_validity_days: String(linkDays),
    });
    setIsSaving(false);
    if (ok) {
      pushSuccessToast(t("settings:workspace.saved"));
    }
  };

  return (
    <section className={styles.card} data-testid="settings-workspace">
      <h2 className={styles.cardHeading}>{t("settings:workspace.title")}</h2>
      <p className={styles.cardSub}>{t("settings:workspace.subtitle")}</p>

      <div>
        <label htmlFor="workspace_name" className={styles.fieldLabel}>
          {t("settings:workspace.name_label")}
        </label>
        <input
          id="workspace_name"
          className={styles.fieldInput}
          type="text"
          required
          maxLength={120}
          disabled={!canEdit}
          value={labName}
          onChange={(e) => setLabName(e.target.value)}
        />
      </div>

      <div className={styles.grid2} style={{ marginTop: "1.25rem" }}>
        <div>
          <label htmlFor="retention_months" className={styles.fieldLabel}>
            {t("settings:workspace.retention_label")}
          </label>
          <select
            id="retention_months"
            className={styles.fieldInput}
            disabled={!canEdit}
            value={retention}
            onChange={(e) => setRetention(Number(e.target.value))}
          >
            {RETENTION_CHOICES.map((months) => (
              <option key={months} value={months}>
                {t("settings:workspace.retention_months", { count: months })}
              </option>
            ))}
          </select>
          <p className={styles.fieldHelp}>
            {t("settings:workspace.retention_help")}
          </p>
        </div>

        <div>
          <label htmlFor="data_region" className={styles.fieldLabel}>
            {t("settings:workspace.region_label")}
          </label>
          {/* Read-only per the locked rule: the backend has no region
              concept; Pakistan is the real deployment region. */}
          <div className={styles.readOnlyValue} id="data_region">
            {t("settings:workspace.region_value")}
          </div>
          <p className={styles.fieldHelp}>
            {t("settings:workspace.region_note")}
          </p>
        </div>
      </div>

      <div className={styles.toggleRow}>
        <div>
          <p className={styles.toggleTitle}>
            {t("settings:workspace.auto_assign_title")}
          </p>
          <p className={styles.toggleDesc}>
            {t("settings:workspace.auto_assign_desc")}
          </p>
          <p className={styles.fieldHelp}>
            {t("settings:workspace.auto_assign_coming_soon")}
          </p>
        </div>
        <VeylaToggle
          checked={false}
          disabled
          onChange={() => undefined}
          label={t("settings:workspace.auto_assign_title")}
          testId="auto-assign-toggle"
        />
      </div>

      <hr className={styles.sectionRule} />

      <h3 className={styles.sectionTitle}>
        {t("settings:workspace.more_title")}
      </h3>

      <div className={styles.grid2}>
        <div>
          <label htmlFor="brand_accent_colour" className={styles.fieldLabel}>
            {t("settings:tenant.accent_label")}
          </label>
          <div
            className={styles.twoCol}
            style={{ gridTemplateColumns: "auto 1fr" }}
          >
            <input
              type="color"
              disabled={!canEdit}
              value={accent.startsWith("#") ? accent : DEFAULT_ACCENT}
              onChange={(e) => setAccent(e.target.value.toUpperCase())}
              aria-label={t("settings:tenant.accent_label")}
            />
            <input
              id="brand_accent_colour"
              className={styles.fieldInput}
              type="text"
              required
              maxLength={7}
              dir="ltr"
              disabled={!canEdit}
              value={accent}
              onChange={(e) => setAccent(e.target.value.toUpperCase())}
              placeholder={DEFAULT_ACCENT}
            />
          </div>
          <p className={styles.fieldHelp}>{t("settings:tenant.accent_help")}</p>
        </div>

        <div>
          <label htmlFor="brand_logo_url" className={styles.fieldLabel}>
            {t("settings:tenant.logo_url_label")}
          </label>
          <input
            id="brand_logo_url"
            className={styles.fieldInput}
            type="text"
            dir="ltr"
            maxLength={2048}
            disabled={!canEdit}
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            placeholder={t("settings:tenant.logo_url_placeholder")}
          />
          <p className={styles.fieldHelp}>
            {t("settings:tenant.logo_url_help")}
          </p>
          {logoUrl.trim() ? (
            <img
              src={logoUrl.trim()}
              alt={labName || t("settings:workspace.name_label")}
              style={{ marginTop: "0.5rem", maxWidth: "180px" }}
            />
          ) : null}
        </div>

        <div className={styles.toggleRow}>
          <div>
            <p className={styles.toggleTitle}>
              {t("settings:tenant.billing_hold_label")}
            </p>
            <p className={styles.toggleDesc}>
              {t("settings:tenant.billing_hold_help")}
            </p>
          </div>
          <VeylaToggle
            checked={billingHold}
            disabled={!canEdit}
            onChange={setBillingHold}
            label={t("settings:tenant.billing_hold_label")}
            testId="billing-hold-toggle"
          />
        </div>

        <div>
          <label
            htmlFor="transfer_late_after_hours"
            className={styles.fieldLabel}
          >
            {t("settings:tenant.transfer_label")}
          </label>
          <input
            id="transfer_late_after_hours"
            className={styles.fieldInput}
            type="number"
            min={1}
            required
            dir="ltr"
            disabled={!canEdit}
            value={transferHours}
            onChange={(e) =>
              setTransferHours(parseInt(e.target.value, 10) || 1)
            }
          />
          <p className={styles.fieldHelp}>
            {t("settings:tenant.transfer_help")}
          </p>
        </div>

        <div>
          <label
            htmlFor="report_default_language"
            className={styles.fieldLabel}
          >
            {t("settings:tenant.report_language_label")}
          </label>
          <select
            id="report_default_language"
            className={styles.fieldInput}
            disabled={!canEdit}
            value={reportLanguage}
            onChange={(e) =>
              setReportLanguage(e.target.value === "ur" ? "ur" : "en")
            }
          >
            <option value="en">
              {t("settings:tenant.report_language_en")}
            </option>
            <option value="ur">
              {t("settings:tenant.report_language_ur")}
            </option>
          </select>
          <p className={styles.fieldHelp}>
            {t("settings:tenant.report_language_help")}
          </p>
        </div>

        <div>
          <label
            htmlFor="report_link_validity_days"
            className={styles.fieldLabel}
          >
            {t("settings:tenant.link_validity_label")}
          </label>
          <input
            id="report_link_validity_days"
            className={styles.fieldInput}
            type="number"
            min={1}
            max={30}
            required
            dir="ltr"
            disabled={!canEdit}
            value={linkDays}
            onChange={(e) => setLinkDays(parseInt(e.target.value, 10) || 1)}
          />
          <p className={styles.fieldHelp}>
            {t("settings:tenant.link_validity_help")}
          </p>
        </div>
      </div>

      {errorMsg ? (
        <p className={styles.fieldError} role="alert">
          {errorMsg}
        </p>
      ) : null}

      {canEdit ? (
        <div className={styles.cardFooter}>
          <button
            type="button"
            className={styles.btnNeutral}
            disabled={isSaving || !dirty}
            onClick={() => void hub.refresh()}
          >
            {t("settings:workspace.discard")}
          </button>
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={isSaving || !dirty}
            onClick={() => void handleSave()}
          >
            {t("settings:workspace.save")}
          </button>
        </div>
      ) : (
        <p className={styles.mutedNote} style={{ marginTop: "1rem" }}>
          {t("settings:workspace.readonly_note")}
        </p>
      )}
    </section>
  );
};
