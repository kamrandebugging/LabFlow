import { useTranslation } from "react-i18next";

import { formatDate, formatMoney } from "../../lib/format";
import type { LabFeature, LabStatus } from "./labStatus";
import styles from "./LabNotice.module.css";

/** Why nothing can be saved, or what the Owner still has to pay LabFlow. */
export function LabStatusBanner({
  status,
}: {
  status: LabStatus | undefined;
}): JSX.Element | null {
  const { t, i18n } = useTranslation("common");
  if (!status) return null;

  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const due = status.payment_due;
  const values = due && {
    amount: formatMoney(due.amount, lang),
    due: formatDate(due.due_date),
    from: formatDate(due.read_only_from),
  };
  const lines: string[] = [];
  if (status.maintenance) lines.push(t("lab_status.maintenance"));
  if (status.read_only) {
    lines.push(
      values
        ? t("lab_status.read_only_owner", values)
        : t("lab_status.read_only"),
    );
  } else if (values) {
    lines.push(t("lab_status.payment_due", values));
  }
  if (lines.length === 0) return null;

  return (
    <div role="status" className={styles.banner} data-testid="lab-banner">
      <span
        aria-hidden="true"
        className={`material-symbols-outlined ${styles.icon}`}
      >
        warning
      </span>
      <div>
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </div>
  );
}

/** Shown in place of a page whose feature is switched off for this lab. */
export function FeatureOff({ feature }: { feature: LabFeature }): JSX.Element {
  const { t } = useTranslation("common");
  return (
    <section className={styles.off}>
      <h1>
        {t("lab_status.off_title", {
          feature: t(`lab_status.feature_${feature}`),
        })}
      </h1>
      <p>{t("lab_status.off_body")}</p>
    </section>
  );
}
