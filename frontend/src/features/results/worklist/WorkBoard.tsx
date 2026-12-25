import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import type { WorklistItem } from "../types";
import desk from "../ui/desk.module.css";
import { TubeIcon } from "../ui/TubeIcon";
import { WaitMeter } from "../ui/WaitMeter";
import { minutesSince } from "../ui/wait";
import styles from "../WorklistScreen.module.css";
import { EntryProgress } from "./EntryProgress";
import { SampleAction } from "./SampleAction";
import { TestChips } from "./TestChips";
import { WORK_STAGES, benchRank, stageOf, type Stage } from "./worklistModel";

const CARDS_BEFORE_FOLD = 8;

export interface QueueViewProps {
  /** Rows after filtering, oldest first. */
  items: WorklistItem[];
  now: number;
  canReceive: boolean;
  receivingIds: ReadonlySet<string>;
  onReceive: (item: WorklistItem) => void;
}

interface WorkBoardProps extends QueueViewProps {
  /** Full-queue size per stage, so a filtered lane can say "1 of 4". */
  totals: Record<Stage, number>;
}

/** The queue as three lanes in working order: receive, enter, finish. */
export function WorkBoard({
  items,
  totals,
  ...view
}: WorkBoardProps): JSX.Element {
  const byStage = (stage: Stage): WorklistItem[] =>
    items
      .filter((item) => stageOf(item) === stage)
      .sort((a, b) => benchRank(a) - benchRank(b));

  return (
    <>
      <div className={styles.board}>
        {WORK_STAGES.map((stage) => (
          <Lane
            key={stage}
            stage={stage}
            items={byStage(stage)}
            total={totals[stage]}
            {...view}
          />
        ))}
      </div>
      {totals.rejected > 0 ? (
        <RejectedLane
          items={byStage("rejected")}
          total={totals.rejected}
          {...view}
        />
      ) : null}
    </>
  );
}

function LaneCount({
  shown,
  total,
}: {
  shown: number;
  total: number;
}): JSX.Element {
  const { t } = useTranslation("results");
  return (
    <span className={styles.laneCount}>
      {shown === total
        ? total
        : t("results:worklist.lane_filtered", { shown, total })}
    </span>
  );
}

function Lane({
  stage,
  items,
  total,
  now,
  canReceive,
  receivingIds,
  onReceive,
}: QueueViewProps & { stage: Stage; total: number }): JSX.Element {
  const { t } = useTranslation("results");
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? items : items.slice(0, CARDS_BEFORE_FOLD);
  const titleId = `worklist-lane-${stage}`;

  return (
    <section className={styles.lane} aria-labelledby={titleId}>
      <header className={styles.laneHead}>
        <TubeIcon stage={stage} />
        <h2 id={titleId} className={styles.laneTitle}>
          {t(`results:worklist.tab_${stage}`)}
        </h2>
        <LaneCount shown={items.length} total={total} />
      </header>

      {items.length === 0 ? (
        <p className={styles.laneEmpty}>
          {total > 0
            ? t("results:worklist.lane_empty_filtered")
            : t(`results:worklist.lane_empty_${stage}`)}
        </p>
      ) : (
        <ul className={styles.cards}>
          {visible.map((item) => (
            <li key={item.sample_id} className={styles.sampleCard}>
              <div className={styles.cardTop}>
                <div className={styles.minWidth0}>
                  <h3 className={styles.patientName}>
                    <bdi dir="ltr">{item.patient_name}</bdi>
                  </h3>
                  <p className={styles.codes}>
                    <bdi dir="ltr">{item.accession_id}</bdi>
                    <bdi dir="ltr">{item.patient_mrn}</bdi>
                  </p>
                </div>
                <WaitMeter minutes={minutesSince(item.collected_at, now)} />
              </div>
              <TestChips tests={item.tests} rejected={item.tests_rejected} />
              <EntryProgress item={item} />
              <SampleAction
                item={item}
                canReceive={canReceive}
                receiving={receivingIds.has(item.sample_id)}
                onReceive={onReceive}
              />
            </li>
          ))}
        </ul>
      )}

      {items.length > CARDS_BEFORE_FOLD ? (
        <button
          type="button"
          className={desk.quiet}
          aria-expanded={showAll}
          onClick={() => setShowAll((open) => !open)}
        >
          {showAll
            ? t("results:worklist.show_fewer")
            : t("results:worklist.show_all", { count: items.length })}
        </button>
      ) : null}
    </section>
  );
}

/** Rejected samples need no bench work, so they stay folded away. */
function RejectedLane({
  items,
  total,
  ...view
}: QueueViewProps & { total: number }): JSX.Element {
  const { t } = useTranslation("results");
  const [open, setOpen] = useState(false);

  return (
    <section className={styles.rejected}>
      <h2 className={styles.rejectedHeading}>
        <button
          type="button"
          className={styles.rejectedToggle}
          aria-expanded={open}
          aria-controls="worklist-rejected"
          onClick={() => setOpen((value) => !value)}
        >
          <TubeIcon stage="rejected" />
          <span className={styles.laneTitle}>
            {t("results:worklist.tab_rejected")}
          </span>
          <LaneCount shown={items.length} total={total} />
          <ChevronDown
            className={[desk.icon, open ? styles.chevronOpen : ""].join(" ")}
            aria-hidden="true"
          />
        </button>
      </h2>
      <ul id="worklist-rejected" hidden={!open} className={styles.rejectedList}>
        {items.map((item) => (
          <li key={item.sample_id} className={styles.rejectedRow}>
            <div className={styles.minWidth0}>
              <p className={styles.patientName}>
                <bdi dir="ltr">{item.patient_name}</bdi>
              </p>
              <p className={styles.codes}>
                <bdi dir="ltr">{item.accession_id}</bdi>
                <bdi dir="ltr">{item.patient_mrn}</bdi>
              </p>
            </div>
            <TestChips tests={item.tests} />
            <SampleAction
              item={item}
              canReceive={view.canReceive}
              receiving={false}
              onReceive={view.onReceive}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
