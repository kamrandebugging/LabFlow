import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { cx } from "./inboxText";
import styles from "./InboxScreen.module.css";

export function Icon({
  name,
  flip,
}: {
  name: string;
  /** Arrows point the other way in Urdu. */
  flip?: boolean;
}): JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "material-symbols-outlined",
        styles.icon,
        flip && "rtl:-scale-x-100",
      )}
    >
      {name}
    </span>
  );
}

/** Flat grey blocks; nothing moves. */
export function Skeleton({ rows }: { rows: number }): JSX.Element {
  const { t } = useTranslation("inbox");
  return (
    <div role="status" className={styles.skeletons}>
      <span className="sr-only">{t("loading")}</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} aria-hidden="true" className={styles.skeleton} />
      ))}
    </div>
  );
}

export function Notice({
  icon,
  title,
  children,
}: {
  icon: string;
  title: string;
  children?: ReactNode;
}): JSX.Element {
  return (
    <div className={styles.notice}>
      <Icon name={icon} />
      <p className={styles.noticeTitle}>{title}</p>
      {children}
    </div>
  );
}
