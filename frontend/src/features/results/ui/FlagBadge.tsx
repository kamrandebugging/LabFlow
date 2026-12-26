import { useTranslation } from "react-i18next";
import { FLAG_ICON, type FlagTone } from "./flags";
import styles from "./FlagBadge.module.css";

/** A result flag as icon plus word, so it reads without colour. */
export function FlagBadge({ tone }: { tone: FlagTone }): JSX.Element {
  const { t } = useTranslation("common");
  const Icon = FLAG_ICON[tone];
  return (
    <span className={[styles.flag, styles[tone]].join(" ")}>
      <Icon className={styles.icon} aria-hidden="true" />
      <span>{t(`common:status.flag.${tone}`)}</span>
    </span>
  );
}
