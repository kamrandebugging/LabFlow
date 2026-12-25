import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { TriageTube } from "./TriageTube";
import type { TriageTone } from "./triage";
import styles from "./TriageBellItem.module.css";

export interface TriageBellItemProps {
  tone: TriageTone;
  minutes?: number | null;
  title: ReactNode;
  subject: ReactNode;
  /** A WaitChip, or the time a desk alert was raised. */
  end?: ReactNode;
  /** Where the item opens. Left out when this role has no screen for it. */
  to?: string;
  onOpen: () => void;
}

/** A TriageRow folded for the bell: same edge, same order, whole row opens. */
export function TriageBellItem({
  tone,
  minutes,
  title,
  subject,
  end,
  to,
  onOpen,
}: TriageBellItemProps): JSX.Element {
  const body = (
    <>
      <span className={styles.edge}>
        <TriageTube tone={tone} minutes={minutes} />
      </span>
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>{" "}
        <span className={styles.subject}>{subject}</span>
      </span>{" "}
      {end}
    </>
  );
  return (
    <li className={styles.item} data-tone={tone}>
      {to ? (
        <Link to={to} onClick={onOpen} className={styles.row}>
          {body}
        </Link>
      ) : (
        <div className={styles.row}>{body}</div>
      )}
    </li>
  );
}
