/**
 * Settings > Appearance (locked design 1.5).
 *
 * Three theme cards with mini previews (Light / Dark / Match system) wired
 * to the existing ThemeProvider — clicking switches immediately through the
 * circular reveal. Compact tables is a real device preference that tightens
 * row padding in Worklist / Approvals / Reports / Catalog. App Language
 * moved here from the deleted Account & Security page and stays in sync
 * with the header switcher (same i18next instance). All three are
 * device-only preferences: they never touch the backend and never change
 * what patients receive.
 */

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "../../../theme/themeContext";
import { revealThemeChange } from "../../../lib/motion";
import {
  DENSITY_STORAGE_KEY,
  applyDensity,
  storedDensity,
  type Density,
} from "../../../lib/density";
import { VeylaToggle } from "../../../components/ui/VeylaToggle";
import styles from "../TenantSettingsScreen.module.css";

interface ThemeCardDef {
  id: "light" | "dark" | "system";
  icon: React.ReactNode;
}

export const SettingsAppearanceTab: React.FC = () => {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const { preference, setPreference } = useTheme();
  const [density, setDensityState] = useState<Density>(() => storedDensity());

  // Keep <html data-density> in sync if another tab or the header changed it.
  useEffect(() => {
    applyDensity(storedDensity());
  }, []);

  const currentLanguage = i18n.resolvedLanguage?.startsWith("ur") ? "ur" : "en";

  const cards: ThemeCardDef[] = [
    { id: "light", icon: <Sun size={16} aria-hidden="true" /> },
    { id: "dark", icon: <Moon size={16} aria-hidden="true" /> },
    { id: "system", icon: <Monitor size={16} aria-hidden="true" /> },
  ];

  const setCompact = (next: boolean): void => {
    const value: Density = next ? "compact" : "comfortable";
    setDensityState(value);
    applyDensity(value);
    try {
      window.localStorage.setItem(DENSITY_STORAGE_KEY, value);
    } catch {
      // best-effort, like the theme store
    }
  };

  return (
    <section
      className={styles.card}
      aria-labelledby="settings-appearance-head"
      data-testid="settings-appearance"
    >
      <h2 id="settings-appearance-head" className={styles.cardHeading}>
        {t("settings:appearance.theme")}
      </h2>
      <p className={styles.cardSub}>{t("settings:appearance.theme_help")}</p>

      <div
        className={styles.themeGrid}
        role="radiogroup"
        aria-label={t("settings:appearance.theme")}
      >
        {cards.map((card) => {
          const selected = preference === card.id;
          return (
            <button
              key={card.id}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`${styles.themeCard} ${
                selected ? styles.themeCardSelected : ""
              }`}
              onClick={(e) =>
                revealThemeChange(
                  { clientX: e.clientX, clientY: e.clientY },
                  () => setPreference(card.id),
                )
              }
              data-testid={`theme-card-${card.id}`}
            >
              {card.id === "system" ? (
                <span
                  aria-hidden="true"
                  className={`${styles.themePreview} ${styles.pvSystemSplit}`}
                >
                  <span
                    className={`${styles.pvSplitHalf} ${styles.pvLightBase}`}
                  >
                    <span
                      className={`${styles.pvTealBlock} ${styles.pvLightTeal}`}
                    />
                    <span className={styles.pvStack}>
                      <span
                        className={`${styles.pvBarCard} ${styles.pvLightCard}`}
                      />
                      <span className={styles.pvBarBlack} />
                    </span>
                  </span>
                  <span
                    className={`${styles.pvSplitHalf} ${styles.pvDarkBase}`}
                  >
                    <span
                      className={`${styles.pvTealBlock} ${styles.pvDarkTeal}`}
                    />
                    <span className={styles.pvStack}>
                      <span
                        className={`${styles.pvBarCard} ${styles.pvDarkCard}`}
                      />
                      <span className={styles.pvBarWhite} />
                    </span>
                  </span>
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className={`${styles.themePreview} ${
                    card.id === "light" ? styles.pvLightBase : styles.pvDarkBase
                  }`}
                >
                  <span
                    className={`${styles.pvTealBlock} ${
                      card.id === "dark"
                        ? styles.pvDarkTeal
                        : styles.pvLightTeal
                    }`}
                  />
                  <span className={styles.pvStack}>
                    <span
                      className={`${styles.pvBarCard} ${
                        card.id === "dark"
                          ? styles.pvDarkCard
                          : styles.pvLightCard
                      }`}
                    />
                    <span
                      className={
                        card.id === "dark"
                          ? styles.pvBarWhite
                          : styles.pvBarBlack
                      }
                    />
                  </span>
                </span>
              )}
              <span className={styles.themeLabel}>
                {card.icon}
                {t(`settings:appearance.theme_${card.id}`)}
              </span>
            </button>
          );
        })}
      </div>

      <h3 className={styles.sectionTitle}>
        {t("settings:appearance.density")}
      </h3>
      <div className={styles.toggleRow}>
        <div>
          <p className={styles.toggleTitle}>
            {t("settings:appearance.compact")}
          </p>
          <p className={styles.toggleDesc}>
            {t("settings:appearance.compact_help")}
          </p>
        </div>
        <VeylaToggle
          checked={density === "compact"}
          onChange={setCompact}
          label={t("settings:appearance.compact")}
          testId="density-toggle"
        />
      </div>

      <h3 className={styles.sectionTitle}>
        {t("settings:language.app_title")}
      </h3>
      <div className={styles.twoCol}>
        <div>
          <label htmlFor="app_language" className={styles.fieldLabel}>
            {t("settings:language.field")}
          </label>
          <select
            id="app_language"
            value={currentLanguage}
            onChange={(e) =>
              void i18n.changeLanguage(e.target.value === "ur" ? "ur" : "en")
            }
            className={styles.fieldInput}
          >
            <option value="en">{t("settings:language.english")}</option>
            <option value="ur" lang="ur" dir="rtl">
              {t("settings:language.urdu")}
            </option>
          </select>
          <p className={styles.fieldHelp}>{t("settings:language.app_help")}</p>
          <p className={styles.fieldHelp}>
            {t("settings:language.same_as_switcher")}
          </p>
        </div>
      </div>
    </section>
  );
};
