import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { RangeSex, ReferenceRange } from "../types";
import { Notice } from "./CatalogFrame";
import { ConflictNote } from "./ConflictNote";
import { SaveButton, TextField } from "./fields";
import { focusFirstError } from "./focusFirstError";
import {
  DAYS_PER_YEAR,
  SEX_KEY,
  draftErrors,
  draftToFields,
  findConflicts,
  previewLimits,
  toDays,
  type AgeUnit,
  type DraftErrors,
  type DraftField,
  type RangeDraft,
  type RangeFields,
} from "./rangeModel";
import { ZoneStrip } from "./ZoneStrip";
import ui from "./catalog.module.css";
import styles from "./RangeForm.module.css";

const SEXES: readonly RangeSex[] = ["B", "F", "M"];

interface RangeFormProps {
  /** The range being replaced; leave out to add one. */
  editing?: ReferenceRange;
  draft: RangeDraft;
  onDraft: (draft: RangeDraft) => void;
  ranges: ReferenceRange[];
  today: string;
  problem: string | null;
  onSubmit: (fields: RangeFields) => Promise<void>;
  onCancel: () => void;
}

/** Every rule of one range, with a live picture of how results will read. */
export function RangeForm({
  editing,
  draft,
  onDraft,
  ranges,
  today,
  problem,
  onSubmit,
  onCancel,
}: RangeFormProps): JSX.Element {
  const { t } = useTranslation(["settings", "common"]);
  const formRef = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);
  // Saving without a single number is valid (the result is then a word), but
  // more often a slip, so it is asked once.
  const [askedEmpty, setAskedEmpty] = useState(false);

  const set = (change: Partial<RangeDraft>): void => {
    onDraft({ ...draft, ...change });
    // A message goes away once its field is being fixed.
    const touched = Object.keys(change) as (keyof RangeDraft)[];
    if (touched.some((key) => key in errors)) {
      setErrors((previous) => {
        const next = { ...previous };
        for (const key of touched) delete next[key as DraftField];
        return next;
      });
    }
  };
  const errorFor = (key: DraftField): string | undefined => {
    const message = errors[key];
    return message ? t(message) : undefined;
  };

  const fields = draftToFields(draft);
  const conflicts = useMemo(
    () => findConflicts(draftToFields(draft), ranges, editing?.id),
    [draft, editing?.id, ranges],
  );

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (saving) return;
    const found = draftErrors(draft, {
      // Tests answered in words are stored without a unit; leave those be.
      unitRequired: !editing || editing.unit !== "",
      earliestStart: editing?.effective_from,
    });
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirstError(formRef.current);
      return;
    }
    const isEmpty =
      fields.low === null &&
      fields.high === null &&
      fields.critical_low === null &&
      fields.critical_high === null;
    if (isEmpty && !editing && !askedEmpty) {
      setAskedEmpty(true);
      requestAnimationFrame(() => {
        formRef.current
          ?.querySelector<HTMLElement>("[data-first-limit]")
          ?.focus();
      });
      return;
    }
    setSaving(true);
    await onSubmit(fields);
    setSaving(false);
  }

  const ageField = (
    key: "ageMin" | "ageMax",
    unitKey: "ageMinUnit" | "ageMaxUnit",
  ): JSX.Element => (
    <div className={styles.age}>
      <TextField
        label={t(
          key === "ageMin"
            ? "settings:ranges.age_from_label"
            : "settings:ranges.age_to_label",
        )}
        optional={key === "ageMax"}
        value={draft[key]}
        onValue={(value) => set({ [key]: value })}
        inputMode="numeric"
        dir="ltr"
        figure
        error={errorFor(key)}
      />
      <select
        aria-label={t(
          key === "ageMin"
            ? "settings:ranges.age_from_unit_aria"
            : "settings:ranges.age_to_unit_aria",
        )}
        value={draft[unitKey]}
        onChange={(event) =>
          set({ [unitKey]: event.target.value as AgeUnit, [key]: draft[key] })
        }
        className={[ui.input, styles.ageUnit].join(" ")}
      >
        <option value="years">{t("settings:ranges.unit_years")}</option>
        <option value="days">{t("settings:ranges.unit_days")}</option>
      </select>
    </div>
  );

  const maxYears = Number(draft.ageMax);
  const showsBirthdayHint =
    draft.ageMaxUnit === "years" && draft.ageMax.trim() !== "" && maxYears > 0;

  return (
    <form
      ref={formRef}
      noValidate
      aria-labelledby={titleId}
      onSubmit={(event) => void submit(event)}
      className={styles.form}
    >
      <h3 id={titleId} className={styles.title}>
        {t(
          editing
            ? "settings:ranges.form_edit_title"
            : "settings:ranges.form_add_title",
        )}
      </h3>
      {editing ? (
        <p className={styles.lead}>{t("settings:ranges.form_edit_lead")}</p>
      ) : null}
      {problem ? <Notice>{problem}</Notice> : null}

      <fieldset className={styles.group}>
        <legend className={styles.legend}>
          {t("settings:ranges.group_who")}
        </legend>
        <div className={styles.who}>
          <div role="radiogroup" aria-labelledby={`${titleId}-sex-label`}>
            <span id={`${titleId}-sex-label`} className={ui.label}>
              {t("common:labels.sex")}
            </span>
            <div className={styles.segmented}>
              {SEXES.map((sex) => (
                <label key={sex} className={styles.segment}>
                  <input
                    type="radio"
                    name={`${titleId}-sex`}
                    value={sex}
                    checked={draft.sex === sex}
                    onChange={() => set({ sex })}
                    autoFocus={draft.sex === sex}
                    className={ui.srOnly}
                  />
                  <span>{t(SEX_KEY[sex])}</span>
                </label>
              ))}
            </div>
          </div>
          {ageField("ageMin", "ageMinUnit")}
          {ageField("ageMax", "ageMaxUnit")}
        </div>
        <p className={ui.hint}>
          {showsBirthdayHint
            ? t("settings:ranges.age_birthday_hint", {
                count: maxYears,
                days: toDays(draft.ageMax, "years"),
              })
            : t("settings:ranges.age_hint", { days: DAYS_PER_YEAR })}
        </p>
        <ConflictNote
          conflicts={conflicts}
          candidate={fields}
          today={today}
          onFixEnd={(days) => set({ ageMax: String(days), ageMaxUnit: "days" })}
          onFixStart={(startsOn) => set({ startsOn })}
        />
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>
          {t("settings:ranges.group_normal")}
        </legend>
        {askedEmpty && Object.values(previewLimits(draft)).every((v) => !v) ? (
          <Notice tone="warning">
            {t("settings:ranges.empty_limits_note")}
          </Notice>
        ) : null}
        <div className={styles.trio}>
          <TextField
            label={t("settings:ranges.low_label")}
            data-first-limit
            value={draft.low}
            onValue={(low) => set({ low })}
            placeholder={t("settings:ranges.low_placeholder")}
            inputMode="decimal"
            dir="ltr"
            figure
            error={errorFor("low")}
          />
          <TextField
            label={t("settings:ranges.high_label")}
            value={draft.high}
            onValue={(high) => set({ high })}
            placeholder={t("settings:ranges.high_placeholder")}
            inputMode="decimal"
            dir="ltr"
            figure
            error={errorFor("high")}
          />
          <TextField
            label={t("settings:ranges.unit")}
            value={draft.unit}
            onValue={(unit) => set({ unit })}
            placeholder={t("settings:catalog.unit_placeholder")}
            maxLength={64}
            dir="ltr"
            error={errorFor("unit")}
          />
        </div>
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>
          {t("settings:ranges.group_critical")}{" "}
          <span className={ui.optional}>{t("settings:catalog.optional")}</span>
        </legend>
        <div className={styles.trio}>
          <TextField
            label={t("settings:ranges.critical_low_label")}
            value={draft.criticalLow}
            onValue={(criticalLow) => set({ criticalLow })}
            inputMode="decimal"
            dir="ltr"
            figure
            error={errorFor("criticalLow")}
          />
          <TextField
            label={t("settings:ranges.critical_high_label")}
            value={draft.criticalHigh}
            onValue={(criticalHigh) => set({ criticalHigh })}
            inputMode="decimal"
            dir="ltr"
            figure
            error={errorFor("criticalHigh")}
          />
        </div>
        <p className={ui.hint}>{t("settings:ranges.critical_hint")}</p>
      </fieldset>

      <div className={styles.group} aria-live="polite">
        <p className={styles.legend}>{t("settings:ranges.preview_title")}</p>
        <ZoneStrip
          limits={previewLimits(draft)}
          unit={draft.unit.trim()}
          label={t("settings:ranges.preview_title")}
        />
      </div>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>
          {t("settings:ranges.group_dates")}
        </legend>
        <div className={styles.trio}>
          <TextField
            type="date"
            lang="en-GB"
            label={t("settings:ranges.starts_label")}
            value={draft.startsOn}
            min={editing?.effective_from}
            onValue={(startsOn) => set({ startsOn })}
            error={errorFor("startsOn")}
          />
          <TextField
            type="date"
            lang="en-GB"
            label={t("settings:ranges.ends_label")}
            optional
            value={draft.endsOn}
            min={draft.startsOn || undefined}
            onValue={(endsOn) => set({ endsOn })}
            error={errorFor("endsOn")}
          />
        </div>
      </fieldset>

      <div className={styles.actions}>
        <button type="button" onClick={onCancel} className={ui.secondary}>
          {t("settings:ranges.form_back")}
        </button>
        <SaveButton saving={saving}>
          {t("settings:ranges.save_range")}
        </SaveButton>
      </div>
    </form>
  );
}
