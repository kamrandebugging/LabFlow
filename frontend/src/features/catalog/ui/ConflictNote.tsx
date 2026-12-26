import { useTranslation } from "react-i18next";
import { formatDate } from "../../../lib/format";
import type { ReferenceRange } from "../types";
import { Notice } from "./CatalogFrame";
import {
  isSameGroup,
  wayForward,
  whoLabel,
  type RangeWindow,
} from "./rangeModel";
import ui from "./catalog.module.css";

/**
 * Names the ranges that already cover these patients, before anything is sent.
 * It never blocks saving: the server is the judge.
 */
export function ConflictNote({
  conflicts,
  candidate,
  today,
  onFixEnd,
  onFixStart,
}: {
  conflicts: ReferenceRange[];
  candidate: RangeWindow;
  today: string;
  onFixEnd?: (days: number) => void;
  onFixStart?: (date: string) => void;
}): JSX.Element | null {
  const { t } = useTranslation("settings");
  if (conflicts.length === 0) return null;
  const way = wayForward(candidate, conflicts, today);
  // Its own earlier version, replaced today: naming it would only confuse.
  const changedToday =
    way.kind === "start_later" &&
    conflicts.every((range) => isSameGroup(range, candidate));
  const names = [...new Set(conflicts.map((range) => whoLabel(range, t)))];

  return (
    <Notice tone="warning">
      {changedToday
        ? t("settings:ranges.conflict_changed_today")
        : t("settings:ranges.conflict_title", {
            count: names.length,
            names: names.join(t("settings:ranges.list_separator")),
          })}
      {way.kind === "end_earlier" ? (
        <p>{t("settings:ranges.conflict_end_earlier")}</p>
      ) : way.kind === "start_later" ? (
        <p>
          {t(
            changedToday
              ? "settings:ranges.conflict_next_day"
              : "settings:ranges.conflict_start_later",
            {
              date: formatDate(way.date),
            },
          )}
        </p>
      ) : (
        <p>{t("settings:ranges.conflict_stop_first")}</p>
      )}
      {way.kind === "end_earlier" && onFixEnd ? (
        <p>
          <button
            type="button"
            onClick={() => onFixEnd(way.days)}
            className={ui.secondary}
          >
            {t("settings:ranges.conflict_fix_end")}
          </button>
        </p>
      ) : null}
      {way.kind === "start_later" && onFixStart ? (
        <p>
          <button
            type="button"
            onClick={() => onFixStart(way.date)}
            className={ui.secondary}
          >
            {t("settings:ranges.conflict_fix_start", {
              date: formatDate(way.date),
            })}
          </button>
        </p>
      ) : null}
    </Notice>
  );
}
