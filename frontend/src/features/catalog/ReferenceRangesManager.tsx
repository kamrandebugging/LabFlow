import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { History, Plus } from "lucide-react";
import { businessTodayIso } from "../billing/dayCloseDefaults";
import { pushSuccessToast } from "../results/resultsNotifications";
import { catalogService } from "./catalogService";
import { CatalogState, Notice, RefreshButton } from "./ui/CatalogFrame";
import { describeError, errorCode } from "./ui/catalogErrors";
import { useStepBack } from "./ui/dialogStep";
import { RangeCard, type RangePanel } from "./ui/RangeCard";
import { RangeForm } from "./ui/RangeForm";
import { RangeHistoryDialog } from "./ui/RangeHistoryDialog";
import {
  changedFields,
  draftFromRange,
  emptyDraft,
  splitRanges,
  type RangeDraft,
  type RangeFields,
} from "./ui/rangeModel";
import type { ReferenceRange, ReferenceRangeUpdateInput } from "./types";
import ui from "./ui/catalog.module.css";
import styles from "./ReferenceRangesManager.module.css";

interface ReferenceRangesManagerProps {
  testId: string;
  testCode?: string;
  testUnit?: string | null;
  onRangesChanged?: () => void;
  service?: typeof catalogService;
}

type View =
  { kind: "list" } | { kind: "add" } | { kind: "edit"; range: ReferenceRange };

/** Where the keyboard goes once the list is drawn again. */
type FocusTarget = { id: string; action: "critical" | "edit" | "stop" } | "add";

