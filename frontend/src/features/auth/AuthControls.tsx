import type { MouseEvent, ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Moon, Sun } from "lucide-react";

import { LanguageSwitcher } from "../../components/LanguageSwitcher";
import { revealThemeChange } from "../../lib/motion";
import { useTheme } from "../../theme/themeContext";
import styles from "./AuthForm.module.css";

/** Language and theme controls in the corner of every auth screen. */
export function AuthControls(): ReactElement {
  const { t } = useTranslation("auth");
  const { resolved, setPreference } = useTheme();
  const next = resolved === "dark" ? "light" : "dark";

  const flip = (event: MouseEvent): void => {
    revealThemeChange(event, () => setPreference(next));
  };

  return (
    <>
      <div className={styles.lang}>
        <LanguageSwitcher compact />
      </div>
      <button
        type="button"
        className={styles.themeButton}
        onClick={flip}
        aria-label={t(`shell.theme_${next}`)}
      >
        {resolved === "dark" ? (
          <Sun size={18} aria-hidden="true" />
        ) : (
          <Moon size={18} aria-hidden="true" />
        )}
      </button>
    </>
  );
}
