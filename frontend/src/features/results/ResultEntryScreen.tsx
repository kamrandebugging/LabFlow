/**
 * Screen 22: Result Entry (/results/entry/:sampleId).
 *
 * Keyboard-first worksheet. The values fill the page; a side card keeps the
 * patient, the progress and Save together, so whose results these are is
 * always next to the button that records them. On a phone the card splits:
 * the patient goes on top and Save stays at the bottom of the screen.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  FlaskConical,
  RefreshCw,
  Save,
  ShieldAlert,
} from "lucide-react";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { useAuthStore } from "../auth/authStore";
import { ControlsConfirmModal } from "../controls/ControlsPrimitives";
import { sampleService } from "../samples/sampleService";
import type { SampleDetail } from "../samples/types";
import { CriticalGate } from "./entry/CriticalGate";
import { EntryMap } from "./entry/EntryMap";
import { ParameterRow } from "./entry/ParameterRow";
import {
  entryFlag,
  isCritical,
  isMissing,
  QUALITATIVE_LIST,
  QUALITATIVE_VALUES,
  toEntries,
  toRows,
  type TestParamEntry,
} from "./entry/entryModel";
import { resultsService } from "./resultsService";
import type { PreviousResult, ResultDetailRecord } from "./types";
import { DeskNotice } from "./ui/DeskNotice";
import { PatientCard } from "./ui/PatientCard";
import desk from "./ui/desk.module.css";
import { formatStamp } from "./worklistFormat";
import styles from "./ResultEntryScreen.module.css";

type Density = "comfortable" | "compact";

const UNCATEGORIZED = "__uncategorized__";
const BDI = { bdi: <bdi dir="ltr" /> };

/** Results already on the sample. Without them entry still works as before. */
async function loadRecorded(
  sample: SampleDetail | null,
): Promise<ResultDetailRecord[]> {
  if (sample?.status !== "in_process") return [];
  try {
    return await resultsService.getSampleResults(sample.id);
  } catch {
    return [];
  }
}

/** History is a help, not a gate: entry goes on without it. */
async function loadPrevious(sampleId: string): Promise<PreviousResult[]> {
  try {
    return await resultsService.getPreviousResults(sampleId);
  } catch {
    return [];
  }
}