/** Everything about one test's normal ranges, inside its popup. */
export function ReferenceRangesManager({
  testId,
  testCode,
  testUnit,
  onRangesChanged,
  service = catalogService,
}: ReferenceRangesManagerProps): JSX.Element {
  const { t } = useTranslation(["settings", "common"]);
  const today = businessTodayIso();
  const defaultUnit = testUnit ?? "";

  const rootRef = useRef<HTMLDivElement>(null);
  const [ranges, setRanges] = useState<ReferenceRange[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadProblem, setLoadProblem] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: "list" });
  const [open, setOpen] = useState<{ id: string; panel: RangePanel } | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  // Kept while the popup is open, so going back does not lose what was typed.
  const [addDraft, setAddDraft] = useState<RangeDraft>(() =>
    emptyDraft(defaultUnit, today),
  );
  const [editDraft, setEditDraft] = useState<RangeDraft>(addDraft);
  const focusNext = useRef<FocusTarget | null>(null);

  const { current, past } = useMemo(
    () => splitRanges(ranges, today),
    [ranges, today],
  );

  const load = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setLoadProblem(null);
    try {
      setRanges(await service.listTestRanges(testId));
      setHasLoaded(true);
    } catch (error) {
      setLoadProblem(describeError(error, t, "settings:ranges.load_failed"));
    } finally {
      setIsLoading(false);
    }
  }, [service, testId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // A saved range is a new row, so its old button is gone. Go to the same
  // button on the new one.
  useEffect(() => {
    const target = focusNext.current;
    if (!target || view.kind !== "list") return;
    focusNext.current = null;
    rootRef.current
      ?.querySelector<HTMLElement>(
        target === "add"
          ? '[data-action="add"]'
          : `[data-range="${target.id}"] [data-action="${target.action}"]`,
      )
      ?.focus();
  }, [view, open, ranges]);

  function backToList(target: FocusTarget): void {
    focusNext.current = target;
    setProblem(null);
    setView({ kind: "list" });
    setOpen(null);
  }

  /** Out of whatever is open, back to the button that opened it. */
  function stepBack(): void {
    if (view.kind === "edit") backToList({ id: view.range.id, action: "edit" });
    else if (view.kind === "add") backToList("add");
    else if (open) backToList({ id: open.id, action: open.panel });
  }
  useStepBack(view.kind !== "list" || open ? stepBack : null);

  function saved(message: string, target: FocusTarget): void {
    backToList(target);
    onRangesChanged?.();
    pushSuccessToast(message);
    // The replaced row now belongs to history; the server knows its last day.
    void load();
  }

  function explain(error: unknown, fallbackKey: string): string {
    const code = errorCode(error);
    if (code === "overlapping_range")
      return t("settings:ranges.overlap_refused");
    if (code === "invalid_effective_window")
      return t("settings:ranges.dates_refused");
    return describeError(error, t, fallbackKey);
  }

  async function handleAdd(fields: RangeFields): Promise<void> {
    setProblem(null);
    try {
      const created = await service.createTestRange(testId, fields);
      setRanges((previous) => [created, ...previous]);
      setAddDraft(emptyDraft(defaultUnit, today));
      saved(t("settings:ranges.toast_created"), "add");
    } catch (error) {
      setProblem(explain(error, "settings:ranges.create_failed"));
    }
  }

  async function sendUpdate(
    range: ReferenceRange,
    changes: ReferenceRangeUpdateInput,
    done: { message: string; action: "critical" | "edit" },
    fallbackKey: string,
  ): Promise<void> {
    setProblem(null);
    try {
      const updated = await service.updateTestRange(testId, range.id, changes);
      setRanges((previous) => [
        updated,
        ...previous.filter((row) => row.id !== range.id),
      ]);
      saved(done.message, { id: updated.id, action: done.action });
    } catch (error) {
      setProblem(explain(error, fallbackKey));
    }
  }

  async function handleEdit(
    range: ReferenceRange,
    fields: RangeFields,
  ): Promise<void> {
    const changes = changedFields(range, fields);
    if (!changes) {
      setProblem(t("settings:ranges.nothing_changed"));
      return;
    }
    await sendUpdate(
      range,
      changes,
      { message: t("settings:ranges.toast_updated"), action: "edit" },
      "settings:ranges.update_failed",
    );
  }

  async function handleCritical(
    range: ReferenceRange,
    low: string,
    high: string,
    startsOn?: string,
  ): Promise<void> {
    if (saving) return;
    setSaving(true);
    await sendUpdate(
      range,
      {
        critical_low: low || null,
        critical_high: high || null,
        // Without these the replacement would start today and never end, which
        // is not what a later or already-ending range should become.
        ...(startsOn || range.effective_from > today
          ? { effective_from: startsOn ?? range.effective_from }
          : {}),
        ...(range.effective_to !== null
          ? { effective_to: range.effective_to }
          : {}),
      },
      {
        message: t("settings:ranges.toast_critical_updated"),
        action: "critical",
      },
      "settings:ranges.critical_update_failed",
    );
    setSaving(false);
  }

  async function handleStop(range: ReferenceRange): Promise<void> {
    if (saving) return;
    setSaving(true);
    setProblem(null);
    try {
      const updated = await service.updateTestRange(testId, range.id, {
        effective_to: today,
      });
      setRanges((previous) =>
        previous.map((row) => (row.id === range.id ? updated : row)),
      );
      saved(t("settings:ranges.toast_retired"), {
        id: updated.id,
        action: "edit",
      });
    } catch (error) {
      setProblem(explain(error, "settings:ranges.retire_failed"));
    }
    setSaving(false);
  }

  if (view.kind !== "list") {
    const editing = view.kind === "edit" ? view.range : undefined;
    return (
      <div ref={rootRef}>
        <RangeForm
          key={editing?.id ?? "add"}
          editing={editing}
          draft={editing ? editDraft : addDraft}
          onDraft={editing ? setEditDraft : setAddDraft}
          ranges={ranges}
          today={today}
          problem={problem}
          onSubmit={(fields) =>
            editing ? handleEdit(editing, fields) : handleAdd(fields)
          }
          onCancel={stepBack}
        />
      </div>
    );
  }

  return (
    <div ref={rootRef} className={styles.root}>
      <div className={styles.toolbar}>
        <p className={styles.summary}>
          {hasLoaded
            ? t("settings:ranges.in_use", { count: current.length })
            : null}{" "}
          <span>{t("settings:ranges.lead")}</span>
        </p>
        <div className={styles.toolbarActions}>
          <button
            type="button"
            data-action="add"
            onClick={() => {
              setProblem(null);
              setOpen(null);
              setView({ kind: "add" });
            }}
            className={ui.primary}
          >
            <Plus className={ui.icon} aria-hidden="true" />
            {t("settings:ranges.add")}
          </button>
          {past.length > 0 ? (
            <button
              type="button"
              onClick={() => setIsHistoryOpen(true)}
              aria-haspopup="dialog"
              className={ui.secondary}
            >
              <History className={ui.icon} aria-hidden="true" />
              {t("settings:ranges.history_btn", { count: past.length })}
            </button>
          ) : null}
          <RefreshButton
            label={t("settings:ranges.reload_aria")}
            busy={isLoading}
            onClick={() => void load()}
          />
        </div>
      </div>

      {loadProblem && hasLoaded ? (
        <Notice onRetry={() => void load()}>{loadProblem}</Notice>
      ) : null}

      {!hasLoaded && loadProblem ? (
        <CatalogState
          error
          title={t("settings:ranges.load_failed")}
          body={loadProblem}
          action={
            <button
              type="button"
              onClick={() => void load()}
              className={ui.primary}
            >
              {t("common:actions.retry")}
            </button>
          }
        />
      ) : !hasLoaded ? (
        <div role="status">
          <span className={ui.srOnly}>{t("settings:ranges.loading")}</span>
          {[0, 1].map((row) => (
            <div key={row} className={styles.range} aria-hidden="true">
              <span className={[ui.ghost, styles.ghostWho].join(" ")} />
              <span className={[ui.ghost, styles.ghostStrip].join(" ")} />
            </div>
          ))}
        </div>
      ) : current.length === 0 ? (
        <CatalogState
          title={t(
            past.length > 0
              ? "settings:ranges.empty_active"
              : "settings:ranges.empty",
          )}
          body={t("settings:ranges.empty_body")}
        />
      ) : (
        <ul className={styles.list}>
          {current.map((range) => (
            <RangeCard
              key={range.id}
              range={range}
              ranges={ranges}
              current={current}
              today={today}
              open={open?.id === range.id ? open.panel : null}
              saving={saving}
              problem={open?.id === range.id ? problem : null}
              onEdit={() => {
                setProblem(null);
                setOpen(null);
                setEditDraft(draftFromRange(range, today));
                setView({ kind: "edit", range });
              }}
              onOpen={(panel) => {
                setProblem(null);
                setOpen({ id: range.id, panel });
              }}
              onClose={stepBack}
              onSaveCritical={(low, high, startsOn) =>
                void handleCritical(range, low, high, startsOn)
              }
              onStop={() => void handleStop(range)}
            />
          ))}
        </ul>
      )}

      {isHistoryOpen && past.length > 0 ? (
        <RangeHistoryDialog
          testCode={testCode ?? ""}
          ranges={past}
          onClose={() => setIsHistoryOpen(false)}
        />
      ) : null}
    </div>
  );
}

export default ReferenceRangesManager;
