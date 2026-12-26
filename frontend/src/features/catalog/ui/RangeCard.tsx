import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { formatDate } from "../../../lib/format";
import type { ReferenceRange } from "../types";
import { Notice } from "./CatalogFrame";
import { ConflictNote } from "./ConflictNote";
import { SaveButton, TextField } from "./fields";
import { focusFirstError } from "./focusFirstError";
import {
  findConflicts,
  isFallbackOnly,
  isSameGroup,
  limitErrors,
  previewLimits,
  trimNumber,
  whoLabel,
  type DraftErrors,
} from "./rangeModel";
import { ZoneStrip } from "./ZoneStrip";
import ui from "./catalog.module.css";
import styles from "../ReferenceRangesManager.module.css";

export type RangePanel = "critical" | "stop";

interface RangeCardProps {
  range: ReferenceRange;
  /** Every row the server holds, past ones too: it checks against them all. */
  ranges: ReferenceRange[];
  current: ReferenceRange[];
  today: string;
  /** What is open under the strip, if anything. */
  open: RangePanel | null;
  saving: boolean;
  problem: string | null;
  onEdit: () => void;
  onOpen: (panel: RangePanel) => void;
  onClose: () => void;
  /** startsOn is only given when the change cannot start today. */
  onSaveCritical: (low: string, high: string, startsOn?: string) => void;
  onStop: () => void;
}

