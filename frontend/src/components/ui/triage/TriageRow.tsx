import type { ReactNode } from "react";
import { TriageTube } from "./TriageTube";
import { WaitChip } from "./WaitChip";
import type { TriageTone } from "./triage";
import styles from "./TriageGroup.module.css";

export interface TriageRowProps {
  tone: TriageTone;
  minutes: number | null;
  /** Who or what is affected: the patient, as a rule. */
  title: ReactNode;
  titleNote?: ReactNode;
  /** What is wrong with it. */
  subject: ReactNode;
  subjectNote?: ReactNode;
  /** Where it is: sample number and branch. */
  place?: ReactNode;
  placeNote?: ReactNode;
  /** The one next step. */
  action: ReactNode;
  testId?: string;
}

/**
 * One line of the bench queue, always read in the same order: how bad, who,
 * what, where, how long, next step.
 */
export function TriageRow({
  tone,
  minutes,
  title,
  titleNote,
  subject,
  subjectNote,
  place,
  placeNote,
  action,
  testId,
}: TriageRowProps): JSX.Element {
  return (
    <li className={styles.row} data-tone={tone} data-testid={testId}>
      <span className={styles.edge}>
        <TriageTube tone={tone} minutes={minutes} size="lg" />
      </span>
      <div className={styles.who}>
        <p className={styles.primary}>{title}</p>
        {titleNote ? <p className={styles.note}>{titleNote}</p> : null}
      </div>
      <div className={styles.what}>
        <p className={styles.subject}>{subject}</p>
        {subjectNote ? <p className={styles.note}>{subjectNote}</p> : null}
      </div>
      <div className={styles.where}>
        {place ? <p className={styles.place}>{place}</p> : null}
        {placeNote ? <p className={styles.note}>{placeNote}</p> : null}
      </div>
      <div className={styles.wait}>
        <WaitChip minutes={minutes} />
      </div>
      <div className={styles.action}>{action}</div>
    </li>
  );
}

/** The card the rows stand in. Name it with its TriageGroupHeader. */
export function TriageList({
  labelledBy,
  children,
}: {
  labelledBy: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <ul className={styles.list} aria-labelledby={labelledBy}>
      {children}
    </ul>
  );
}
