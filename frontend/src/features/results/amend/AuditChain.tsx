import { useTranslation } from "react-i18next";
import { isKnownStatus, statusLabel } from "../../../lib/format";
import type { ResultDetailRecord } from "../types";
import desk from "../ui/desk.module.css";
import { formatStamp } from "../worklistFormat";
import styles from "../AmendResultScreen.module.css";

/** Audit actions that are not a status of their own. */
const ACTION_KEYS: Record<string, string> = {
  amendment_created: "results:amend.action_created",
  amendment_rejected: "results:amend.action_rejected",
  critical_notified: "results:amend.action_notified",
};

/**
 * Turn a raw status or audit action into a word the desk recognises. A code
 * such as `RESULTENTERED` or `result.entered` must never reach the screen, so
 * an unknown value is prettified instead of printed raw.
 */
function humanStatus(raw: string, t: (key: string) => string): string {
  const last = raw.trim().toLowerCase().split(".").pop() ?? "";
  for (const word of [last, last.replace(/^result(?=[a-z])/, "")]) {
    if (isKnownStatus("result", word)) {
      // The helper's keys live in the common namespace.
      return statusLabel("result", word, (key) => t(`common:${key}`));
    }
  }
  const action = ACTION_KEYS[last];
  if (action) return t(action);
  const words = last.replace(/[_-]+/g, " ").trim();
  if (!words) return t("common:labels.unknown");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Every version of this result, oldest first. Nothing here can be edited. */
export function AuditChain({
  entries,
}: {
  entries: NonNullable<ResultDetailRecord["audit_history"]>;
}): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  return (
    <section
      className={[desk.card, desk.panel].join(" ")}
      aria-labelledby="chain-title"
    >
      <h2 id="chain-title" className={desk.panelTitle}>
        {t("results:amend.chain_title")}
      </h2>
      {entries.length === 0 ? (
        <p className={desk.hint}>{t("results:amend.empty")}</p>
      ) : (
        <ol className={styles.chain}>
          {entries.map((entry) => (
            <li key={`${entry.version}-${entry.timestamp}`}>
              <p className={styles.chainTop}>
                <bdi dir="ltr" className={styles.chainVersion}>
                  {entry.version}
                </bdi>
                {entry.value ? (
                  <bdi dir="ltr" className={styles.chainValue}>
                    {[entry.value, entry.unit].filter(Boolean).join(" ")}
                  </bdi>
                ) : null}
                <span className={desk.chip}>
                  {humanStatus(entry.status, t)}
                </span>
                <bdi dir="ltr" className={styles.chainTime}>
                  {formatStamp(entry.timestamp)}
                </bdi>
              </p>
              <p className={styles.chainActor}>
                {entry.actor_name ? (
                  <bdi dir="ltr">{entry.actor_name}</bdi>
                ) : (
                  t("results:amend.unknown_actor")
                )}
                {[entry.note, entry.reason].filter(Boolean).map((text) => (
                  <span key={text}>
                    {" · "}
                    <bdi>{text}</bdi>
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
