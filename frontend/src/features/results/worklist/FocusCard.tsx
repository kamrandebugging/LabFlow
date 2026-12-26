import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import type { WorklistItem } from "../types";
import { formatCollected } from "../worklistFormat";
import desk from "../ui/desk.module.css";
import { TubeIcon } from "../ui/TubeIcon";
import { WaitMeter } from "../ui/WaitMeter";
import { minutesSince } from "../ui/wait";
import styles from "../WorklistScreen.module.css";
import { SampleAction } from "./SampleAction";
import { StageBadge } from "./StageBadge";
import { TestChips } from "./TestChips";
import { stageOf } from "./worklistModel";

export interface FocusCardProps {
  /** The scanned sample, or the longest-waiting one. */
  item: WorklistItem | undefined;
  scanned: boolean;
  onClearScan: () => void;
  now: number;
  canReceive: boolean;
  receiving: boolean;
  onReceive: (item: WorklistItem) => void;
}

/**
 * The one sample to work on now. It holds the page's only ink button, so the
 * next step is always in the same place whether it was scanned or is simply
 * the oldest in the queue.
 */
export function FocusCard({
  item,
  scanned,
  onClearScan,
  now,
  canReceive,
  receiving,
  onReceive,
}: FocusCardProps): JSX.Element {
  const { t } = useTranslation("results");

  return (
    <section
      className={styles.focusCard}
      aria-labelledby="worklist-focus-title"
    >
      <div className={styles.focusHead}>
        <h2 id="worklist-focus-title" className={styles.focusTitle}>
          {scanned
            ? t("results:worklist.scanned_title")
            : t("results:worklist.next_title")}
        </h2>
        {scanned ? (
          <button type="button" className={desk.quiet} onClick={onClearScan}>
            <X className={desk.icon} aria-hidden="true" />
            <span>{t("results:worklist.scanned_clear")}</span>
          </button>
        ) : null}
      </div>

      {/* Announces a scan without moving focus out of the scan field. */}
      <div aria-live="polite" className={styles.focusBody}>
        {item ? (
          <>
            <div className={styles.focusIdentity}>
              <TubeIcon stage={stageOf(item)} className={styles.focusTube} />
              <div className={styles.minWidth0}>
                <p className={styles.focusPatient}>
                  <bdi dir="ltr">{item.patient_name}</bdi>
                </p>
                <p className={styles.focusCodes}>
                  <bdi dir="ltr">{item.accession_id}</bdi>
                  <bdi dir="ltr">{item.patient_mrn}</bdi>
                </p>
              </div>
            </div>
            <TestChips
              tests={item.tests}
              rejected={item.tests_rejected}
              max={4}
            />
            <div className={styles.focusFoot}>
              <div className={styles.focusWait}>
                {stageOf(item) === "rejected" ? (
                  <StageBadge stage="rejected" />
                ) : (
                  <WaitMeter minutes={minutesSince(item.collected_at, now)} />
                )}
                {item.collected_at ? (
                  <span className={styles.focusCollected}>
                    {t("results:worklist.collected_at")}{" "}
                    <bdi dir="ltr">{formatCollected(item.collected_at)}</bdi>
                  </span>
                ) : null}
              </div>
              <SampleAction
                item={item}
                canReceive={canReceive}
                receiving={receiving}
                onReceive={onReceive}
                emphasis="primary"
              />
            </div>
          </>
        ) : (
          <p className={styles.focusEmpty}>
            {t("results:worklist.next_empty")}
          </p>
        )}
      </div>
    </section>
  );
}
