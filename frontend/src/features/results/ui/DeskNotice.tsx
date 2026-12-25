import type { ReactNode } from "react";
import desk from "./desk.module.css";
import styles from "./DeskNotice.module.css";

/** A full-width message in place of content: empty, denied or not found. */
export function DeskNotice({
  icon,
  title,
  body,
  action,
  level = "h1",
}: {
  icon: ReactNode;
  title: string;
  body: ReactNode;
  action?: ReactNode;
  /** h1 when it replaces the page, h2 inside one that has its own title. */
  level?: "h1" | "h2";
}): JSX.Element {
  const Heading = level;
  return (
    <div className={[desk.card, styles.notice].join(" ")}>
      <span className={styles.icon} aria-hidden="true">
        {icon}
      </span>
      <Heading className={styles.title}>{title}</Heading>
      <p className={styles.body}>{body}</p>
      {action}
    </div>
  );
}
