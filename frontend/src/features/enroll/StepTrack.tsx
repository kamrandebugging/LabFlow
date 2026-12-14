import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";

import { STEPS, type EnrollStep } from "./steps";
import styles from "./EnrollScreen.module.css";

/** Five steps with one pill that stretches as it moves to the current one. */
export function StepTrack({ step }: { step: EnrollStep }): ReactElement {
  const { t } = useTranslation("auth");
  const current = STEPS.indexOf(step);

  return (
    <ol className={styles.track} aria-label={t("join.steps_aria")}>
      <li
        aria-hidden="true"
        className={styles.pillSlot}
        style={{ insetInlineStart: `${current * (100 / STEPS.length)}%` }}
      >
        <span key={step} className={styles.pill} />
      </li>
      {STEPS.map((name, index) => {
        const state =
          index < current
            ? styles.stepDone
            : index === current
              ? styles.stepCurrent
              : "";
        return (
          <li
            key={name}
            className={`${styles.stepName} ${state}`}
            aria-current={index === current ? "step" : undefined}
          >
            {t(`join.step_${name}`)}
          </li>
        );
      })}
    </ol>
  );
}
