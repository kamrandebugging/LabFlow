import { useTranslation } from "react-i18next";
import { formatDate } from "../../../lib/format";
import type { ReferenceRange } from "../types";
import { CatalogDialog } from "./CatalogDialog";
import { whoLabel } from "./rangeModel";
import { ZoneStrip } from "./ZoneStrip";
import styles from "../ReferenceRangesManager.module.css";

/** Ranges no longer in use, newest first. For reading only. */
export function RangeHistoryDialog({
  testCode,
  ranges,
  onClose,
}: {
  testCode: string;
  ranges: ReferenceRange[];
  onClose: () => void;
}): JSX.Element {
  const { t } = useTranslation("settings");
  return (
    <CatalogDialog
      title={
        <>
          {t("settings:ranges.history_title")}
          {testCode ? (
            <>
              {": "}
              <bdi dir="ltr">{testCode}</bdi>
            </>
          ) : null}
        </>
      }
      subtitle={t("settings:ranges.history_lead")}
      size="medium"
      onClose={onClose}
      closeLabel={t("settings:ranges.history_close_aria")}
    >
      <ol className={styles.list}>
        {ranges.map((range) => {
          const from = formatDate(range.effective_from);
          const to = formatDate(range.effective_to);
          return (
            <li
              key={range.id}
              className={styles.range}
              data-testid={`history-row-${range.id}`}
            >
              <div className={styles.rangeHead}>
                <h3 className={styles.who}>{whoLabel(range, t)}</h3>
                <p className={styles.when}>
                  {from === to
                    ? t("settings:ranges.used_one_day", { date: from })
                    : t("settings:ranges.used_between", { from, to })}
                </p>
              </div>
              <ZoneStrip
                past
                limits={range}
                unit={range.unit}
                label={whoLabel(range, t)}
              />
              {range.critical_low === null && range.critical_high === null ? (
                <p className={styles.note}>
                  {t("settings:ranges.no_critical_set")}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
    </CatalogDialog>
  );
}
