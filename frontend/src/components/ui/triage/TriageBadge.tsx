import { TriageTube } from "./TriageTube";
import type { TriageTone } from "./triage";
import styles from "./TriageBadge.module.css";

/**
 * The open-item count, carried by a small tube so it is never mistaken for an
 * unread-message count. Renders nothing at zero.
 */
export function TriageBadge({
  count,
  tone,
  label,
  className,
}: {
  count: number;
  tone: TriageTone;
  /** Spoken in place of the bare number. */
  label: string;
  className?: string;
}): JSX.Element | null {
  if (count <= 0) return null;
  return (
    <span
      title={label}
      data-tone={tone}
      className={[styles.badge, className].filter(Boolean).join(" ")}
    >
      <TriageTube tone={tone} size="sm" />
      <bdi dir="ltr" aria-hidden="true">
        {count > 99 ? "99+" : count}
      </bdi>
      <span className={styles.srOnly}>{label}</span>
    </span>
  );
}
