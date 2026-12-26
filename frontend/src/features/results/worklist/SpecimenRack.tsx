import { useTranslation } from "react-i18next";
import type { WorklistItem } from "../types";
import { TubeIcon } from "../ui/TubeIcon";
import { minutesSince } from "../ui/wait";
import styles from "../WorklistScreen.module.css";
import {
  WAIT_BANDS,
  WORK_STAGES,
  bandOf,
  isPending,
  stageOf,
  type WaitBandId,
} from "./worklistModel";

const TUBES_PER_SLOT = 8;

export interface SpecimenRackProps {
  /** The whole queue: the rack never shrinks with the filters. */
  items: WorklistItem[];
  now: number;
  activeBand: WaitBandId | "all";
  onSelectBand: (band: WaitBandId | "all") => void;
}

/**
 * Every pending specimen, racked by how long it has waited. Pressing a slot
 * narrows the queue below to those tubes; pressing it again clears it.
 */
export function SpecimenRack({
  items,
  now,
  activeBand,
  onSelectBand,
}: SpecimenRackProps): JSX.Element {
  const { t } = useTranslation("results");
  const pending = items.filter(isPending);

  return (
    <section className={styles.rackCard} aria-labelledby="worklist-rack-title">
      <div className={styles.rackHead}>
        <h2 id="worklist-rack-title" className={styles.rackTitle}>
          <span>{t("results:worklist.kpi_total")}</span>{" "}
          <span className={styles.rackTotal}>{pending.length}</span>
        </h2>
        <ul className={styles.legend}>
          {WORK_STAGES.map((stage) => (
            <li key={stage}>
              <TubeIcon stage={stage} className={styles.legendTube} />
              {t(`results:worklist.tab_${stage}`)}
            </li>
          ))}
        </ul>
      </div>

      <div
        className={styles.rack}
        role="group"
        aria-label={t("results:worklist.rack_aria")}
      >
        {WAIT_BANDS.map((band) => {
          const tubes = pending.filter(
            (item) => bandOf(minutesSince(item.collected_at, now)) === band.id,
          );
          const isActive = activeBand === band.id;
          const isLate = band.from >= 120 && tubes.length > 0;
          return (
            <button
              key={band.id}
              type="button"
              aria-pressed={isActive}
              disabled={tubes.length === 0 && !isActive}
              onClick={() => onSelectBand(isActive ? "all" : band.id)}
              className={[
                styles.slot,
                isLate ? styles.slotLate : "",
                isActive ? styles.slotActive : "",
              ].join(" ")}
            >
              <span className={styles.tubes} aria-hidden="true">
                {tubes.slice(0, TUBES_PER_SLOT).map((item) => (
                  <TubeIcon key={item.sample_id} stage={stageOf(item)} />
                ))}
                {tubes.length > TUBES_PER_SLOT ? (
                  <span className={styles.tubesMore}>
                    +{tubes.length - TUBES_PER_SLOT}
                  </span>
                ) : null}
              </span>
              <span className={styles.slotLabel}>
                <span className={styles.slotCount}>{tubes.length}</span>{" "}
                {t(`results:worklist.band_${band.id}`)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
