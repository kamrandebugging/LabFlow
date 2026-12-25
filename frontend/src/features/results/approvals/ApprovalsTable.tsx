import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight } from "lucide-react";
import type { ApprovalQueueItem } from "../types";
import desk from "../ui/desk.module.css";
import { FlagBadge } from "../ui/FlagBadge";
import { directionTone, flagTone } from "../ui/flags";
import { isWordedRange, parseNumber, parseRange } from "../ui/gauge";
import { RangeGauge } from "../ui/RangeGauge";
import { WaitMeter } from "../ui/WaitMeter";
import styles from "../ApprovalsQueueScreen.module.css";
import { waitingMinutes } from "./waiting";

/**
 * Entered results, most urgent first. There is no approve button here on
 * purpose: approval needs the range review on the result page.
 */
export function ApprovalsTable({
  items,
  onReject,
}: {
  items: ApprovalQueueItem[];
  onReject: (item: ApprovalQueueItem) => void;
}): JSX.Element {
  const { t } = useTranslation("results");
  return (
    <div className={[desk.card, styles.tableCard].join(" ")}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{t("results:columns.patient")}</th>
            <th scope="col">{t("results:columns.test")}</th>
            <th scope="col">{t("results:columns.value_flag")}</th>
            <th scope="col">{t("results:columns.reference")}</th>
            <th scope="col">{t("results:columns.waiting")}</th>
            <th scope="col">{t("results:columns.action")}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <ApprovalRow
              key={item.result_id}
              item={item}
              onReject={() => onReject(item)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ApprovalRow({
  item,
  onReject,
}: {
  item: ApprovalQueueItem;
  onReject: () => void;
}): JSX.Element {
  const { t } = useTranslation("results");
  const tone = flagTone(item.flag, item.is_critical);
  const direction = tone === "critical" ? directionTone(item.flag) : null;
  const range = parseRange(item.matched_range);

  return (
    <tr
      className={item.is_critical ? styles.rowCritical : undefined}
      data-testid={`approval-row-${item.result_id}`}
      data-critical={item.is_critical ? "true" : "false"}
    >
      <td className={styles.cellPatient}>
        <span className={styles.strong}>
          <bdi dir="ltr">{item.patient_name}</bdi>
        </span>
        <span className={styles.codes}>
          <bdi dir="ltr">{item.accession_id}</bdi>
          <bdi dir="ltr">{item.patient_mrn}</bdi>
        </span>
      </td>
      <td className={styles.cellTest}>
        <span className={styles.strong}>
          <bdi dir="ltr">{item.test_name}</bdi>
        </span>
        {item.is_amendment ? (
          <span className={desk.chip}>{t("results:amendment")}</span>
        ) : null}
        {item.specimen_type ? (
          <span className={styles.codes}>
            <bdi dir="ltr">{item.specimen_type}</bdi>
          </span>
        ) : null}
      </td>
      <td className={styles.cellValue}>
        <span className={styles.value}>
          <bdi dir="ltr">
            {item.unit ? `${item.value} ${item.unit}` : item.value}
          </bdi>
        </span>
        <span className={styles.flags}>
          {tone ? <FlagBadge tone={tone} /> : null}
          {direction ? <FlagBadge tone={direction} /> : null}
        </span>
      </td>
      <td className={styles.cellRange}>
        {range ? (
          <>
            <RangeGauge
              range={range}
              value={parseNumber(item.value)}
              tone={tone}
              label={t("results:detail.range_bar_aria", {
                value: item.value,
                low: range.low,
                high: range.high,
              })}
            />
            <span className={styles.rangeText}>
              <bdi dir="ltr">{item.matched_range}</bdi>
            </span>
          </>
        ) : (
          <span className={styles.rangeText}>
            {isWordedRange(item.matched_range) ? (
              t("results:worded_range")
            ) : item.matched_range ? (
              <bdi dir="ltr">{item.matched_range}</bdi>
            ) : (
              t("results:approvals.no_range")
            )}
          </span>
        )}
      </td>
      <td className={styles.cellWait}>
        <WaitMeter minutes={waitingMinutes(item.waiting_time)} />
      </td>
      <td className={styles.cellAction}>
        <div className={styles.actions}>
          <Link
            to={`/results/${item.result_id}`}
            aria-label={t("results:approvals.review_approve_aria", {
              test: item.test_name,
              patient: item.patient_name,
            })}
            className={desk.secondary}
          >
            <span>{t("results:approvals.review")}</span>
            <ArrowRight
              className={[desk.icon, "rtl:rotate-180"].join(" ")}
              aria-hidden="true"
            />
          </Link>
          <button
            type="button"
            onClick={onReject}
            className={[desk.quiet, styles.rejectButton].join(" ")}
          >
            {t("results:approvals.reject")}
          </button>
        </div>
      </td>
    </tr>
  );
}
