/**
 * Settings — locked Veyla design (Admin Foundation, Screen 1).
 *
 * ONE screen, six tabs: Profile · Workspace · Alerts · Appearance · Data ·
 * Security. The tab lives in the URL (?tab=...) so it is deep-linkable and
 * so the deleted Account & Security page can redirect into it
 * (/settings/account -> /settings/tenant?tab=security). Switching tabs only
 * changes the query string, so the shell's page transition never replays.
 *
 * One white card per tab, black Save bottom-right (where a save exists);
 * every number and label comes from the real backend. No demo data.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { AlertCircle, X } from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { messageForError } from "../../lib/errors";
import { ResultsToastHost } from "../results/ResultsToastHost";
import { settingsService } from "./settingsService";
import styles from "./TenantSettingsScreen.module.css";
import { SettingsProfileTab } from "./tabs/SettingsProfileTab";
import { SettingsWorkspaceTab } from "./tabs/SettingsWorkspaceTab";
import { SettingsAlertsTab } from "./tabs/SettingsAlertsTab";
import { SettingsAppearanceTab } from "./tabs/SettingsAppearanceTab";
import { SettingsDataTab } from "./tabs/SettingsDataTab";
import { SettingsSecurityTab } from "./tabs/SettingsSecurityTab";

export const SETTINGS_TABS = [
  "profile",
  "workspace",
  "alerts",
  "appearance",
  "data",
  "security",
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number];

export interface SettingEntry {
  value: unknown;
  default: unknown;
  type: string;
  description: string;
}

export type SettingsMap = Record<string, SettingEntry>;

/** Shared plumbing passed to every tab that reads/writes tenant settings. */
export interface SettingsHub {
  settings: SettingsMap | null;
  canEdit: boolean;
  refresh: () => Promise<void>;
  /** Persist one or more keys; true on success (already toasted by callers
   * that need their own message). */
  save: (updates: Record<string, string>) => Promise<boolean>;
}

export const TenantSettingsScreen: React.FC = () => {
  const { t } = useTranslation(["settings", "common"]);
  const user = useAuthStore((s) => s.user);
  const canEdit = user?.role === "owner" || user?.role === "manager";

  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: SettingsTab = (SETTINGS_TABS as readonly string[]).includes(
    rawTab ?? "",
  )
    ? (rawTab as SettingsTab)
    : "profile";

  const [settings, setSettings] = useState<SettingsMap | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      setSettings(await settingsService.getSettings());
    } catch (err: unknown) {
      setErrorMsg(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = useCallback(
    async (updates: Record<string, string>): Promise<boolean> => {
      if (!canEdit) return false;
      try {
        await settingsService.updateSettings(updates);
        await refresh();
        return true;
      } catch (err: unknown) {
        setErrorMsg(
          messageForError(err, (key, options) => t(`common:${key}`, options)),
        );
        return false;
      }
    },
    [canEdit, refresh, t],
  );

  const hub: SettingsHub = useMemo(
    () => ({ settings, canEdit, refresh, save }),
    [settings, canEdit, refresh, save],
  );

  /* The real lab name: brand_display_name falls back to the tenant name
     server-side, so this value is always the tenant lab's name — never a
     demo word and never "LabFlow". */
  const labName =
    typeof settings?.brand_display_name?.value === "string" &&
    settings.brand_display_name.value.trim()
      ? settings.brand_display_name.value.trim()
      : "";

  const selectTab = (tab: SettingsTab): void => {
    setErrorMsg(null);
    const next = new URLSearchParams(searchParams);
    next.set("tab", tab);
    setSearchParams(next, { replace: false });
  };

  return (
    <div className={styles.page}>
      <ResultsToastHost />

      <header>
        <h1 className={styles.pageTitle}>{t("settings:screen.title")}</h1>
        <p className={styles.pageSubtitle}>
          {t("settings:screen.subtitle", {
            lab: labName || t("settings:screen.lab_fallback"),
          })}
        </p>
      </header>

      <nav
        className={styles.tabRow}
        aria-label={t("settings:screen.tabs_aria")}
      >
        {SETTINGS_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            className={`${styles.tab} ${
              activeTab === tab ? styles.tabActive : ""
            }`}
            onClick={() => selectTab(tab)}
          >
            {t(`settings:screen.tab_${tab}`)}
          </button>
        ))}
      </nav>

      {errorMsg && (
        <div role="alert" className={styles.errorCard}>
          <AlertCircle size={20} aria-hidden="true" />
          <div style={{ flex: 1 }}>
            <strong>{t("settings:tenant.error_title")}</strong>
            <div>{errorMsg}</div>
          </div>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={t("common:actions.close")}
            onClick={() => setErrorMsg(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {isLoading && settings === null ? (
        <div className={styles.skeletonCard} aria-hidden="true">
          <div className={styles.skeletonLine} />
          <div className={styles.skeletonLine} />
          <div className={styles.skeletonLine} />
        </div>
      ) : (
        <>
          {activeTab === "profile" ? <SettingsProfileTab /> : null}
          {activeTab === "workspace" ? (
            <SettingsWorkspaceTab hub={hub} />
          ) : null}
          {activeTab === "alerts" ? <SettingsAlertsTab hub={hub} /> : null}
          {activeTab === "appearance" ? <SettingsAppearanceTab /> : null}
          {activeTab === "data" ? <SettingsDataTab hub={hub} /> : null}
          {activeTab === "security" ? <SettingsSecurityTab /> : null}
        </>
      )}
    </div>
  );
};

export default TenantSettingsScreen;
