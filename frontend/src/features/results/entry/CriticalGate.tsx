import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import desk from "../ui/desk.module.css";
import { DeskDialog } from "../ui/DeskDialog";
import styles from "../ResultEntryScreen.module.css";
import { criticalLimit, sameValue, type TestParamEntry } from "./entryModel";

/**
 * Double entry for critical values: each one is typed a second time from the
 * analyser or worksheet before anything is saved. The first value is not
 * shown, because copying it from the screen would check nothing.
 */
export function CriticalGate({
  params,
  patientName,
  onConfirm,
  onCancel,
}: {
  params: TestParamEntry[];
  patientName: string;
  onConfirm: () => void;
  onCancel: () => void;
}): JSX.Element {
  const { t } = useTranslation("results");
  const uid = useId();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set());

  const matches = (p: TestParamEntry): boolean =>
    sameValue(p.value, typed[p.id] ?? "");
  // A half-typed number is not wrong yet, so mismatches show after leaving.
  const isWrong = (p: TestParamEntry): boolean =>
    checked.has(p.id) && (typed[p.id] ?? "").trim() !== "" && !matches(p);

  return (
    <DeskDialog
      title={t("results:entry.critical_modal_title")}
      icon={
        <AlertTriangle className={styles.criticalIcon} aria-hidden="true" />
      }
      closeLabel={t("results:entry.critical_modal_close")}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className={desk.secondary} onClick={onCancel}>
            {t("results:entry.critical_modal_cancel")}
          </button>
          <button
            type="submit"
            form={`${uid}-form`}
            className={desk.primary}
            disabled={!params.every(matches)}
          >
            <CheckCircle2 className={desk.icon} aria-hidden="true" />
            <span>{t("results:entry.critical_modal_submit")}</span>
          </button>
        </>
      }
    >
      <p className={styles.criticalIntro}>
        <strong>
          <bdi dir="ltr">{patientName}</bdi>
        </strong>
        {" · "}
        {t("results:entry.critical_modal_body")}
      </p>
      <form
        id={`${uid}-form`}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (params.every(matches)) onConfirm();
          else setChecked(new Set(params.map((p) => p.id)));
        }}
      >
        <ul className={styles.criticalList}>
          {params.map((p) => {
            const limit = criticalLimit(p);
            const wrong = isWrong(p);
            const inputId = `${uid}-${p.id}`;
            return (
              <li key={p.id} className={styles.criticalItem}>
                <label htmlFor={inputId} className={styles.paramName}>
                  {t("results:entry.critical_retype", { test: p.name })}
                </label>
                <input
                  id={inputId}
                  type="text"
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  value={typed[p.id] ?? ""}
                  onChange={(event) => {
                    const { value } = event.target;
                    setTyped((prev) => ({ ...prev, [p.id]: value }));
                  }}
                  onBlur={() => setChecked((prev) => new Set(prev).add(p.id))}
                  onPaste={(event) => event.preventDefault()}
                  aria-invalid={wrong}
                  aria-describedby={`${inputId}-help`}
                  className={[desk.input, styles.retype].join(" ")}
                />
                <span id={`${inputId}-help`} className={styles.criticalText}>
                  {wrong ? (
                    <span role="alert">
                      {t("results:entry.critical_mismatch")}
                    </span>
                  ) : limit ? (
                    <bdi>{t(limit.key, limit.values)}</bdi>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </form>
    </DeskDialog>
  );
}
