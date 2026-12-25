import {
  memo,
  useCallback,
  useId,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AlertCircle, Ban, History, Info, Lock, RotateCcw } from "lucide-react";
import desk from "../ui/desk.module.css";
import { FlagBadge } from "../ui/FlagBadge";
import { parseNumber } from "../ui/gauge";
import { RangeGauge } from "../ui/RangeGauge";
import { formatDay } from "../worklistFormat";
import styles from "../ResultEntryScreen.module.css";
import {
  changeSince,
  criticalLimit,
  entryFlag,
  entryWarning,
  isCritical,
  isMissing,
  isQualitative,
  QUALITATIVE_LIST,
  type TestParamEntry,
} from "./entryModel";

interface ParameterRowProps {
  p: TestParamEntry;
  /** True once a save was refused, so gaps are pointed out in place. */
  showMissing: boolean;
  onValueChange: (id: string, value: string) => void;
  onToggleUnable: (id: string) => void;
  registerInput: (id: string, el: HTMLInputElement | null) => void;
  onInputKeyDown: (
    event: ReactKeyboardEvent<HTMLInputElement>,
    id: string,
  ) => void;
}

/** One ordered test: name, a large value box, and where the value falls. */
export const ParameterRow = memo(function ParameterRow({
  p,
  showMissing,
  onValueChange,
  onToggleUnable,
  registerInput,
  onInputKeyDown,
}: ParameterRowProps): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const hintId = useId();
  const qualitative = isQualitative(p);
  const flag = entryFlag(p);
  const critical = isCritical(p);
  const missing = showMissing && isMissing(p);
  const limit = criticalLimit(p);
  const warning = entryWarning(p);
  const change = changeSince(p);
  const tone = p.saved ? p.saved.tone : critical ? "critical" : flag;
  const rangeText =
    p.rangeDisplay ||
    t(qualitative ? "results:worded_range" : "results:entry.no_range");

  const setInputRef = useCallback(
    (el: HTMLInputElement | null) => registerInput(p.id, el),
    [p.id, registerInput],
  );

  return (
    <div
      className={[
        styles.paramRow,
        critical ? styles.rowCritical : "",
        p.unableToPerform ? styles.rowUnable : "",
      ].join(" ")}
      data-flag={flag ?? "none"}
      data-critical={critical ? "true" : "false"}
      data-unable={p.unableToPerform ? "true" : "false"}
      data-testid={`param-row-${p.id}`}
    >
      <div className={styles.nameCell}>
        <p className={styles.paramName}>
          <bdi dir="ltr">{p.name}</bdi>
        </p>
        {p.unableToPerform ? (
          <span className={styles.unableBadge}>
            <Ban className={styles.smallIcon} aria-hidden="true" />
            {t("results:entry.unable_badge")}
          </span>
        ) : null}
      </div>

      <div className={styles.valueCell}>
        {p.saved ? (
          <p className={styles.savedValue}>
            <bdi dir="ltr">
              <span className={styles.savedNumber}>{p.saved.value}</span>{" "}
              {p.saved.unit}
            </bdi>
          </p>
        ) : (
          <div
            className={styles.inputShell}
            data-tone={tone ?? "none"}
            data-disabled={p.unableToPerform ? "true" : "false"}
          >
            <input
              ref={setInputRef}
              type="text"
              name={`value-${p.id}`}
              // A number pad has no letters and no "<", so words get a keyboard.
              inputMode={qualitative ? "text" : "decimal"}
              list={qualitative ? QUALITATIVE_LIST : undefined}
              autoComplete="off"
              spellCheck={false}
              dir="ltr"
              aria-label={t("results:entry.value_aria", { test: p.name })}
              aria-invalid={missing || undefined}
              aria-describedby={hintId}
              value={p.value}
              onChange={(event) => onValueChange(p.id, event.target.value)}
              onKeyDown={(event) => onInputKeyDown(event, p.id)}
              className={styles.valueInput}
              disabled={p.unableToPerform}
            />
            {p.unit ? (
              <span className={styles.unit} aria-hidden="true">
                <bdi dir="ltr">{p.unit}</bdi>
              </span>
            ) : null}
          </div>
        )}
        <span className={styles.flagSlot} aria-live="polite">
          {tone ? <FlagBadge tone={tone} /> : null}
        </span>
      </div>

      <div id={hintId} className={styles.rangeCell}>
        {p.rangeDisplay ? (
          <>
            <RangeGauge
              range={{
                low: p.refLow,
                high: p.refHigh,
                criticalLow: p.criticalLow,
                criticalHigh: p.criticalHigh,
              }}
              value={parseNumber(
                p.saved ? p.saved.value : p.unableToPerform ? "" : p.value,
              )}
              tone={tone}
              label={t("results:entry.reference_bar_aria", {
                range: rangeText,
              })}
            />
            <span className={styles.rangeText}>
              <bdi dir="ltr">{rangeText}</bdi>
            </span>
          </>
        ) : (
          <span className={styles.noRange}>
            <Info className={styles.smallIcon} aria-hidden="true" />
            <span>{rangeText}</span>
          </span>
        )}
        {critical && limit ? (
          <span className={styles.criticalText}>
            <bdi>{t(limit.key, limit.values)}</bdi>
          </span>
        ) : null}
        {p.rejectedId ? (
          <span className={styles.rejectedText}>
            <RotateCcw className={styles.smallIcon} aria-hidden="true" />
            <span>
              {t("results:entry.was_rejected")}{" "}
              <Link to={`/results/${p.rejectedId}`}>
                {t("results:entry.see_reason")}
              </Link>
            </span>
          </span>
        ) : null}
        {warning ? (
          <span className={styles.warningText} role="status">
            <AlertCircle className={styles.smallIcon} aria-hidden="true" />
            <span>{t(`results:entry.warn_${warning}`)}</span>
          </span>
        ) : null}
        {p.previous ? (
          <span
            className={styles.previousText}
            data-testid={`previous-${p.id}`}
          >
            <History className={styles.smallIcon} aria-hidden="true" />
            <span>
              {t("results:entry.previous")}{" "}
              <bdi dir="ltr" className={styles.previousValue}>
                {[p.previous.value, p.previous.unit].filter(Boolean).join(" ")}
              </bdi>
              {" · "}
              <bdi dir="ltr">{formatDay(p.previous.collected_at)}</bdi>
              {change ? (
                <>
                  {" · "}
                  <bdi dir="ltr" className={styles.previousValue}>
                    {change}
                  </bdi>
                </>
              ) : null}
            </span>
          </span>
        ) : null}
        {missing ? (
          <span className={styles.missingText}>
            {t("results:entry.row_missing")}
          </span>
        ) : null}
      </div>

      <div className={styles.actionCell}>
        {p.saved ? (
          <Link
            to={`/results/${p.saved.id}`}
            className={[desk.quiet, styles.savedLink].join(" ")}
            aria-label={t("results:entry.saved_view_aria", { test: p.name })}
          >
            <Lock className={styles.smallIcon} aria-hidden="true" />
            <span>
              {p.saved.approved
                ? t("results:entry.saved_approved")
                : t("results:entry.saved_waiting")}
            </span>
          </Link>
        ) : (
          /* Comments and recollect requests stay out of this row: the server
             has no field for either, so a note typed here would be lost. */
          <button
            type="button"
            className={[desk.quiet, styles.unableButton].join(" ")}
            aria-label={t("results:entry.unable_aria", { test: p.name })}
            aria-pressed={p.unableToPerform}
            onClick={() => onToggleUnable(p.id)}
          >
            <Ban className={desk.icon} aria-hidden="true" />
            <span>{t("results:entry.unable_short")}</span>
          </button>
        )}
      </div>
    </div>
  );
});
