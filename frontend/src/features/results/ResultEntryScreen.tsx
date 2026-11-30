/**
 * Screen 22: Result Entry (/results/entry/:sampleId).
 *
 * Technician-optimised, keyboard-first entry surface:
 * - sticky patient header + sticky action bar;
 * - parameters grouped into collapsible category cards;
 * - large boxed inputs with inline units and visual reference bars;
 * - live abnormal/critical signalling on every keystroke;
 * - critical-value confirmation gate before submission.
 */

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FlaskConical,
  Info,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  User,
  X,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { sampleService } from "../samples/sampleService";
import type { SampleDetail } from "../samples/types";
import { resultsService } from "./resultsService";
import type { ResultRowInput } from "./types";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import styles from "./ResultEntryScreen.module.css";

interface TestParamEntry {
  id: string;
  name: string;
  category: string;
  unit: string;
  refLow: number | null;
  refHigh: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  rangeDisplay: string;
  value: string;
  comment?: string;
  unableToPerform?: boolean;
  requestRecollect?: boolean;
}

type Flag = "low" | "high" | "normal" | null;
type Density = "comfortable" | "compact";

const UNCATEGORIZED = "__uncategorized__";
const BDI = { bdi: <bdi dir="ltr" /> };

function parseBound(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

/**
 * The numeric part of the range is clinical data and never changes. An empty
 * string means "no range configured"; the screen supplies the translated text.
 */
function formatRangeDisplay(
  low: number | null,
  high: number | null,
  unit: string,
): string {
  if (low !== null && high !== null) {
    return `${low} – ${high} ${unit}`.trim();
  }
  if (low !== null) return `>= ${low} ${unit}`.trim();
  if (high !== null) return `<= ${high} ${unit}`.trim();
  return "";
}

function calculateFlag(p: TestParamEntry): Flag {
  if (!p.value.trim()) return null;
  const num = parseFloat(p.value);
  if (Number.isNaN(num)) return null;
  if (p.refLow !== null && num < p.refLow) return "low";
  if (p.refHigh !== null && num > p.refHigh) return "high";
  if (p.refLow === null && p.refHigh === null) return null;
  return "normal";
}

/** Panic/critical detection uses the configured critical thresholds. */
function isCriticalValue(p: TestParamEntry): boolean {
  if (!p.value.trim()) return false;
  const num = parseFloat(p.value);
  if (Number.isNaN(num)) return false;
  if (p.criticalLow !== null && num <= p.criticalLow) return true;
  if (p.criticalHigh !== null && num >= p.criticalHigh) return true;
  return false;
}

function clampPct(value: number): number {
  return Math.min(100, Math.max(0, value));
}

interface BarGeometry {
  normalLeft: number;
  normalWidth: number;
  dot: number | null;
  dotOutside: boolean;
}

/**
 * Maps a value onto a padded domain so the normal band and the out-of-range
 * zones are both visible. One-sided ranges render a one-sided bar.
 */
function getBarGeometry(
  low: number | null,
  high: number | null,
  value: number | null,
): BarGeometry | null {
  let min: number;
  let max: number;

  if (low !== null && high !== null) {
    const span = Math.abs(high - low);
    const pad = span === 0 ? 1 : span * 0.35;
    min = Math.min(low, high) - pad;
    max = Math.max(low, high) + pad;
  } else if (low !== null) {
    const pad = Math.max(Math.abs(low) * 0.5, 1);
    min = low - pad;
    max = low + pad;
  } else if (high !== null) {
    const pad = Math.max(Math.abs(high) * 0.5, 1);
    min = high - pad;
    max = high + pad;
  } else {
    return null;
  }

  if (max <= min) max = min + 1;
  const toPct = (v: number): number =>
    clampPct(((v - min) / (max - min)) * 100);

  const rawLeft = low !== null ? toPct(low) : 0;
  const rawRight = high !== null ? toPct(high) : 100;
  const normalLeft = Math.min(rawLeft, rawRight);
  const normalWidth = Math.abs(rawRight - rawLeft);
  const dot = value !== null ? toPct(value) : null;
  const dotOutside =
    value !== null &&
    ((low !== null && value < low) || (high !== null && value > high));

  return { normalLeft, normalWidth, dot, dotOutside };
}

interface ReferenceBarProps {
  p: TestParamEntry;
}

function ReferenceBar({ p }: ReferenceBarProps): JSX.Element {
  const { t } = useTranslation(["results"]);
  const parsed = p.value.trim() ? parseFloat(p.value) : null;
  const numeric = parsed !== null && Number.isFinite(parsed) ? parsed : null;
  const geo = getBarGeometry(p.refLow, p.refHigh, numeric);
  const rangeLabel = p.rangeDisplay || t("results:entry.no_range");

  if (!geo) {
    return (
      <div className={styles.refCell}>
        <span
          className={styles.refEmpty}
          role="img"
          aria-label={t("results:entry.no_range")}
          title={t("results:entry.no_range")}
        >
          <Info className={styles.refEmptyIcon} aria-hidden="true" />
          <span>—</span>
        </span>
      </div>
    );
  }

  return (
    <div className={styles.refCell}>
      <div
        className={styles.refBar}
        role="img"
        aria-label={t("results:entry.reference_bar_aria", {
          range: rangeLabel,
        })}
      >
        <span
          className={styles.refZoneOutside}
          style={{ left: 0, width: `${geo.normalLeft}%` }}
        />
        <span
          className={styles.refZoneOutside}
          style={{ left: `${geo.normalLeft + geo.normalWidth}%`, right: 0 }}
        />
        <span
          className={styles.refZoneNormal}
          style={{
            left: `${geo.normalLeft}%`,
            width: `${geo.normalWidth}%`,
          }}
        />
        {p.refLow !== null && (
          <span
            className={styles.refMarker}
            style={{ left: `${geo.normalLeft}%` }}
          />
        )}
        {p.refHigh !== null && (
          <span
            className={styles.refMarker}
            style={{ left: `${geo.normalLeft + geo.normalWidth}%` }}
          />
        )}
        {geo.dot !== null && (
          <span
            className={[
              styles.refDot,
              geo.dotOutside ? styles.refDotOutside : styles.refDotInside,
            ].join(" ")}
            style={{ left: `${geo.dot}%` }}
          />
        )}
      </div>
      <span className={styles.refText}>
        <bdi dir="ltr">{rangeLabel}</bdi>
      </span>
    </div>
  );
}

interface ParameterRowProps {
  p: TestParamEntry;
  onValueChange: (id: string, value: string) => void;
  onCommentChange: (id: string, comment: string) => void;
  onToggleUnable: (id: string) => void;
  onToggleRecollect: (id: string) => void;
  registerInput: (id: string, el: HTMLInputElement | null) => void;
  onInputKeyDown: (
    event: ReactKeyboardEvent<HTMLInputElement>,
    id: string,
  ) => void;
}

const ParameterRow = memo(function ParameterRow({
  p,
  onValueChange,
  onCommentChange,
  onToggleUnable,
  onToggleRecollect,
  registerInput,
  onInputKeyDown,
}: ParameterRowProps): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const [commentOpen, setCommentOpen] = useState(false);

  const flag = calculateFlag(p);
  const critical = isCriticalValue(p);

  const setInputRef = useCallback(
    (el: HTMLInputElement | null) => registerInput(p.id, el),
    [p.id, registerInput],
  );

  const rowClass = [
    styles.paramRow,
    flag === "high" ? styles.rowHigh : "",
    flag === "low" ? styles.rowLow : "",
    flag === "normal" ? styles.rowNormal : "",
    critical ? styles.rowCritical : "",
    p.unableToPerform ? styles.rowUnable : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={rowClass}
      data-flag={flag ?? "none"}
      data-critical={critical ? "true" : "false"}
      data-unable={p.unableToPerform ? "true" : "false"}
      data-testid={`param-row-${p.id}`}
    >
      <div className={styles.paramNameCell}>
        <p className={styles.paramName}>
          <bdi dir="ltr">{p.name}</bdi>
        </p>
        <div className={styles.paramBadges}>
          {p.unableToPerform && (
            <span className={styles.warnBadge}>
              <Ban className={styles.warnIcon} aria-hidden="true" />
              {t("results:entry.unable_badge")}
            </span>
          )}
          {p.requestRecollect && (
            <span className={styles.recollectBadge}>
              <RotateCcw className={styles.warnIcon} aria-hidden="true" />
              {t("results:entry.recollect_badge")}
            </span>
          )}
        </div>
      </div>

      <div className={styles.inputCell}>
        <div
          className={styles.inputShell}
          data-flag={flag ?? "none"}
          data-critical={critical ? "true" : "false"}
          data-disabled={p.unableToPerform ? "true" : "false"}
        >
          <input
            ref={setInputRef}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            aria-label={t("results:entry.value_aria", { test: p.name })}
            value={p.value}
            onChange={(event) => onValueChange(p.id, event.target.value)}
            onKeyDown={(event) => onInputKeyDown(event, p.id)}
            placeholder={
              p.refLow !== null && p.refHigh !== null
                ? t("results:entry.placeholder_example", {
                    value: ((p.refLow + p.refHigh) / 2).toFixed(1),
                  })
                : t("results:entry.placeholder_value")
            }
            className={styles.valueInput}
            disabled={p.unableToPerform}
          />
          {p.unit && (
            <span className={styles.unitSuffix} aria-hidden="true">
              <bdi dir="ltr">{p.unit}</bdi>
            </span>
          )}
        </div>

        {flag && (
          <span
            className={[
              styles.flagBadge,
              flag === "high"
                ? styles.flagHigh
                : flag === "low"
                  ? styles.flagLow
                  : styles.flagNormal,
            ].join(" ")}
          >
            {t(`common:status.flag.${flag}`)}
          </span>
        )}
        {critical && (
          <span className={[styles.flagBadge, styles.flagCritical].join(" ")}>
            <AlertTriangle className={styles.flagIcon} aria-hidden="true" />
            {t("common:status.flag.critical")}
          </span>
        )}
      </div>

      <ReferenceBar p={p} />

      <div className={styles.rowActions}>
        <button
          type="button"
          className={[
            styles.iconButton,
            commentOpen ? styles.iconButtonActive : "",
          ].join(" ")}
          aria-label={t("results:entry.comment_action_aria", {
            test: p.name,
          })}
          aria-pressed={commentOpen}
          title={t("results:entry.add_comment")}
          onClick={() => setCommentOpen((open) => !open)}
        >
          <MessageSquare className={styles.rowActionIcon} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={[
            styles.iconButton,
            p.unableToPerform ? styles.iconButtonActive : "",
          ].join(" ")}
          aria-label={t("results:entry.unable_aria", { test: p.name })}
          aria-pressed={Boolean(p.unableToPerform)}
          title={t("results:entry.unable_action")}
          onClick={() => onToggleUnable(p.id)}
        >
          <Ban className={styles.rowActionIcon} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={[
            styles.iconButton,
            p.requestRecollect ? styles.iconButtonWarning : "",
          ].join(" ")}
          aria-label={t("results:entry.recollect_aria", { test: p.name })}
          aria-pressed={Boolean(p.requestRecollect)}
          title={t("results:entry.recollect_action")}
          onClick={() => onToggleRecollect(p.id)}
        >
          <RotateCcw className={styles.rowActionIcon} aria-hidden="true" />
        </button>
      </div>

      {commentOpen && (
        <div className={styles.commentBox}>
          <textarea
            className={styles.commentInput}
            aria-label={t("results:entry.comment_aria", { test: p.name })}
            value={p.comment ?? ""}
            onChange={(event) => onCommentChange(p.id, event.target.value)}
            placeholder={t("results:entry.comment_placeholder", {
              test: p.name,
            })}
            rows={2}
          />
          <div className={styles.commentActions}>
            <button
              type="button"
              className={styles.textButton}
              onClick={() => setCommentOpen(false)}
            >
              {t("results:entry.comment_save")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(
    new Set(),
  );
  const [density, setDensity] = useState<Density>("comfortable");
  const [showCriticalConfirm, setShowCriticalConfirm] = useState(false);
  const [criticalConfirmed, setCriticalConfirmed] = useState(false);
  const [pendingSubmit, setPendingSubmit] = useState(false);

  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const orderedIdsRef = useRef<string[]>([]);
  const didAutoFocus = useRef(false);
  const saveRef = useRef<() => void>(() => {});
  const dirtyRef = useRef(false);
  const showCriticalRef = useRef(false);

  /** API errors map through the catalogue; anything else uses screen text. */
  const describeError = (err: unknown, fallbackKey: string): string =>
    err instanceof ApiError
      ? messageForError(err, (key) => t(key))
      : t(fallbackKey);

  const formatTimestamp = (iso?: string | null): string => {
    if (!iso) return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString([], {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  };

  useEffect(() => {
    if (!sampleId) return;

    async function loadData() {
      try {
        setLoading(true);
        setErrorMessage(null);
        const data = await sampleService.getSample(sampleId!);
        setSample(data);

        // Build parameters strictly from the sample's real ordered tests.
        const entries: TestParamEntry[] = (data?.sample_tests ?? []).map(
          (st) => {
            const unit = st.unit ?? st.reference_range?.unit ?? "";
            const refLow = parseBound(st.reference_range?.low);
            const refHigh = parseBound(st.reference_range?.high);
            return {
              id: st.test_id,
              name: st.test_name || st.test_code,
              category: st.category || "",
              unit,
              refLow,
              refHigh,
              criticalLow: parseBound(st.reference_range?.critical_low),
              criticalHigh: parseBound(st.reference_range?.critical_high),
              rangeDisplay: formatRangeDisplay(refLow, refHigh, unit),
              value: "",
            };
          },
        );

        setParams(entries);
      } catch (err) {
        setErrorMessage(describeError(err, "results:entry.load_error"));
      } finally {
        setLoading(false);
      }
    }

    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sampleId]);

  const handleValueChange = useCallback((id: string, value: string) => {
    setParams((prev) =>
      prev.map((p) => (p.id === id ? { ...p, value } : p)),
    );
  }, []);

  const handleCommentChange = useCallback((id: string, comment: string) => {
    setParams((prev) =>
      prev.map((p) => (p.id === id ? { ...p, comment } : p)),
    );
  }, []);

  const handleToggleUnable = useCallback((id: string) => {
    setParams((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, unableToPerform: !p.unableToPerform } : p,
      ),
    );
  }, []);

  const handleToggleRecollect = useCallback((id: string) => {
    setParams((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, requestRecollect: !p.requestRecollect } : p,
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

  const focusNext = useCallback((id: string): boolean => {
    const ids = orderedIdsRef.current;
    const index = ids.indexOf(id);
    if (index === -1) return false;
    for (let i = index + 1; i < ids.length; i += 1) {
      const nextId = ids[i];
      if (!nextId) continue;
      const el = inputRefs.current.get(nextId);
      if (el && !el.disabled) {
        el.focus();
        return true;
      }
    }
    return false;
  }, []);

  const handleInputKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLInputElement>, id: string) => {
      if (event.key !== "Tab" && event.key !== "Enter") return;
      // Let Shift+Tab leave the input group naturally.
      if (event.key === "Tab" && event.shiftKey) return;
      const moved = focusNext(id);
      if (moved) {
        event.preventDefault();
      } else if (event.key === "Enter") {
        event.preventDefault();
      }
    },
    [focusNext],
  );

  const toggleCategory = useCallback((key: string) => {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const groups = useMemo(() => {
    const map = new Map<string, TestParamEntry[]>();
    for (const p of params) {
      const key = p.category.trim() || UNCATEGORIZED;
      const list = map.get(key);
      if (list) list.push(p);
      else map.set(key, [p]);
    }
    return Array.from(map.entries()).map(([key, items]) => ({
      key,
      label:
        key === UNCATEGORIZED
          ? t("results:entry.uncategorized")
          : key,
      items,
    }));
  }, [params, t]);

  orderedIdsRef.current = params
    .filter((p) => !p.unableToPerform)
    .map((p) => p.id);

  const total = params.length;
  const filledCount = useMemo(
    () => params.filter((p) => p.value.trim().length > 0).length,
    [params],
  );
  const abnormalCount = useMemo(
    () =>
      params.filter((p) => {
        const flag = calculateFlag(p);
        return flag === "high" || flag === "low";
      }).length,
    [params],
  );
  const criticalParams = useMemo(
    () => params.filter(isCriticalValue),
    [params],
  );

  const isDirty = params.some(
    (p) =>
      p.value.trim().length > 0 ||
      Boolean(p.comment?.trim()) ||
      Boolean(p.unableToPerform) ||
      Boolean(p.requestRecollect),
  );

  dirtyRef.current = isDirty;
  showCriticalRef.current = showCriticalConfirm;

  // Auto-focus the first empty value input once the specimen has loaded.
  useEffect(() => {
    if (loading || didAutoFocus.current || params.length === 0) return;
    const target =
      params.find((p) => !p.value.trim() && !p.unableToPerform) ??
      params.find((p) => !p.unableToPerform);
    if (!target) return;
    const el = inputRefs.current.get(target.id);
    if (el) {
      el.focus();
      didAutoFocus.current = true;
    }
  }, [loading, params]);

  const runSubmit = async () => {
    if (!sampleId) return;
    try {
      setSubmitting(true);
      setErrorMessage(null);

      // TODO(results): include `comment` and `request_recollect` in the
      // payload once the batch-results API accepts those optional fields.
      const rows: ResultRowInput[] = params
        .filter((p) => p.value.trim().length > 0)
        .map((p) => ({
          test_id: p.id,
          value: p.value.trim(),
          unit: p.unit,
        }));

      await resultsService.submitResults(sampleId, rows);
      setSuccessMessage(t("results:entry.save_success"));
      setTimeout(() => {
        navigate("/worklist");
      }, 1200);
    } catch (err) {
      setErrorMessage(describeError(err, "results:entry.submit_error"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSave = (event?: FormEvent) => {
    event?.preventDefault();
    if (submitting) return;
    setErrorMessage(null);

    // Validation: every ordered test must be filled or explicitly marked
    // unable to perform. Saving remains all-or-nothing.
    const emptyItem = params.find(
      (p) => !p.value.trim() && !p.unableToPerform,
    );
    if (emptyItem) {
      setErrorMessage(t("results:entry.values_required"));
      return;
    }

    if (criticalParams.length > 0) {
      setCriticalConfirmed(false);
      setPendingSubmit(true);
      setShowCriticalConfirm(true);
      return;
    }

    void runSubmit();
  };

  saveRef.current = () => handleSave();

  const closeCriticalModal = () => {
    setShowCriticalConfirm(false);
    setPendingSubmit(false);
    setCriticalConfirmed(false);
  };

  const handleCriticalConfirm = () => {
    if (!criticalConfirmed) return;
    setShowCriticalConfirm(false);
    setPendingSubmit(false);
    setCriticalConfirmed(false);
    void runSubmit();
  };

  const handleCancel = () => {
    if (isDirty) {
      try {
        if (!window.confirm(t("results:entry.discard_confirm"))) return;
      } catch {
        // jsdom and locked-down browsers may not implement confirm().
      }
    }
    navigate("/worklist");
  };

  // Keyboard shortcuts: Ctrl/Cmd+S saves, Esc cancels/back.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveRef.current();
        return;
      }
      if (event.key === "Escape") {
        if (showCriticalRef.current) {
          setShowCriticalConfirm(false);
          setPendingSubmit(false);
          setCriticalConfirmed(false);
          return;
        }
        if (dirtyRef.current) {
          try {
            if (!window.confirm(t("results:entry.discard_confirm"))) return;
          } catch {
            // Ignore unavailable confirm().
          }
        }
        navigate("/worklist");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, t]);

  const criticalThreshold = (p: TestParamEntry): string => {
    const unit = p.unit ? ` ${p.unit}` : "";
    if (p.criticalLow !== null && p.criticalHigh !== null) {
      return t("results:entry.critical_threshold_both", {
        low: `${p.criticalLow}${unit}`,
        high: `${p.criticalHigh}${unit}`,
      });
    }
    if (p.criticalLow !== null) {
      return t("results:entry.critical_threshold_low", {
        low: `${p.criticalLow}${unit}`,
      });
    }
    if (p.criticalHigh !== null) {
      return t("results:entry.critical_threshold_high", {
        high: `${p.criticalHigh}${unit}`,
      });
    }
    return p.rangeDisplay || t("results:entry.no_range");
  };

  // Role Denied View (403)
  if (!isAuthorized) {
    return (
      <div className={styles.pageContainer}>
        <div className={styles.deniedCard}>
          <div className={styles.deniedIconCircle}>
            <ShieldAlert className={styles.deniedIcon} aria-hidden="true" />
          </div>
          <h2 className={styles.deniedTitle}>
            {t("results:access_denied.title")}
          </h2>
          <p className={styles.deniedBody}>{t("results:entry.denied_body")}</p>
          <Link to="/worklist" className={styles.outlinePill}>
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
            <span>{t("results:entry.back_to_worklist")}</span>
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className={styles.pageContainer}>
        <div className={styles.loadingPanel}>
          <RefreshCw className={styles.loadingSpinner} aria-hidden="true" />
          <span className="text-sm font-medium">
            {t("results:entry.loading")}
          </span>
        </div>
      </div>
    );
  }

  if (!sample) {
    return (
      <div className={styles.pageContainer}>
        <div className={styles.deniedCard}>
          <div className={styles.deniedIconCircle}>
            <FlaskConical className={styles.deniedIcon} aria-hidden="true" />
          </div>
          <h2 className={styles.deniedTitle}>
            {t("results:entry.empty_title")}
          </h2>
          <p className={styles.deniedBody}>
            {errorMessage ?? t("results:entry.load_error")}
          </p>
          <Link to="/worklist" className={styles.outlinePill}>
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
            <span>{t("results:entry.back_to_worklist")}</span>
          </Link>
        </div>
      </div>
    );
  }

  const patientSex =
    sample.patient_sex === "M"
      ? t("results:sex_male")
      : sample.patient_sex === "F"
        ? t("results:sex_female")
        : "—";

  return (
    <div className={styles.pageContainer}>
      {/* Sticky patient header */}
      <header className={styles.stickyHeader}>
        <div className={styles.stickyTopRow}>
          <nav
            aria-label={t("results:breadcrumb_aria")}
            className={styles.breadcrumb}
          >
            <Link to="/worklist" className={styles.breadcrumbLink}>
              {t("results:worklist.title")}
            </Link>
            <span className={styles.breadcrumbSep}>/</span>
            <span className={styles.accessionBadge} data-testid="accession-id">
              {sample.accession_id ? (
                <bdi dir="ltr">{sample.accession_id}</bdi>
              ) : (
                "—"
              )}
            </span>
          </nav>

          <div
            className={styles.densityToggle}
            role="group"
            aria-label={t("results:entry.density_label")}
          >
            <button
              type="button"
              className={[
                styles.densityButton,
                density === "compact" ? styles.densityButtonActive : "",
              ].join(" ")}
              aria-pressed={density === "compact"}
              onClick={() => setDensity("compact")}
            >
              {t("results:entry.density_compact")}
            </button>
            <button
              type="button"
              className={[
                styles.densityButton,
                density === "comfortable" ? styles.densityButtonActive : "",
              ].join(" ")}
              aria-pressed={density === "comfortable"}
              onClick={() => setDensity("comfortable")}
            >
              {t("results:entry.density_comfortable")}
            </button>
          </div>
        </div>

        <div className={styles.stickyBottomRow}>
          <div className={styles.patientBadge}>
            <User className={styles.patientIcon} aria-hidden="true" />
            <span>
              {sample.patient_name ? (
                <bdi dir="ltr">{sample.patient_name}</bdi>
              ) : (
                "—"
              )}
            </span>
            <span className={styles.patientDivider}>·</span>
            <span className={styles.patientMeta}>
              {patientSex},{" "}
              {sample.patient_age_years !== undefined ? (
                <Trans
                  i18nKey="results:age_short"
                  values={{ age: sample.patient_age_years }}
                  components={BDI}
                />
              ) : (
                "—"
              )}
            </span>
            <span className={styles.patientDivider}>·</span>
            <span className={styles.patientMrn}>
              {sample.patient_mrn ? (
                <bdi dir="ltr">{sample.patient_mrn}</bdi>
              ) : (
                "—"
              )}
            </span>
          </div>

          <div className={styles.headerMeta}>
            <span className={styles.statusPill}>
              <span className={styles.statusDot} />
              {t("results:entry.accession_active")}
            </span>
            <span className={styles.benchBadge}>
              <FlaskConical className={styles.benchIcon} aria-hidden="true" />
              <span>{t("results:entry.bench_station")}</span>
              <span className={styles.benchValue}>
                {sample.bench_code ? (
                  <bdi dir="ltr">{sample.bench_code}</bdi>
                ) : (
                  t("results:entry.not_assigned")
                )}
              </span>
            </span>
          </div>
        </div>

        <div
          className={styles.progressTrack}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={filledCount}
          aria-label={t("results:entry.progress_label")}
        >
          <span
            className={styles.progressFill}
            style={{ width: `${total ? (filledCount / total) * 100 : 0}%` }}
          />
        </div>
      </header>

      <div className={styles.contentGrid}>
        {/* Left sidebar */}
        <aside className={styles.sidebar}>
          <section className={styles.sidebarCard}>
            <div className={styles.sidebarCardHeader}>
              <User className={styles.sidebarIcon} aria-hidden="true" />
              <h2 className={styles.sidebarCardTitle}>
                {t("results:entry.patient_card_title")}
              </h2>
            </div>
            <p className={styles.sidebarPatientName}>
              {sample.patient_name ? (
                <bdi dir="ltr">{sample.patient_name}</bdi>
              ) : (
                "—"
              )}
            </p>
            <dl className={styles.metaList}>
              <div className={styles.metaRow}>
                <dt>{t("results:entry.mrn_label")}</dt>
                <dd>
                  {sample.patient_mrn ? (
                    <bdi dir="ltr">{sample.patient_mrn}</bdi>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div className={styles.metaRow}>
                <dt>{t("results:entry.age_sex_label")}</dt>
                <dd>
                  {patientSex},{" "}
                  {sample.patient_age_years !== undefined ? (
                    <Trans
                      i18nKey="results:age_short"
                      values={{ age: sample.patient_age_years }}
                      components={BDI}
                    />
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
            </dl>
          </section>

          <section className={styles.sidebarCard}>
            <div className={styles.sidebarCardHeader}>
              <FlaskConical
                className={styles.sidebarIcon}
                aria-hidden="true"
              />
              <h2 className={styles.sidebarCardTitle}>
                {t("results:entry.specimen_card_title")}
              </h2>
            </div>
            <dl className={styles.metaList}>
              <div className={styles.metaRow}>
                <dt>{t("results:entry.accession_label")}</dt>
                <dd>
                  {sample.accession_id ? (
                    <bdi dir="ltr">{sample.accession_id}</bdi>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div className={styles.metaRow}>
                <dt>{t("results:entry.status_label")}</dt>
                <dd>
                  <span className={styles.statusPill}>
                    <span className={styles.statusDot} />
                    {t("results:entry.accession_active")}
                  </span>
                </dd>
              </div>
              <div className={styles.metaRow}>
                <dt>{t("results:entry.collection_timestamp")}</dt>
                <dd
                  className={styles.monoValue}
                  data-testid="collection-timestamp"
                >
                  <bdi dir="ltr">{formatTimestamp(sample.collected_at)}</bdi>
                </dd>
              </div>
              <div className={styles.metaRow}>
                <dt>{t("results:entry.technician_on_duty")}</dt>
                <dd>
                  <bdi dir="ltr">
                    {user?.name || user?.email || "—"}
                  </bdi>
                </dd>
              </div>
              <div className={styles.metaRow}>
                <dt>{t("results:entry.bench_station")}</dt>
                <dd>
                  {sample.bench_code ? (
                    <bdi dir="ltr">{sample.bench_code}</bdi>
                  ) : (
                    t("results:entry.not_assigned")
                  )}
                </dd>
              </div>
            </dl>
          </section>

          <section className={styles.sidebarCard}>
            <div className={styles.sidebarCardHeader}>
              <BadgeCheck
                className={styles.sidebarIcon}
                aria-hidden="true"
              />
              <h2 className={styles.sidebarCardTitle}>
                {t("results:entry.ordered_tests")}
              </h2>
              <span className={styles.countBadge}>
                <bdi dir="ltr">{total}</bdi>
              </span>
            </div>
            {params.length > 0 ? (
              <ul className={styles.testList}>
                {params.map((p) => (
                  <li key={p.id} className={styles.testListItem}>
                    <span className={styles.testDot} aria-hidden="true" />
                    <span className={styles.testName}>
                      <bdi dir="ltr">{p.name}</bdi>
                    </span>
                    {p.unit && (
                      <span className={styles.testUnit}>
                        <bdi dir="ltr">{p.unit}</bdi>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.emptyText}>
                {t("results:entry.ordered_tests_empty")}
              </p>
            )}
          </section>
        </aside>

        {/* Right entry area */}
        <main className={styles.entryArea} data-density={density}>
          {successMessage && (
            <div
              role="status"
              className={[styles.banner, styles.successBanner].join(" ")}
            >
              <CheckCircle2 className={styles.bannerIcon} aria-hidden="true" />
              <span>{successMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className={[styles.banner, styles.errorBanner].join(" ")}
            >
              <AlertCircle className={styles.bannerIcon} aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {params.length === 0 ? (
            <div className={styles.emptyCard}>
              <div className={styles.emptyIconCircle}>
                <FlaskConical
                  className={styles.emptyIcon}
                  aria-hidden="true"
                />
              </div>
              <h2 className={styles.emptyTitle}>
                {t("results:entry.empty_title")}
              </h2>
              <p className={styles.emptyBody}>
                {t("results:entry.empty_row")}
              </p>
              <Link to="/worklist" className={styles.outlinePill}>
                <ArrowLeft
                  className="w-4 h-4 rtl:rotate-180"
                  aria-hidden="true"
                />
                <span>{t("results:entry.back_to_worklist")}</span>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSave} className={styles.form}>
              <div className={styles.formHintRow}>
                <span className={styles.hint}>
                  <Info className={styles.hintIcon} aria-hidden="true" />
                  {t("results:entry.double_check")}
                </span>
                <span className={styles.shortcutHint}>
                  {t("results:entry.shortcut_hint")}
                </span>
              </div>

              {groups.map((group, index) => {
                const groupId = `param-group-${index}`;
                const collapsed = collapsedCategories.has(group.key);
                const filled = group.items.filter((p) =>
                  p.value.trim(),
                ).length;
                const complete = group.items.every((p) => p.value.trim());

                return (
                  <section key={group.key} className={styles.groupCard}>
                    <button
                      type="button"
                      className={styles.groupHeader}
                      aria-expanded={!collapsed}
                      aria-controls={groupId}
                      title={
                        collapsed
                          ? t("results:entry.expand_group_aria", {
                              category: group.label,
                            })
                          : t("results:entry.collapse_group_aria", {
                              category: group.label,
                            })
                      }
                      onClick={() => toggleCategory(group.key)}
                    >
                      <span
                        className={styles.groupChevron}
                        aria-hidden="true"
                      >
                        {collapsed ? (
                          <ChevronRight className={styles.chevronIcon} />
                        ) : (
                          <ChevronDown className={styles.chevronIcon} />
                        )}
                      </span>
                      <span className={styles.groupName}>
                        <bdi dir="ltr">{group.label}</bdi>
                      </span>
                      <span className={styles.groupCount}>
                        {t("results:entry.group_count", {
                          count: group.items.length,
                        })}
                      </span>
                      <span
                        className={[
                          styles.groupFill,
                          complete ? styles.groupFillDone : "",
                        ].join(" ")}
                      >
                        {complete ? (
                          <>
                            <CheckCircle2
                              className={styles.groupFillIcon}
                              aria-hidden="true"
                            />
                            <span className={styles.srOnly}>
                              {t("results:entry.group_all_filled")}
                            </span>
                          </>
                        ) : (
                          <bdi dir="ltr">
                            {t("results:entry.group_filled", {
                              filled,
                              total: group.items.length,
                            })}
                          </bdi>
                        )}
                      </span>
                    </button>

                    {!collapsed && (
                      <div id={groupId} className={styles.groupBody}>
                        {group.items.map((p) => (
                          <ParameterRow
                            key={p.id}
                            p={p}
                            onValueChange={handleValueChange}
                            onCommentChange={handleCommentChange}
                            onToggleUnable={handleToggleUnable}
                            onToggleRecollect={handleToggleRecollect}
                            registerInput={registerInput}
                            onInputKeyDown={handleInputKeyDown}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}

              <div className={styles.policyNote}>
                <Info className={styles.policyIcon} aria-hidden="true" />
                <span>
                  <Trans
                    i18nKey="results:entry.policy_note"
                    components={BDI}
                  />
                </span>
              </div>

              {/* Sticky action bar */}
              <footer className={styles.actionBar}>
                <button
                  type="button"
                  onClick={handleCancel}
                  className={styles.outlinePill}
                >
                  {t("common:actions.cancel")}
                </button>

                <div className={styles.actionStats}>
                  <span className={styles.stat}>
                    <bdi dir="ltr">
                      {t("results:entry.filled_count", {
                        filled: filledCount,
                        total,
                      })}
                    </bdi>
                  </span>
                  {abnormalCount > 0 && (
                    <span className={[styles.stat, styles.statAbnormal].join(" ")}>
                      <bdi dir="ltr">
                        {t("results:entry.abnormal_count", {
                          count: abnormalCount,
                        })}
                      </bdi>
                    </span>
                  )}
                  {criticalParams.length > 0 && (
                    <span className={[styles.stat, styles.statCritical].join(" ")}>
                      <AlertTriangle
                        className={styles.statIcon}
                        aria-hidden="true"
                      />
                      <bdi dir="ltr">
                        {t("results:entry.critical_count", {
                          count: criticalParams.length,
                        })}
                      </bdi>
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting || pendingSubmit}
                  className={styles.primaryBlackPill}
                >
                  {submitting ? (
                    <>
                      <RefreshCw
                        className="w-4 h-4 animate-spin"
                        aria-hidden="true"
                      />
                      <span>{t("results:entry.saving")}</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" aria-hidden="true" />
                      <span>{t("results:entry.save")}</span>
                    </>
                  )}
                </button>
              </footer>
            </form>
          )}
        </main>
      </div>

      {/* Critical-value confirmation gate */}
      {showCriticalConfirm && (
        <div className={styles.modalBackdrop} role="presentation">
          <div
            className={styles.modalPanel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="critical-modal-title"
          >
            <div className={styles.modalHeader}>
              <h2 id="critical-modal-title" className={styles.modalTitle}>
                <AlertTriangle
                  className={styles.modalTitleIcon}
                  aria-hidden="true"
                />
                {t("results:entry.critical_modal_title")}
              </h2>
              <button
                type="button"
                className={styles.iconButton}
                aria-label={t("results:entry.critical_modal_cancel")}
                onClick={closeCriticalModal}
              >
                <X className={styles.rowActionIcon} aria-hidden="true" />
              </button>
            </div>

            <p className={styles.modalBody}>
              {t("results:entry.critical_modal_body")}
            </p>

            <div className={styles.criticalTableWrap}>
              <table className={styles.criticalTable}>
                <thead>
                  <tr>
                    <th scope="col">
                      {t("results:entry.critical_modal_parameter")}
                    </th>
                    <th scope="col">
                      {t("results:entry.critical_modal_value")}
                    </th>
                    <th scope="col">
                      {t("results:entry.critical_modal_threshold")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {criticalParams.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <bdi dir="ltr">{p.name}</bdi>
                      </td>
                      <td>
                        <bdi dir="ltr">
                          {p.value} {p.unit}
                        </bdi>
                      </td>
                      <td>
                        <bdi dir="ltr">{criticalThreshold(p)}</bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <label className={styles.confirmCheck}>
              <input
                type="checkbox"
                checked={criticalConfirmed}
                onChange={(event) =>
                  setCriticalConfirmed(event.target.checked)
                }
              />
              <span>{t("results:entry.critical_modal_confirm")}</span>
            </label>

            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.outlinePill}
                onClick={closeCriticalModal}
              >
                {t("results:entry.critical_modal_cancel")}
              </button>
              <button
                type="button"
                className={styles.primaryBlackPill}
                disabled={!criticalConfirmed || submitting}
                onClick={handleCriticalConfirm}
              >
                {submitting ? (
                  <>
                    <RefreshCw
                      className="w-4 h-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>{t("results:entry.saving")}</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2
                      className="w-4 h-4"
                      aria-hidden="true"
                    />
                    <span>{t("results:entry.critical_modal_submit")}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quiet footer provenance, matching the rest of the app */}
      <div className={styles.provenance}>
        <span>{t("results:entry.direct_lis")}</span>
        <span className={styles.protocol}>
          <Trans i18nKey="results:entry.protocol" components={BDI} />
        </span>
        <Clock className={styles.provenanceIcon} aria-hidden="true" />
      </div>
    </div>
  );
}

export default ResultEntryScreen;
