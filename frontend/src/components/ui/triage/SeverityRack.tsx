import { useTranslation } from "react-i18next";
import { TriageTube } from "./TriageTube";
import type { TriageTone } from "./triage";
import styles from "./SeverityRack.module.css";

export interface RackLane {
  tone: TriageTone;
  label: string;
  /** What the lane says beside its tubes, e.g. the longest wait. */
  summary: string;
  /** Total from the API; can be larger than `items`. */
  total: number;
  /** Minutes waited per open item, longest first. */
  items: { id: string; minutes: number | null }[];
}

const SLOTS = 8;

/**
 * The severity summary: a specimen rack with one tube per open item, worst
 * lane first. It shows how many and how old in one look, so no figure from
 * the tabs is repeated here.
 */
export function SeverityRack({
  lanes,
  label,
}: {
  lanes: RackLane[];
  label: string;
}): JSX.Element {
  const { t } = useTranslation("reports");
  return (
    <ul className={styles.rack} aria-label={label}>
      {lanes.map((lane) => {
        const shown = lane.items.slice(0, SLOTS);
        const more = lane.total - shown.length;
        return (
          <li
            key={lane.tone}
            className={styles.lane}
            data-testid={`rack-${lane.tone}`}
          >
            <div className={styles.text}>
              <p className={styles.label}>{lane.label}</p>
              <p className={styles.summary}>{lane.summary}</p>
              <span className={styles.srOnly}>
                {t("reports:triage.open_count", { count: lane.total })}
              </span>
            </div>
            <div className={styles.tubes} aria-hidden="true">
              {shown.length === 0 ? (
                <TriageTube tone={lane.tone} size="lg" empty />
              ) : (
                shown.map((item) => (
                  <TriageTube
                    key={item.id}
                    tone={lane.tone}
                    minutes={item.minutes}
                    size="lg"
                  />
                ))
              )}
              {more > 0 ? (
                <bdi dir="ltr" className={styles.more}>
                  +{more}
                </bdi>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
