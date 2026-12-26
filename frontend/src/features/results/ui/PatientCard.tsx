import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import styles from "./PatientCard.module.css";

export interface PatientFact {
  label: string;
  value: ReactNode;
  testId?: string;
}

export interface PatientCardProps {
  name: string;
  sex?: string | null;
  age?: number | null;
  facts: PatientFact[];
  className?: string;
}

/**
 * Whose sample this is. The same mint card sits beside the action on Result
 * Entry, Result Detail and Amend, so identity is checked in one place.
 */
export function PatientCard({
  name,
  sex,
  age,
  facts,
  className,
}: PatientCardProps): JSX.Element {
  const { t } = useTranslation("results");
  const sexLabel =
    sex === "M"
      ? t("results:sex_male")
      : sex === "F"
        ? t("results:sex_female")
        : null;
  // Task 21: a missing date of birth is "Age not recorded", never "0y".
  const ageLabel =
    age === undefined || age === null
      ? t("results:age_not_recorded")
      : t("results:age_short", { age });

  return (
    <section
      className={[styles.card, className].filter(Boolean).join(" ")}
      aria-label={t("results:columns.patient")}
    >
      <p className={styles.name}>
        <bdi dir="ltr">{name || "—"}</bdi>
      </p>
      <p className={styles.meta}>
        {[sexLabel, ageLabel].filter(Boolean).join(", ")}
      </p>
      <dl className={styles.facts}>
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd data-testid={fact.testId}>
              <bdi dir="ltr">{fact.value || "—"}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
