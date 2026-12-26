import type { LucideIcon } from "lucide-react";
import styles from "./TriageGroup.module.css";

/** Names one kind of problem and says what it means in plain words. */
export function TriageGroupHeader({
  id,
  icon: Icon,
  title,
  help,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  help: string;
}): JSX.Element {
  return (
    <div className={styles.header}>
      <Icon className={styles.icon} aria-hidden="true" />
      <h2 id={id} className={styles.title}>
        {title}
      </h2>
      <p className={styles.help}>{help}</p>
    </div>
  );
}
