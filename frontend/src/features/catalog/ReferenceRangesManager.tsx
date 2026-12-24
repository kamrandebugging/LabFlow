import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Trans, useTranslation } from "react-i18next";
import { businessTodayIso } from "../billing/dayCloseDefaults";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  History,
  Pencil,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { messageForError } from "../../lib/errors";
import { pushSuccessToast } from "../results/resultsNotifications";
import { catalogService } from "./catalogService";
import type { RangeSex, ReferenceRange } from "./types";
import styles from "./ReferenceRangesManager.module.css";

interface ReferenceRangesManagerProps {
  testId: string;
  testCode?: string;
  testUnit?: string | null;
  onRangesChanged?: () => void;
  service?: typeof catalogService;
}

const SEX_OPTIONS: readonly { value: RangeSex; slug: string }[] = [
  { value: "B", slug: "both" },
  { value: "F", slug: "female" },
  { value: "M", slug: "male" },
] as const;

const SEX_SLUGS: Record<RangeSex, string> = {
  M: "male",
  F: "female",
  B: "both",
};

const DAYS_PER_YEAR = 365;

function formatAgeBandYears(
  minDays: number,
  maxDays: number | null,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  if (minDays === 0 && maxDays === null) {
    return t("settings:ranges.age_all");
  }
  const minYears = Math.round(minDays / DAYS_PER_YEAR);
  if (maxDays === null) {
    if (minYears === 18) {
      return t("settings:ranges.age_adults_18_plus");
    }
    return t("settings:ranges.age_plus_years", { min: minYears });
  }
  const maxYears = Math.round(maxDays / DAYS_PER_YEAR);
  return t("settings:ranges.age_years_range", {
    min: minYears,
    max: maxYears,
  });
}