export function ResultEntryScreen(): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const { sampleId } = useParams<{ sampleId: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);

  // Authorization check (Roles: Technician, Pathologist, Owner)
  const isAuthorized =
    user?.role === "technician" ||
    user?.role === "pathologist" ||
    user?.role === "owner";

  const [sample, setSample] = useState<SampleDetail | null>(null);
  const [params, setParams] = useState<TestParamEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showMissing, setShowMissing] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [density, setDensity] = useState<Density>("comfortable");
  const [criticalOpen, setCriticalOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const orderedIdsRef = useRef<string[]>([]);
  const didAutoFocus = useRef(false);
  const navTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A late redirect must never fire after the user has already left.
  useEffect(
    () => () => {
      if (navTimeoutRef.current) clearTimeout(navTimeoutRef.current);
    },
    [],
  );

  /** API errors map through the catalogue; anything else uses screen text. */
  const describeError = (err: unknown, fallbackKey: string): string =>
    err instanceof ApiError
      ? messageForError(err, (key) => t(key))
      : t(fallbackKey);

  useEffect(() => {
    if (!sampleId) return;
    let active = true;
    void (async () => {
      setLoading(true);
      setErrorMessage(null);
      try {
        const [data, previous] = await Promise.all([
          sampleService.getSample(sampleId),
          loadPrevious(sampleId),
        ]);
        const recorded = await loadRecorded(data);
        if (!active) return;
        setSample(data);
        // Rows come strictly from the sample's real ordered tests.
        setParams(toEntries(data?.sample_tests ?? [], recorded, previous));
      } catch (err) {
        if (active) {
          setErrorMessage(describeError(err, "results:entry.load_error"));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sampleId]);

  /* ------------------------------ Editing ------------------------------ */

  const handleValueChange = useCallback((id: string, value: string) => {
    setParams((prev) => prev.map((p) => (p.id === id ? { ...p, value } : p)));
  }, []);

  const handleToggleUnable = useCallback((id: string) => {
    setParams((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, unableToPerform: !p.unableToPerform } : p,
      ),
    );
  }, []);

  const registerInput = useCallback(
    (id: string, el: HTMLInputElement | null) => {
      if (el) inputRefs.current.set(id, el);
      else inputRefs.current.delete(id);
    },
    [],
  );

  // Tab and Enter walk the value boxes only; Shift+Tab leaves naturally.
  const handleInputKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLInputElement>, id: string) => {
      const isTab = event.key === "Tab";
      if (!isTab && event.key !== "Enter") return;
      if (isTab && event.shiftKey) return;
      const ids = orderedIdsRef.current;
      const next = ids
        .slice(ids.indexOf(id) + 1)
        .map((nextId) => inputRefs.current.get(nextId))
        .find((el) => el && !el.disabled);
      next?.focus();
      if (next || !isTab) event.preventDefault();
    },
    [],
  );

  const toggleGroup = (key: string): void =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  /** Opens the row's group if it is folded, then focuses the value box. */
  const jumpTo = (id: string): void => {
    const target = params.find((p) => p.id === id);
    if (!target) return;
    const key = target.category.trim() || UNCATEGORIZED;
    if (collapsed.has(key)) toggleGroup(key);
    // The box may only exist after the group has opened.
    requestAnimationFrame(() => inputRefs.current.get(id)?.focus());
  };

  const groups = useMemo(() => {
    const map = new Map<string, TestParamEntry[]>();
    for (const p of params) {
      const key = p.category.trim() || UNCATEGORIZED;
      const list = map.get(key);
      if (list) list.push(p);
      else map.set(key, [p]);
    }
    return [...map.entries()].map(([key, items]) => ({
      key,
      label: key === UNCATEGORIZED ? t("results:entry.uncategorized") : key,
      items,
    }));
  }, [params, t]);

  const total = params.length;
  const doneCount = params.filter((p) => !isMissing(p)).length;
  const abnormalCount = params.filter((p) =>
    ["high", "low"].includes(entryFlag(p) ?? ""),
  ).length;
  const criticalParams = params.filter(isCritical);
  const allSaved = total > 0 && params.every((p) => p.saved);
  const isDirty =
    !saved && params.some((p) => p.value.trim() !== "" || p.unableToPerform);

  // Visual order: groups can reorder rows compared with the ordered tests.
  orderedIdsRef.current = groups.flatMap((group) =>
    group.items.filter((p) => !p.saved && !p.unableToPerform).map((p) => p.id),
  );

  // Focus the first empty value box once the specimen has loaded.
  useEffect(() => {
    if (loading || didAutoFocus.current) return;
    const first = orderedIdsRef.current[0];
    const el = first ? inputRefs.current.get(first) : undefined;
    if (!el) return;
    el.focus();
    didAutoFocus.current = true;
  }, [loading, params]);

  // The browser's own warning covers closing the tab or reloading.
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  /* ------------------------------- Saving ------------------------------- */

  const runSubmit = async (): Promise<void> => {
    if (!sampleId) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await resultsService.submitResults(sampleId, toRows(params));
      setSaved(true);
      navTimeoutRef.current = setTimeout(() => navigate("/worklist"), 1200);
    } catch (err) {
      setErrorMessage(describeError(err, "results:entry.submit_error"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSave = (event?: FormEvent): void => {
    event?.preventDefault();
    if (submitting || saved || allSaved || criticalOpen) return;
    setErrorMessage(null);

    // Every ordered test is filled or marked unable. Saving is all-or-nothing.
    const missing = params.find(isMissing);
    if (missing) {
      setShowMissing(true);
      setErrorMessage(t("results:entry.values_required"));
      jumpTo(missing.id);
      return;
    }
    if (toRows(params).length === 0) {
      setErrorMessage(t("results:entry.nothing_to_save"));
      return;
    }
    if (criticalParams.length > 0) {
      setCriticalOpen(true);
      return;
    }
    void runSubmit();
  };

  const handleCancel = (): void => {
    if (isDirty) setDiscardOpen(true);
    else navigate("/worklist");
  };

  // Ctrl/Cmd+S saves, Esc goes back. Open dialogs handle Escape themselves.
  const shortcuts = useRef({
    save: handleSave,
    back: handleCancel,
    modal: false,
  });
  shortcuts.current = {
    save: handleSave,
    back: handleCancel,
    modal: discardOpen || criticalOpen,
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const { save, back, modal } = shortcuts.current;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (!modal) save();
      } else if (event.key === "Escape" && !modal) {
        back();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  /* ------------------------------- Renders ------------------------------ */

  const backLink = (
    <Link to="/worklist" className={desk.secondary}>
      <ArrowLeft
        className={[desk.icon, "rtl:rotate-180"].join(" ")}
        aria-hidden="true"
      />
      <span>{t("results:entry.back_to_worklist")}</span>
    </Link>
  );

  // Role Denied View (403)
  if (!isAuthorized) {
    return (
      <div className={desk.page}>
        <DeskNotice
          icon={<ShieldAlert />}
          title={t("results:access_denied.title")}
          body={t("results:entry.denied_body")}
          action={backLink}
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className={desk.page} role="status">
        <span className={desk.srOnly}>{t("results:entry.loading")}</span>
        <div className={styles.layout} aria-hidden="true">
          <span className={[desk.skeleton, styles.skeletonForm].join(" ")} />
          <span className={[desk.skeleton, styles.skeletonCard].join(" ")} />
        </div>
      </div>
    );
  }

  if (!sample || total === 0) {
    return (
      <div className={desk.page}>
        <DeskNotice
          icon={<FlaskConical />}
          title={
            sample
              ? t("results:entry.empty_title")
              : t("results:entry.load_error_title")
          }
          body={
            sample
              ? t("results:entry.empty_row")
              : (errorMessage ?? t("results:entry.load_error"))
          }
          action={backLink}
        />
      </div>
    );
  }

  return (
    <div className={desk.page}>
      <header className={desk.header}>
        <div>
          <h1 className={desk.title}>{t("results:entry.page_title")}</h1>
          <p className={[desk.subtitle, styles.shortcuts].join(" ")}>
            {t("results:entry.shortcut_hint")}
          </p>
        </div>
        <div className={desk.headerActions}>
          <div
            className={styles.density}
            role="group"
            aria-label={t("results:entry.density_label")}
          >
            {(["compact", "comfortable"] as const).map((id) => (
              <button
                key={id}
                type="button"
                className={styles.densityButton}
                aria-pressed={density === id}
                onClick={() => setDensity(id)}
              >
                {t(`results:entry.density_${id}`)}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={desk.secondary}
            onClick={handleCancel}
          >
            <ArrowLeft
              className={[desk.icon, "rtl:rotate-180"].join(" ")}
              aria-hidden="true"
            />
            <span>{t("results:entry.back_to_worklist")}</span>
          </button>
        </div>
      </header>

      <form onSubmit={handleSave} className={styles.layout} noValidate>
        <aside className={styles.rail}>
          <PatientCard
            className={styles.patient}
            name={sample.patient_name}
            sex={sample.patient_sex}
            age={sample.patient_age_years}
            facts={[
              {
                label: t("results:entry.accession_label"),
                value: sample.accession_id,
                testId: "accession-id",
              },
              {
                label: t("results:entry.mrn_label"),
                value: sample.patient_mrn,
              },
              {
                label: t("results:entry.collected_label"),
                value: formatStamp(sample.collected_at),
                testId: "collection-timestamp",
              },
              ...(sample.bench_code
                ? [
                    {
                      label: t("results:entry.bench_label"),
                      value: sample.bench_code,
                    },
                  ]
                : []),
            ]}
          />

          <section
            className={styles.saveCard}
            aria-label={t("results:entry.progress_label")}
          >
            <div className={styles.progressHead}>
              <span className={styles.progressText}>
                {t("results:entry.done_count", { done: doneCount, total })}
              </span>
              {criticalParams.length > 0 ? (
                <span className={styles.countCritical}>
                  <AlertTriangle
                    className={styles.smallIcon}
                    aria-hidden="true"
                  />
                  {t("results:entry.critical_count", {
                    count: criticalParams.length,
                  })}
                </span>
              ) : abnormalCount > 0 ? (
                <span className={styles.countAbnormal}>
                  {t("results:entry.abnormal_count", { count: abnormalCount })}
                </span>
              ) : null}
            </div>
            <div
              className={styles.progressTrack}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={doneCount}
              aria-label={t("results:entry.progress_label")}
            >
              <span
                className={styles.progressFill}
                style={{ transform: `scaleX(${doneCount / total})` }}
              />
            </div>

            <EntryMap params={params} onJump={jumpTo} />

            {/* Beside Save, which stays in view however far the page scrolls. */}
            {saved ? (
              <div role="status" className={styles.success}>
                <CheckCircle2 className={desk.icon} aria-hidden="true" />
                <span>{t("results:entry.save_success")}</span>
              </div>
            ) : null}
            {errorMessage ? (
              <div role="alert" className={styles.error}>
                <AlertCircle className={desk.icon} aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            ) : null}

            {allSaved ? (
              <p className={styles.saveNote}>{t("results:entry.all_saved")}</p>
            ) : (
              <>
                <button
                  type="submit"
                  disabled={submitting || saved}
                  className={[desk.primary, styles.saveButton].join(" ")}
                >
                  {submitting ? (
                    <RefreshCw
                      className={[desk.icon, desk.spin].join(" ")}
                      aria-hidden="true"
                    />
                  ) : (
                    <Save className={desk.icon} aria-hidden="true" />
                  )}
                  <span>
                    {submitting
                      ? t("results:entry.saving")
                      : t("results:entry.save")}
                  </span>
                </button>
                <p className={styles.saveNote}>
                  <Trans
                    i18nKey="results:entry.saving_as"
                    values={{ name: user?.name || user?.email || "—" }}
                    components={BDI}
                  />{" "}
                  {t("results:entry.policy_note")}
                </p>
              </>
            )}
          </section>
        </aside>

        <div className={styles.sheet} data-density={density}>
          <datalist id={QUALITATIVE_LIST}>
            {QUALITATIVE_VALUES.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>

          {groups.map((group, index) => {
            const groupId = `param-group-${index}`;
            const isOpen = !collapsed.has(group.key);
            const done = group.items.filter((p) => !isMissing(p)).length;
            const complete = done === group.items.length;
            return (
              <section
                key={group.key}
                className={[desk.card, styles.group].join(" ")}
              >
                <h2 className={styles.groupHeading}>
                  <button
                    type="button"
                    className={styles.groupToggle}
                    aria-expanded={isOpen}
                    aria-controls={groupId}
                    onClick={() => toggleGroup(group.key)}
                  >
                    <span className={styles.groupName}>
                      <bdi dir="ltr">{group.label}</bdi>
                    </span>
                    <span className={styles.groupCount}>
                      {t("results:entry.group_count", {
                        count: group.items.length,
                      })}
                    </span>
                    <span className={styles.groupState}>
                      {complete ? (
                        <CheckCircle2
                          className={[desk.icon, styles.groupDone].join(" ")}
                          role="img"
                          aria-label={t("results:entry.group_all_filled")}
                        />
                      ) : (
                        t("results:entry.group_filled", {
                          filled: done,
                          total: group.items.length,
                        })
                      )}
                      <ChevronDown
                        className={[
                          desk.icon,
                          isOpen ? styles.chevronOpen : "",
                        ].join(" ")}
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                </h2>
                <div id={groupId} hidden={!isOpen}>
                  {isOpen
                    ? group.items.map((p) => (
                        <ParameterRow
                          key={p.id}
                          p={p}
                          showMissing={showMissing}
                          onValueChange={handleValueChange}
                          onToggleUnable={handleToggleUnable}
                          registerInput={registerInput}
                          onInputKeyDown={handleInputKeyDown}
                        />
                      ))
                    : null}
                </div>
              </section>
            );
          })}
        </div>
      </form>

      <ControlsConfirmModal
        isOpen={discardOpen}
        title={t("results:entry.discard_title")}
        body={t("results:entry.discard_confirm")}
        confirmLabel={t("results:entry.discard_leave")}
        cancelLabel={t("results:entry.discard_stay")}
        closeAriaLabel={t("common:actions.close")}
        busy={false}
        onConfirm={() => navigate("/worklist")}
        onCancel={() => setDiscardOpen(false)}
      />

      {criticalOpen ? (
        <CriticalGate
          params={criticalParams}
          patientName={sample.patient_name || "—"}
          onCancel={() => setCriticalOpen(false)}
          onConfirm={() => {
            setCriticalOpen(false);
            void runSubmit();
          }}
        />
      ) : null}
    </div>
  );
}

export default ResultEntryScreen;
