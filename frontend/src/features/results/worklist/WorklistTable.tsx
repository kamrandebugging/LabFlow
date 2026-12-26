import { useTranslation } from "react-i18next";
import { formatCollected } from "../worklistFormat";
import { WaitMeter } from "../ui/WaitMeter";
import { minutesSince } from "../ui/wait";
import styles from "../WorklistScreen.module.css";
import { EntryProgress } from "./EntryProgress";
import { SampleAction } from "./SampleAction";
import { StageBadge } from "./StageBadge";
import { TestChips } from "./TestChips";
import type { QueueViewProps } from "./WorkBoard";
import { stageOf } from "./worklistModel";

/** The same queue as dense rows, for scanning a long list. */
export function WorklistTable({
  items,
  now,
  canReceive,
  receivingIds,
  onReceive,
}: QueueViewProps): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{t("results:columns.patient")}</th>
            <th scope="col">{t("results:columns.accession")}</th>
            <th scope="col">{t("results:columns.test")}</th>
            <th scope="col">{t("results:columns.collected")}</th>
            <th scope="col">{t("results:columns.waiting")}</th>
            <th scope="col">{t("common:labels.status")}</th>
            <th scope="col">{t("results:columns.action")}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const stage = stageOf(item);
            return (
              <tr key={item.sample_id}>
                <td>
                  <span className={styles.patientName}>
                    <bdi dir="ltr">{item.patient_name}</bdi>
                  </span>
                  <span className={styles.codes}>
                    <bdi dir="ltr">{item.patient_mrn}</bdi>
                  </span>
                </td>
                <td className={styles.accession}>
                  <bdi dir="ltr">{item.accession_id}</bdi>
                </td>
                <td>
                  <TestChips
                    tests={item.tests}
                    rejected={item.tests_rejected}
                    max={2}
                  />
                </td>
                <td className={styles.nowrap}>
                  {item.collected_at ? (
                    <bdi dir="ltr">{formatCollected(item.collected_at)}</bdi>
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  {stage === "rejected" ? (
                    "—"
                  ) : (
                    <WaitMeter minutes={minutesSince(item.collected_at, now)} />
                  )}
                </td>
                <td>
                  <StageBadge stage={stage} />
                  <EntryProgress item={item} />
                </td>
                <td className={styles.actionCell}>
                  <SampleAction
                    item={item}
                    canReceive={canReceive}
                    receiving={receivingIds.has(item.sample_id)}
                    onReceive={onReceive}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
