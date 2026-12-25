import { useTranslation } from "react-i18next";
import { RotateCcw } from "lucide-react";
import desk from "../ui/desk.module.css";
import styles from "../WorklistScreen.module.css";

/**
 * Ordered tests as chips; long panels fold into "+N more" with full names.
 * Rejected tests are never folded away: they come first, marked, with the next
 * step in words.
 */
export function TestChips({
  tests,
  rejected = [],
  max = 3,
}: {
  tests: string[];
  rejected?: string[] | undefined;
  max?: number;
}): JSX.Element {
  const { t } = useTranslation("results");
  if (tests.length === 0) {
    return (
      <span className={styles.muted}>{t("results:worklist.no_tests")}</span>
    );
  }
  // One left over is shown rather than replaced by "+1 more".
  const rest = tests.filter((name) => !rejected.includes(name));
  const room = Math.max(max - rejected.length, 0);
  const shown = rest.length <= room + 1 ? rest : rest.slice(0, room);
  const hidden = rest.slice(shown.length);
  return (
    <span className={styles.chips}>
      {rejected.length > 0 ? (
        <span className={styles.repeatNote}>
          {t("results:worklist.repeat_note", { count: rejected.length })}
        </span>
      ) : null}
      {rejected.map((name) => (
        <span key={name} className={[desk.chip, styles.repeatChip].join(" ")}>
          <RotateCcw className={styles.repeatIcon} aria-hidden="true" />
          <bdi dir="ltr">{name}</bdi>
        </span>
      ))}
      {shown.map((name, index) => (
        <span key={`${name}-${index}`} className={desk.chip}>
          <bdi dir="ltr">{name}</bdi>
        </span>
      ))}
      {hidden.length > 0 ? (
        <span className={desk.chip} title={hidden.join(", ")}>
          {t("results:worklist.more_tests", { count: hidden.length })}
        </span>
      ) : null}
    </span>
  );
}