/** One range in use: who it is for, its bands, and what can be done to it. */
export function RangeCard({
  range,
  ranges,
  current,
  today,
  open,
  saving,
  problem,
  onEdit,
  onOpen,
  onClose,
  onSaveCritical,
  onStop,
}: RangeCardProps): JSX.Element {
  const { t } = useTranslation(["settings", "common"]);
  const [low, setLow] = useState("");
  const [high, setHigh] = useState("");
  const [startsOn, setStartsOn] = useState<string | undefined>();
  const [errors, setErrors] = useState<DraftErrors>({});
  const formRef = useRef<HTMLFormElement>(null);

  const who = whoLabel(range, t);
  const headingId = `range-${range.id}`;
  const hasCritical =
    range.critical_low !== null || range.critical_high !== null;
  const startsLater = range.effective_from > today;
  // Its replacement is already waiting: change that one, not this.
  const isBeingReplaced =
    range.effective_to !== null &&
    current.some(
      (other) =>
        isSameGroup(other, range) &&
        other.effective_from > range.effective_from,
    );
  const draft = {
    low: range.low ?? "",
    high: range.high ?? "",
    criticalLow: low,
    criticalHigh: high,
  };
  const preview = previewLimits(draft);
  // The replacement starts today, so that is the window the server checks.
  const candidate = {
    ...range,
    effective_from: startsOn ?? (startsLater ? range.effective_from : today),
  };

  const when = startsLater
    ? t("settings:ranges.starts", { date: formatDate(range.effective_from) })
    : range.effective_to === today
      ? t("settings:ranges.stops_today")
      : range.effective_to
        ? t("settings:ranges.used_until", {
            date: formatDate(range.effective_to),
          })
        : t("settings:ranges.used_since", {
            date: formatDate(range.effective_from),
          });

  function submitCritical(event: FormEvent): void {
    event.preventDefault();
    if (saving) return;
    const found = limitErrors(draft);
    setErrors(found);
    if (found.criticalLow || found.criticalHigh) {
      focusFirstError(formRef.current);
      return;
    }
    onSaveCritical(low.trim(), high.trim(), startsOn);
  }

  return (
    <li
      className={styles.range}
      data-testid={`range-row-${range.id}`}
      data-range={range.id}
      aria-labelledby={headingId}
    >
      <div className={styles.rangeHead}>
        <h3 id={headingId} className={styles.who}>
          {who}
        </h3>
        <p className={styles.when} data-later={startsLater || undefined}>
          {when}
        </p>
      </div>
      {isFallbackOnly(range, current, today) ? (
        <p className={styles.note}>{t("settings:ranges.fallback_note")}</p>
      ) : null}

      <ZoneStrip
        limits={
          open === "critical"
            ? {
                ...range,
                critical_low: preview.critical_low,
                critical_high: preview.critical_high,
              }
            : range
        }
        unit={range.unit}
        label={who}
      />

      {open === "critical" ? (
        <form
          ref={formRef}
          noValidate
          onSubmit={submitCritical}
          aria-label={t("settings:ranges.critical_form_aria", { who })}
          className={styles.inline}
        >
          {problem ? <Notice>{problem}</Notice> : null}
          <ConflictNote
            conflicts={findConflicts(candidate, ranges, range.id)}
            candidate={candidate}
            today={today}
            onFixStart={setStartsOn}
          />
          <div className={styles.criticalFields}>
            <TextField
              label={t("settings:ranges.critical_low_label")}
              value={low}
              onValue={setLow}
              inputMode="decimal"
              dir="ltr"
              figure
              autoFocus
              error={errors.criticalLow ? t(errors.criticalLow) : undefined}
            />
            <TextField
              label={t("settings:ranges.critical_high_label")}
              value={high}
              onValue={setHigh}
              inputMode="decimal"
              dir="ltr"
              figure
              error={errors.criticalHigh ? t(errors.criticalHigh) : undefined}
            />
          </div>
          <p className={ui.hint}>
            {t("settings:ranges.critical_edit_hint")}{" "}
            {candidate.effective_from > today
              ? t("settings:ranges.critical_starts_later", {
                  date: formatDate(candidate.effective_from),
                })
              : t("settings:ranges.critical_starts_today")}
          </p>
          <div className={styles.actions}>
            <SaveButton saving={saving}>
              {t("settings:ranges.critical_save")}
            </SaveButton>
            <button type="button" onClick={onClose} className={ui.secondary}>
              {t("common:actions.cancel")}
            </button>
          </div>
        </form>
      ) : open === "stop" ? (
        <div
          role="group"
          aria-label={t("settings:ranges.stop_title")}
          className={styles.inline}
        >
          {problem ? <Notice>{problem}</Notice> : null}
          <p className={styles.stopTitle}>{t("settings:ranges.stop_title")}</p>
          <p className={styles.note}>{t("settings:ranges.stop_body")}</p>
          <div className={styles.actions}>
            <button
              type="button"
              autoFocus
              onClick={onClose}
              className={ui.secondary}
            >
              {t("settings:ranges.stop_cancel")}
            </button>
            <button
              type="button"
              onClick={onStop}
              aria-disabled={saving || undefined}
              className={ui.dangerFill}
            >
              {t("settings:ranges.stop_confirm")}
            </button>
          </div>
        </div>
      ) : isBeingReplaced ? null : (
        <div className={styles.actions}>
          <button
            type="button"
            data-action="edit"
            onClick={onEdit}
            className={ui.secondary}
          >
            {t("settings:ranges.edit_range")}
            <span className={ui.srOnly}> {who}</span>
          </button>
          <button
            type="button"
            data-action="critical"
            onClick={() => {
              setLow(trimNumber(range.critical_low) ?? "");
              setHigh(trimNumber(range.critical_high) ?? "");
              setErrors({});
              setStartsOn(undefined);
              onOpen("critical");
            }}
            className={ui.secondary}
          >
            {t(
              hasCritical
                ? "settings:ranges.edit_critical_btn"
                : "settings:ranges.set_critical_btn",
            )}
            <span className={ui.srOnly}> {who}</span>
          </button>
          {/* A range that has not started cannot end today: edit it instead. */}
          {!range.effective_to && !startsLater ? (
            <button
              type="button"
              data-action="stop"
              onClick={() => onOpen("stop")}
              className={[ui.quiet, styles.stop].join(" ")}
            >
              {t("settings:ranges.retire_btn")}
              <span className={ui.srOnly}> {who}</span>
            </button>
          ) : null}
        </div>
      )}
    </li>
  );
}
