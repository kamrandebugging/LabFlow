import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Check,
  Clock,
  FlaskConical,
  Languages,
  MessageSquare,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { messageForError } from "../../lib/errors";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { pushSuccessToast } from "../results/resultsNotifications";
import { ControlsHeaderBand } from "../controls/ControlsPrimitives";
import { settingsService } from "./settingsService";
import styles from "./TenantSettingsScreen.module.css";

const DEFAULT_ACCENT = "#005C55";

export const TenantSettingsScreen: React.FC = () => {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const user = useAuthStore((s) => s.user);
  const canEdit = user?.role === "owner" || user?.role === "manager";
  const currentLanguage = i18n.resolvedLanguage?.startsWith("ur") ? "ur" : "en";

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [brandDisplayName, setBrandDisplayName] = useState<string>("");
  const [brandAccentColour, setBrandAccentColour] =
    useState<string>(DEFAULT_ACCENT);
  const [brandLogoUrl, setBrandLogoUrl] = useState<string>("");
  const [billingHoldEnabled, setBillingHoldEnabled] = useState<boolean>(false);
  const [reportDefaultLanguage, setReportDefaultLanguage] = useState<
    "en" | "ur"
  >("en");
  const [reportLinkValidityDays, setReportLinkValidityDays] =
    useState<number>(7);
  const [transferLateAfterHours, setTransferLateAfterHours] =
    useState<number>(24);

  const fetchSettings = async (): Promise<void> => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await settingsService.getSettings();

      if (data.brand_display_name) {
        setBrandDisplayName(String(data.brand_display_name.value ?? ""));
      }
      if (data.brand_accent_colour) {
        setBrandAccentColour(
          String(data.brand_accent_colour.value ?? DEFAULT_ACCENT),
        );
      }
      if (data.brand_logo_url) {
        setBrandLogoUrl(String(data.brand_logo_url.value ?? ""));
      }
      if (data.billing_hold_enabled) {
        setBillingHoldEnabled(Boolean(data.billing_hold_enabled.value));
      }
      if (data.report_default_language) {
        setReportDefaultLanguage(
          data.report_default_language.value === "ur" ? "ur" : "en",
        );
      }
      if (data.report_link_validity_days) {
        setReportLinkValidityDays(
          Number(data.report_link_validity_days.value ?? 7),
        );
      }
      if (data.transfer_late_after_hours) {
        setTransferLateAfterHours(
          Number(data.transfer_late_after_hours.value ?? 24),
        );
      }
    } catch (err: unknown) {
      setErrorMsg(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!canEdit) return;

    if (!brandDisplayName.trim() || brandDisplayName.length > 120) {
      setErrorMsg(t("settings:tenant.error_brand_name"));
      return;
    }

    const hexRe = /^#[0-9a-fA-F]{6}$/;
    if (!hexRe.test(brandAccentColour)) {
      setErrorMsg(t("settings:tenant.error_accent"));
      return;
    }

    if (reportLinkValidityDays < 1 || reportLinkValidityDays > 30) {
      setErrorMsg(t("settings:tenant.error_validity"));
      return;
    }

    if (transferLateAfterHours < 1) {
      setErrorMsg(t("settings:tenant.error_transfer"));
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);

    const updates: Record<string, string> = {
      brand_display_name: brandDisplayName.trim(),
      brand_accent_colour: brandAccentColour.trim(),
      brand_logo_url: brandLogoUrl.trim(),
      billing_hold_enabled: billingHoldEnabled ? "true" : "false",
      report_default_language: reportDefaultLanguage,
      report_link_validity_days: String(reportLinkValidityDays),
      transfer_late_after_hours: String(transferLateAfterHours),
    };

    try {
      await settingsService.updateSettings(updates);
      pushSuccessToast(t("settings:tenant.saved"));
      await fetchSettings();
    } catch (err: unknown) {
      setErrorMsg(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <ControlsHeaderBand
        title={t("settings:tenant.title")}
        subtitle={t("settings:tenant.subtitle")}
        summary={
          canEdit
            ? t("settings:tenant.summary_editable")
            : t("settings:tenant.summary_readonly")
        }
        actions={
          <span
            className={styles.tzPill}
            title={t("settings:tenant.timezone_title")}
          >
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              <bdi dir="ltr">{t("common:timezone_pill")}</bdi>
            </span>
          </span>
        }
      />

      {errorMsg && (
        <div role="alert" className={styles.errorCard}>
          <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <div>
            <strong>{t("settings:tenant.error_title")}</strong>
            <div>{errorMsg}</div>
          </div>
        </div>
      )}

      {isLoading && (
        <div className={styles.skeletonCard}>
          <div className={styles.skeletonLine} />
          <div className={styles.skeletonLine} />
          <div className={styles.skeletonLine} />
        </div>
      )}

      {!isLoading && (
        <form
          data-testid="tenant-settings-form"
          onSubmit={(e) => void handleSave(e)}
          className={styles.formStack}
        >
          {/* CARD 0: Staff app language */}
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
                  <p className={styles.fieldHelp}>
                    {t("settings:language.help")}
                  </p>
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
                  <p className={styles.fieldHelp}>
                    {t("settings:language.saved")}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* CARD 1: Branding & Report Identity */}
          <section className={styles.sectionCard}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>
                <Building2 className="w-4 h-4" aria-hidden="true" />
                <span>{t("settings:tenant.branding_title")}</span>
              </h2>
              <p className={styles.sectionDesc}>
                {t("settings:tenant.branding_desc")}
              </p>
            </div>

            <div className={styles.sectionBody}>
              <div className={styles.fieldRow}>
                <div>
                  <label
                    htmlFor="brand_display_name"
                    className={styles.fieldLabel}
                  >
                    {t("settings:tenant.brand_name_label")}
                  </label>
                  <p className={styles.fieldHelp}>
                    {t("settings:tenant.brand_name_help")}
                  </p>
                </div>
                <div>
                  <input
                    id="brand_display_name"
                    type="text"
                    required
                    maxLength={120}
                    disabled={!canEdit}
                    value={brandDisplayName}
                    onChange={(e) => setBrandDisplayName(e.target.value)}
                    className={styles.fieldInput}
                  />
                </div>
              </div>

              <div className={`${styles.fieldRow} ${styles.fieldRowDivider}`}>
                <div>
                  <label
                    htmlFor="brand_accent_colour"
                    className={styles.fieldLabel}
                  >
                    {t("settings:tenant.accent_label")}
                  </label>
                  <p className={styles.fieldHelp}>
                    {t("settings:tenant.accent_help")}
                  </p>
                </div>
                <div className={styles.colorRow}>
                  <input
                    type="color"
                    disabled={!canEdit}
                    value={
                      brandAccentColour.startsWith("#")
                        ? brandAccentColour
                        : DEFAULT_ACCENT
                    }
                    onChange={(e) =>
                      setBrandAccentColour(e.target.value.toUpperCase())
                    }
                    className={styles.colorPicker}
                  />
                  <input
                    id="brand_accent_colour"
                    type="text"
                    required
                    maxLength={7}
                    dir="ltr"
                    disabled={!canEdit}
                    value={brandAccentColour}
                    onChange={(e) =>
                      setBrandAccentColour(e.target.value.toUpperCase())
                    }
                    placeholder={DEFAULT_ACCENT}
                    className={`${styles.fieldInput} ${styles.fieldInputShort}`}
                  />
                  <span
                    className={styles.colorSwatch}
                    style={{ backgroundColor: brandAccentColour }}
                  />
                </div>
              </div>

              <div className={`${styles.fieldRow} ${styles.fieldRowDivider}`}>
                <div>
                  <label htmlFor="brand_logo_url" className={styles.fieldLabel}>
                    {t("settings:tenant.logo_url_label")}
                  </label>
                  <p className={styles.fieldHelp}>
                    {t("settings:tenant.logo_url_help")}
                  </p>
                </div>
                <div>
                  <input
                    id="brand_logo_url"
                    type="text"
                    dir="ltr"
                    maxLength={2048}
                    disabled={!canEdit}
                    value={brandLogoUrl}
                    onChange={(e) => setBrandLogoUrl(e.target.value)}
                    placeholder="https://example.com/lab-logo.png"
                    className={styles.fieldInput}
                  />
                  {brandLogoUrl.trim() ? (
                    <img
                      src={brandLogoUrl.trim()}
                      alt={brandDisplayName || "Lab logo"}
                      className={styles.logoPreview}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          </section>

          {/* CARD 2: Clinical Operations */}
          <section className={styles.sectionCard}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>
                <FlaskConical className="w-4 h-4" aria-hidden="true" />
                <span>{t("settings:tenant.ops_title")}</span>
              </h2>
              <p className={styles.sectionDesc}>
                {t("settings:tenant.ops_desc")}
              </p>
            </div>

            <div className={styles.sectionBody}>
              <div className={styles.fieldRow}>
                <div>
                  <label
                    htmlFor="billing_hold_enabled"
                    className={styles.fieldLabel}
                  >
                    {t("settings:tenant.billing_hold_label")}
                  </label>
                  <p className={styles.fieldHelp}>
                    {t("settings:tenant.billing_hold_help")}
                  </p>
                </div>
                <div>
                  <label className={styles.checkboxLabel}>
                    <input
                      id="billing_hold_enabled"
                      type="checkbox"
                      disabled={!canEdit}
                      checked={billingHoldEnabled}
                      onChange={(e) => setBillingHoldEnabled(e.target.checked)}
                    />
                    <span>{t("settings:tenant.billing_hold_checkbox")}</span>
                  </label>
                  {billingHoldEnabled && (
                    <p className={styles.dangerNotice}>
                      <AlertTriangle
                        className="w-3.5 h-3.5"
                        aria-hidden="true"
                      />
                      <span>{t("settings:tenant.billing_hold_notice")}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className={`${styles.fieldRow} ${styles.fieldRowDivider}`}>
                <div>
                  <label
                    htmlFor="transfer_late_after_hours"
                    className={styles.fieldLabel}
                  >
                    {t("settings:tenant.transfer_label")}
                  </label>
                  <p className={styles.fieldHelp}>
                    {t("settings:tenant.transfer_help")}
                  </p>
                </div>
                <div className={styles.inlineUnitRow}>
                  <input
                    id="transfer_late_after_hours"
                    type="number"
                    min={1}
                    required
                    dir="ltr"
                    disabled={!canEdit}
                    value={transferLateAfterHours}
                    onChange={(e) =>
                      setTransferLateAfterHours(
                        parseInt(e.target.value, 10) || 1,
                      )
                    }
                    className={`${styles.fieldInput} ${styles.fieldInputNum}`}
                  />
                  <span>{t("settings:tenant.transfer_unit")}</span>
                </div>
              </div>
            </div>
          </section>

          {/* CARD 3: Patient Communication */}
          <section className={styles.sectionCard}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>
                <MessageSquare className="w-4 h-4" aria-hidden="true" />
                <span>{t("settings:tenant.comms_title")}</span>
              </h2>
              <p className={styles.sectionDesc}>
                {t("settings:tenant.comms_desc")}
              </p>
            </div>

            <div className={styles.sectionBody}>
              <div className={styles.fieldRow}>
                <div>
                  <label
                    htmlFor="report_default_language"
                    className={styles.fieldLabel}
                  >
                    {t("settings:tenant.report_language_label")}
                  </label>
                  <p className={styles.fieldHelp}>
                    {t("settings:tenant.report_language_help")}
                  </p>
                </div>
                <div>
                  <select
                    id="report_default_language"
                    disabled={!canEdit}
                    value={reportDefaultLanguage}
                    onChange={(e) =>
                      setReportDefaultLanguage(e.target.value as "en" | "ur")
                    }
                    className={`${styles.fieldInput} ${styles.fieldInputShort}`}
                  >
                    <option value="en">
                      {t("settings:tenant.report_language_en")}
                    </option>
                    <option value="ur">
                      {t("settings:tenant.report_language_ur")}
                    </option>
                  </select>
                </div>
              </div>

              <div className={`${styles.fieldRow} ${styles.fieldRowDivider}`}>
                <div>
                  <label
                    htmlFor="report_link_validity_days"
                    className={styles.fieldLabel}
                  >
                    {t("settings:tenant.link_validity_label")}
                  </label>
                  <p className={styles.fieldHelp}>
                    {t("settings:tenant.link_validity_help")}
                  </p>
                </div>
                <div className={styles.inlineUnitRow}>
                  <input
                    id="report_link_validity_days"
                    type="number"
                    min={1}
                    max={30}
                    required
                    dir="ltr"
                    disabled={!canEdit}
                    value={reportLinkValidityDays}
                    onChange={(e) =>
                      setReportLinkValidityDays(
                        parseInt(e.target.value, 10) || 1,
                      )
                    }
                    className={`${styles.fieldInput} ${styles.fieldInputNum}`}
                  />
                  <span>{t("settings:tenant.link_validity_unit")}</span>
                </div>
              </div>
            </div>
          </section>

          {canEdit ? (
            <div className={styles.stickyActionBar}>
              <button
                type="button"
                onClick={() => void fetchSettings()}
                disabled={isSaving}
                className={styles.neutralBtn}
              >
                {t("settings:tenant.reset_to_current")}
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className={styles.primaryBtn}
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>
                  {isSaving
                    ? t("common:actions.saving")
                    : t("settings:tenant.save")}
                </span>
              </button>
            </div>
          ) : (
            <div className={styles.readOnlyBar}>
              {t("settings:tenant.read_only")}
            </div>
          )}
        </form>
      )}
    </div>
  );
};
export default TenantSettingsScreen;