function formatEffectiveHuman(
  effectiveFrom: string,
  effectiveTo: string | null,
  _locale: string,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  const fmtDate = (iso: string): string => {
    const parsed = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return iso;
    return parsed.toLocaleDateString("en-GB", {
      timeZone: "Asia/Karachi",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };
  const fromStr = fmtDate(effectiveFrom);
  if (!effectiveTo) {
    return t("settings:ranges.effective_since", { date: fromStr });
  }
  return t("settings:ranges.effective_window", {
    from: fromStr,
    to: fmtDate(effectiveTo),
  });
}

function formatBounds(range: ReferenceRange): string {
  const low = range.low ?? "–";
  const high = range.high ?? "–";
  return `${low} – ${high} ${range.unit}`;
}

function computeBarGeometry(range: ReferenceRange): {
  bandStart: number;
  bandEnd: number;
} | null {
  const low = range.low !== null ? Number(range.low) : null;
  const high = range.high !== null ? Number(range.high) : null;
  if (
    low === null ||
    high === null ||
    Number.isNaN(low) ||
    Number.isNaN(high)
  ) {
    return null;
  }
  if (high <= low) {
    return { bandStart: 20, bandEnd: 80 };
  }
  const critLow =
    range.critical_low !== null && !Number.isNaN(Number(range.critical_low))
      ? Number(range.critical_low)
      : null;
  const critHigh =
    range.critical_high !== null && !Number.isNaN(Number(range.critical_high))
      ? Number(range.critical_high)
      : null;

  const span = high - low;
  const minDomain =
    critLow !== null ? Math.min(critLow, low - span * 0.25) : low - span * 0.4;
  const maxDomain =
    critHigh !== null
      ? Math.max(critHigh, high + span * 0.25)
      : high + span * 0.4;
  const total = maxDomain - minDomain || 1;
  const bandStart = Math.max(
    4,
    Math.min(92, ((low - minDomain) / total) * 100),
  );
  const bandEnd = Math.max(
    bandStart + 6,
    Math.min(96, ((high - minDomain) / total) * 100),
  );
  return { bandStart, bandEnd };
}

/**
 * Active ranges are open-ended or close today or later (Doc 03 §5.2:
 * supersede closes the predecessor the day before the successor starts).
 * History rows are those whose effective window already ended (closed
 * strictly before today); they render read-only behind the History button.
 */
function splitActiveAndHistory(ranges: ReferenceRange[]): {
  activeRanges: ReferenceRange[];
  historyRanges: ReferenceRange[];
} {
  const todayIso = businessTodayIso();
  const activeRanges: ReferenceRange[] = [];
  const historyRanges: ReferenceRange[] = [];
  for (const range of ranges) {
    if (range.effective_to !== null && range.effective_to < todayIso) {
      historyRanges.push(range);
    } else {
      activeRanges.push(range);
    }
  }
  // Newest window first; ties broken by later start.
  historyRanges.sort(
    (a, b) =>
      (b.effective_to ?? "").localeCompare(a.effective_to ?? "") ||
      b.effective_from.localeCompare(a.effective_from),
  );
  return { activeRanges, historyRanges };
}

interface RangeFormState {
  sex: RangeSex;
  ageMinYears: string;
  ageMaxYears: string;
  low: string;
  high: string;
  critical_low: string;
  critical_high: string;
  unit: string;
  effective_from: string;
  effective_to: string;
}

function createInitialForm(defaultUnit: string): RangeFormState {
  return {
    sex: "B",
    ageMinYears: "0",
    ageMaxYears: "",
    low: "",
    high: "",
    critical_low: "",
    critical_high: "",
    unit: defaultUnit,
    effective_from: businessTodayIso(),
    effective_to: "",
  };
}

export function ReferenceRangesManager({
  testId,
  testCode,
  testUnit,
  onRangesChanged,
  service = catalogService,
}: ReferenceRangesManagerProps): JSX.Element {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const locale = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const defaultUnit = testUnit ?? "";

  const [ranges, setRanges] = useState<ReferenceRange[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState<RangeFormState>(() =>
    createInitialForm(defaultUnit),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [retiringId, setRetiringId] = useState<string | null>(null);
  const [editingCriticalId, setEditingCriticalId] = useState<string | null>(
    null,
  );
  const [criticalDraft, setCriticalDraft] = useState<{
    low: string;
    high: string;
  }>({ low: "", high: "" });
  const [savingCriticalId, setSavingCriticalId] = useState<string | null>(null);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const historyTriggerRef = useRef<HTMLButtonElement>(null);
  const historyCloseBtnRef = useRef<HTMLButtonElement>(null);

  const { activeRanges, historyRanges } = useMemo(
    () => splitActiveAndHistory(ranges),
    [ranges],
  );

  const closeHistory = useCallback(() => {
    setIsHistoryOpen(false);
    historyTriggerRef.current?.focus();
  }, []);

  // While the history popup is open it owns Escape and initial focus. The
  // listener runs in the CAPTURE phase on window and stops the native event,
  // so the parent ranges modal's bubble-phase Escape handler never fires:
  // closing history must not close the modal underneath it.
  useEffect(() => {
    if (!isHistoryOpen) return;
    historyCloseBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      closeHistory();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [isHistoryOpen, closeHistory]);

  useEffect(() => {
    if (!isFormOpen) {
      setForm((prev) => (prev.unit ? prev : { ...prev, unit: defaultUnit }));
    }
  }, [defaultUnit, isFormOpen]);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await service.listTestRanges(testId);
      setRanges(data);
    } catch (err) {
      setError(
        err && typeof err === "object" && "code" in err
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:ranges.load_failed"),
      );
    } finally {
      setIsLoading(false);
    }
  }, [service, testId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  function setField<K extends keyof RangeFormState>(
    key: K,
    value: RangeFormState[K],
  ): void {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleCreate(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setIsSaving(true);
    setError(null);

    const minYearsNum = Number(form.ageMinYears || "0");
    const ageMinDays = Math.max(0, Math.round(minYearsNum * DAYS_PER_YEAR));
    const ageMaxDays = form.ageMaxYears.trim()
      ? Math.max(0, Math.round(Number(form.ageMaxYears) * DAYS_PER_YEAR))
      : null;

    try {
      const created = await service.createTestRange(testId, {
        sex: form.sex,
        age_min_days: ageMinDays,
        age_max_days: ageMaxDays,
        low: form.low.trim() ? form.low.trim() : null,
        high: form.high.trim() ? form.high.trim() : null,
        critical_low: form.critical_low.trim()
          ? form.critical_low.trim()
          : null,
        critical_high: form.critical_high.trim()
          ? form.critical_high.trim()
          : null,
        unit: form.unit.trim(),
        effective_from: form.effective_from,
        effective_to: form.effective_to.trim()
          ? form.effective_to.trim()
          : null,
      });
      setRanges((prev) => [created, ...prev]);
      setForm(createInitialForm(defaultUnit));
      setIsFormOpen(false);
      onRangesChanged?.();
      pushSuccessToast(t("settings:ranges.toast_created"));
    } catch (err) {
      const coded = err as Error & { code?: string };
      setError(
        coded.code === "overlapping_range"
          ? t("settings:ranges.overlap_create")
          : coded.code
            ? messageForError(coded, (key, options) =>
                t(`common:${key}`, options),
              )
            : t("settings:ranges.create_failed"),
      );
    } finally {
      setIsSaving(false);
    }
  }

  function startCriticalEdit(range: ReferenceRange): void {
    setEditingCriticalId(range.id);
    setCriticalDraft({
      low: range.critical_low ?? "",
      high: range.critical_high ?? "",
    });
  }

  async function handleSaveCritical(rangeId: string): Promise<void> {
    setSavingCriticalId(rangeId);
    setError(null);
    try {
      const updated = await service.updateTestRange(testId, rangeId, {
        critical_low: criticalDraft.low.trim()
          ? criticalDraft.low.trim()
          : null,
        critical_high: criticalDraft.high.trim()
          ? criticalDraft.high.trim()
          : null,
      });
      setRanges((prev) => [updated, ...prev.filter((r) => r.id !== rangeId)]);
      setEditingCriticalId(null);
      onRangesChanged?.();
      pushSuccessToast(t("settings:ranges.toast_critical_updated"));
    } catch (err) {
      const coded = err as Error & { code?: string };
      setError(
        coded.code === "overlapping_range"
          ? t("settings:ranges.overlap_update")
          : coded.code
            ? messageForError(coded, (key, options) =>
                t(`common:${key}`, options),
              )
            : t("settings:ranges.critical_update_failed"),
      );
    } finally {
      setSavingCriticalId(null);
    }
  }

  async function handleRetire(rangeId: string): Promise<void> {
    setRetiringId(rangeId);
    setError(null);
    try {
      const updated = await service.updateTestRange(testId, rangeId, {
        effective_to: businessTodayIso(),
      });
      setRanges((prev) => prev.map((r) => (r.id === rangeId ? updated : r)));
      onRangesChanged?.();
      pushSuccessToast(t("settings:ranges.toast_retired"));
    } catch (err) {
      setError(
        err && typeof err === "object" && "code" in err
          ? messageForError(err, (key, options) => t(`common:${key}`, options))
          : t("settings:ranges.retire_failed"),
      );
    } finally {
      setRetiringId(null);
    }
  }

  return (
    <div className={styles.root}>
      {/* Single toolbar — no duplicated modal title */}
      <div className={styles.toolbar}>
        <span className={styles.summaryMeta}>
          {t("settings:ranges.count_summary", { count: activeRanges.length })}
        </span>
        <div className={styles.toolbarActions}>
          <button
            type="button"
            onClick={() => void load()}
            className={styles.iconBtn}
            aria-label={t("settings:ranges.reload_aria")}
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
          </button>
          {historyRanges.length > 0 && (
            <button
              type="button"
              ref={historyTriggerRef}
              onClick={() => {
                setError(null);
                setIsHistoryOpen(true);
              }}
              className={styles.historyBtn}
              aria-haspopup="dialog"
              aria-expanded={isHistoryOpen}
            >
              <History className="w-4 h-4" aria-hidden="true" />
              <span>
                {t("settings:ranges.history_btn", {
                  count: historyRanges.length,
                })}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setError(null);
              setIsFormOpen((v) => !v);
            }}
            className={isFormOpen ? styles.neutralBtn : styles.primaryBtn}
          >
            {isFormOpen ? (
              <X className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Plus className="w-4 h-4" aria-hidden="true" />
            )}
            <span>
              {isFormOpen
                ? t("common:actions.cancel")
                : t("settings:ranges.add")}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className={styles.errorAlert}>
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {isFormOpen && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className={styles.formCard}
        >
          <div className={styles.formGrid}>
            <div className={`${styles.fieldGroup} ${styles.fieldGroupSpan2}`}>
              <span>{t("common:labels.sex")}</span>
              <div
                className={styles.segmented}
                role="group"
                aria-label={t("common:labels.sex")}
              >
                {SEX_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={form.sex === opt.value}
                    onClick={() => setField("sex", opt.value)}
                    className={[
                      styles.segmentBtn,
                      form.sex === opt.value ? styles.segmentBtnActive : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {t(`settings:ranges.sex_${opt.slug}`)}
                  </button>
                ))}
              </div>
            </div>

            <label className={styles.fieldGroup}>
              <span>{t("settings:ranges.age_min_years")}</span>
              <input
                type="number"
                min={0}
                step="1"
                value={form.ageMinYears}
                onChange={(e) => setField("ageMinYears", e.target.value)}
                className={`${styles.input} ${styles.inputMono}`}
                required
              />
            </label>

            <label className={styles.fieldGroup}>
              <span>{t("settings:ranges.age_max_years")}</span>
              <input
                type="number"
                min={0}
                step="1"
                value={form.ageMaxYears}
                onChange={(e) => setField("ageMaxYears", e.target.value)}
                placeholder="∞"
                className={`${styles.input} ${styles.inputMono}`}
              />
            </label>

            <label className={styles.fieldGroup}>
              <span>{t("settings:ranges.unit")}</span>
              <input
                type="text"
                dir="ltr"
                value={form.unit}
                onChange={(e) => setField("unit", e.target.value)}
                className={`${styles.input} ${styles.inputMono}`}
                required
              />
            </label>

            <label className={styles.fieldGroup}>
              <span>{t("settings:ranges.low")}</span>
              <input
                type="text"
                dir="ltr"
                inputMode="decimal"
                value={form.low}
                onChange={(e) => setField("low", e.target.value)}
                placeholder={t("settings:ranges.low_placeholder")}
                className={`${styles.input} ${styles.inputMono}`}
              />
            </label>

            <label className={styles.fieldGroup}>
              <span>{t("settings:ranges.high")}</span>
              <input
                type="text"
                dir="ltr"
                inputMode="decimal"
                value={form.high}
                onChange={(e) => setField("high", e.target.value)}
                placeholder={t("settings:ranges.high_placeholder")}
                className={`${styles.input} ${styles.inputMono}`}
              />
            </label>

            <label className={styles.fieldGroup}>
              <span>{t("settings:ranges.critical_low")}</span>
              <input
                type="text"
                dir="ltr"
                inputMode="decimal"
                value={form.critical_low}
                onChange={(e) => setField("critical_low", e.target.value)}
                className={`${styles.input} ${styles.inputMono}`}
              />
            </label>

            <label className={styles.fieldGroup}>
              <span>{t("settings:ranges.critical_high")}</span>
              <input
                type="text"
                dir="ltr"
                inputMode="decimal"
                value={form.critical_high}
                onChange={(e) => setField("critical_high", e.target.value)}
                className={`${styles.input} ${styles.inputMono}`}
              />
            </label>

            <label className={styles.fieldGroup}>
              <span>{t("settings:ranges.effective_from")}</span>
              <input
                type="date"
                lang="en-GB"
                value={form.effective_from}
                onChange={(e) => setField("effective_from", e.target.value)}
                className={styles.input}
                required
              />
            </label>

            <label className={styles.fieldGroup}>
              <span>{t("settings:ranges.effective_to")}</span>
              <input
                type="date"
                lang="en-GB"
                value={form.effective_to}
                onChange={(e) => setField("effective_to", e.target.value)}
                className={styles.input}
              />
            </label>
          </div>

          <p className={styles.helpText}>
            {t("settings:ranges.age_years_help")}
          </p>

          <div className={styles.formFooter}>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className={styles.neutralBtn}
            >
              {t("common:actions.cancel")}
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className={styles.primaryBtn}
            >
              {isSaving
                ? t("settings:ranges.saving")
                : t("settings:ranges.save_range")}
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className={styles.skeleton} />
      ) : activeRanges.length === 0 ? (
        <p className={styles.emptyState}>
          {historyRanges.length > 0
            ? t("settings:ranges.empty_active")
            : t("settings:ranges.empty")}
        </p>
      ) : (
        <div className={styles.rangesList}>
          {activeRanges.map((range) => {
            const bar = computeBarGeometry(range);
            const hasCritical =
              range.critical_low !== null || range.critical_high !== null;
            return (
              <div
                key={range.id}
                className={styles.rangeCard}
                data-testid={`range-row-${range.id}`}
              >
                <div className={styles.rangeCardTop}>
                  <div className={styles.rangeBadges}>
                    <span className={styles.sexBadge}>
                      {t(`settings:ranges.sex_${SEX_SLUGS[range.sex]}`)}
                    </span>
                    <span className={styles.ageBadge}>
                      {formatAgeBandYears(
                        range.age_min_days,
                        range.age_max_days,
                        t,
                      )}
                    </span>
                  </div>
                  <span className={styles.effectiveLabel}>
                    <bdi dir="ltr">
                      {formatEffectiveHuman(
                        range.effective_from,
                        range.effective_to,
                        locale,
                        t,
                      )}
                    </bdi>
                  </span>
                </div>

                <div className={styles.rangeBodyGrid}>
                  <div className={styles.intervalBlock}>
                    <span className={styles.intervalValues}>
                      <bdi dir="ltr">{formatBounds(range)}</bdi>
                    </span>
                    {bar && (
                      <div className={styles.rangeBar} aria-hidden="true">
                        <span
                          className={styles.rangeBand}
                          style={{
                            insetInlineStart: `${bar.bandStart}%`,
                            insetInlineEnd: `${100 - bar.bandEnd}%`,
                          }}
                        />
                      </div>
                    )}
                  </div>

                  <div className={styles.criticalCell}>
                    {editingCriticalId === range.id ? (
                      <div className={styles.criticalEditRow}>
                        <input
                          aria-label={t("settings:ranges.critical_low_aria", {
                            id: range.id,
                          })}
                          inputMode="decimal"
                          dir="ltr"
                          value={criticalDraft.low}
                          onChange={(e) =>
                            setCriticalDraft((prev) => ({
                              ...prev,
                              low: e.target.value,
                            }))
                          }
                          placeholder={t("settings:ranges.placeholder_low")}
                          className={styles.criticalInput}
                        />
                        <span>–</span>
                        <input
                          aria-label={t("settings:ranges.critical_high_aria", {
                            id: range.id,
                          })}
                          inputMode="decimal"
                          dir="ltr"
                          value={criticalDraft.high}
                          onChange={(e) =>
                            setCriticalDraft((prev) => ({
                              ...prev,
                              high: e.target.value,
                            }))
                          }
                          placeholder={t("settings:ranges.placeholder_high")}
                          className={styles.criticalInput}
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveCritical(range.id)}
                          disabled={savingCriticalId === range.id}
                          className={styles.primaryBtn}
                        >
                          {savingCriticalId === range.id
                            ? t("settings:ranges.saving")
                            : t("common:actions.save")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCriticalId(null)}
                          className={styles.neutralBtn}
                        >
                          {t("common:actions.cancel")}
                        </button>
                      </div>
                    ) : (
                      <>
                        {hasCritical ? (
                          <span className={styles.criticalSetBadge}>
                            <bdi dir="ltr">
                              {range.critical_low ?? "–"} –{" "}
                              {range.critical_high ?? "–"}
                            </bdi>
                          </span>
                        ) : (
                          <span className={styles.criticalMissingBadge}>
                            <AlertTriangle
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                            <span>{t("settings:ranges.no_critical_set")}</span>
                          </span>
                        )}

                        <div className={styles.actionRow}>
                          <button
                            type="button"
                            onClick={() => startCriticalEdit(range)}
                            title={t("settings:ranges.edit_critical_title")}
                            aria-label={t(
                              "settings:ranges.edit_critical_title",
                            )}
                            className={styles.editCriticalBtn}
                          >
                            <Pencil
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                            <span>
                              {hasCritical
                                ? t("settings:ranges.edit_critical_btn")
                                : t("settings:ranges.set_critical_btn")}
                            </span>
                          </button>
                          {!range.effective_to && (
                            <button
                              type="button"
                              onClick={() => void handleRetire(range.id)}
                              disabled={retiringId === range.id}
                              title={t("settings:ranges.retire_title")}
                              aria-label={t("settings:ranges.retire_title")}
                              className={styles.retireBtn}
                            >
                              <Archive
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                              <span>{t("settings:ranges.retire_btn")}</span>
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {isHistoryOpen && historyRanges.length > 0 && (
        <div
          className={styles.historyOverlay}
          role="dialog"
          aria-modal="true"
          aria-label={t("settings:ranges.history_modal_aria", {
            code: testCode ?? "",
          })}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeHistory();
          }}
        >
          <div className={styles.historyPanel}>
            <div className={styles.historyHeader}>
              <h3 className={styles.historyTitle}>
                <Trans
                  i18nKey="settings:ranges.history_title"
                  values={{ code: testCode ?? "" }}
                  components={{ bdi: <bdi dir="ltr" /> }}
                />
              </h3>
              <button
                type="button"
                ref={historyCloseBtnRef}
                onClick={closeHistory}
                className={styles.iconBtn}
                aria-label={t("settings:ranges.history_close_aria")}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className={styles.historyList}>
              {historyRanges.map((range) => {
                const hasCritical =
                  range.critical_low !== null || range.critical_high !== null;
                return (
                  <div
                    key={range.id}
                    className={`${styles.rangeCard} ${styles.historyCard}`}
                    data-testid={`history-row-${range.id}`}
                  >
                    <div className={styles.rangeCardTop}>
                      <div className={styles.rangeBadges}>
                        <span className={styles.sexBadge}>
                          {t(`settings:ranges.sex_${SEX_SLUGS[range.sex]}`)}
                        </span>
                        <span className={styles.ageBadge}>
                          {formatAgeBandYears(
                            range.age_min_days,
                            range.age_max_days,
                            t,
                          )}
                        </span>
                      </div>
                      <span className={styles.effectiveLabel}>
                        <bdi dir="ltr">
                          {formatEffectiveHuman(
                            range.effective_from,
                            range.effective_to,
                            locale,
                            t,
                          )}
                        </bdi>
                      </span>
                    </div>
                    <div className={styles.rangeBodyGrid}>
                      <div className={styles.intervalBlock}>
                        <span className={styles.intervalValues}>
                          <bdi dir="ltr">{formatBounds(range)}</bdi>
                        </span>
                      </div>
                      <div className={styles.criticalCell}>
                        {hasCritical ? (
                          <span className={styles.historyCriticalBadge}>
                            <bdi dir="ltr">
                              {range.critical_low ?? "–"} –{" "}
                              {range.critical_high ?? "–"}
                            </bdi>
                          </span>
                        ) : (
                          <span className={styles.historyNoCriticalBadge}>
                            {t("settings:ranges.no_critical_set")}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default ReferenceRangesManager;
