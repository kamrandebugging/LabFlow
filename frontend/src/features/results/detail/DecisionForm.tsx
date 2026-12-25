import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Check, CheckCircle2, RefreshCw, X } from "lucide-react";
import { pushErrorToast } from "../resultsNotifications";
import desk from "../ui/desk.module.css";
import styles from "../ResultDetailScreen.module.css";

export interface DecisionInput {
  decision: "approved" | "rejected";
  note: string;
  attestation: boolean;
}

export interface DecisionFormProps {
  /** An amendment is decided with a note either way. */
  isAmendment: boolean;
  /** Resolves to an error message, or null once the decision is recorded. */
  onDecide: (input: DecisionInput) => Promise<string | null>;
}

/** Approve needs the range review ticked; reject needs a written reason. */
export function DecisionForm({
  isAmendment,
  onDecide,
}: DecisionFormProps): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const [decision, setDecision] = useState<"approved" | "rejected">("approved");
  const [note, setNote] = useState("");
  const [attestation, setAttestation] = useState(false);
  const [error, setError] = useState<{ note: boolean; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const noteRequired = decision === "rejected" || isAmendment;

  const fail = (text: string, onNote: boolean): void => {
    setError({ note: onNote, text });
    pushErrorToast(text);
    if (onNote) document.getElementById("decision-note-input")?.focus();
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (noteRequired && !note.trim()) {
      fail(
        t(
          decision === "rejected"
            ? "results:detail.rejection_note_required"
            : "results:detail.amendment_note_required",
        ),
        true,
      );
      return;
    }
    if (decision === "approved" && !attestation) {
      fail(t("results:detail.attestation_required"), false);
      return;
    }
    setBusy(true);
    setError(null);
    const failure = await onDecide({
      decision,
      note: note.trim(),
      attestation: decision === "approved" && attestation,
    });
    setBusy(false);
    if (failure === null) setDone(true);
    else fail(failure, false);
  };

  const options = [
    {
      value: "approved",
      Icon: Check,
      label: t("results:detail.approve"),
      help: t("results:detail.release_to_ehr"),
    },
    {
      value: "rejected",
      Icon: X,
      label: t("results:detail.reject"),
      help: t("results:detail.request_recollect"),
    },
  ] as const;

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className={styles.decisionForm}
      noValidate
    >
      <div
        className={styles.options}
        role="radiogroup"
        aria-label={t("results:detail.decision_title")}
      >
        {options.map(({ value, Icon, label, help }) => (
          <label key={value} className={styles.option} data-choice={value}>
            <input
              type="radio"
              name="decision"
              value={value}
              checked={decision === value}
              onChange={() => {
                setDecision(value);
                setError(null);
              }}
              className={desk.srOnly}
            />
            <Icon className={desk.icon} aria-hidden="true" />
            <span className={styles.optionLabel}>{label}</span>
            <span className={styles.optionHelp}>{help}</span>
          </label>
        ))}
      </div>

      <div>
        <label htmlFor="decision-note-input" className={desk.label}>
          {t("results:detail.decision_note")}
          {noteRequired ? (
            <span className={styles.required}>
              {" "}
              {t("common:labels.required")}
            </span>
          ) : null}
        </label>
        <textarea
          id="decision-note-input"
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            setError(null);
          }}
          placeholder={t("results:detail.decision_placeholder")}
          aria-invalid={error?.note ?? false}
          aria-describedby={error ? "decision-error" : undefined}
          rows={3}
          className={desk.input}
        />
        {error ? (
          <p id="decision-error" className={desk.fieldError}>
            {error.text}
          </p>
        ) : null}
      </div>

      {decision === "approved" ? (
        <label className={styles.attestation}>
          <input
            type="checkbox"
            checked={attestation}
            onChange={(event) => {
              setAttestation(event.target.checked);
              setError(null);
            }}
          />
          <span>{t("results:detail.attestation")}</span>
        </label>
      ) : null}

      <button
        type="submit"
        disabled={busy || done || (decision === "approved" && !attestation)}
        className={[desk.primary, styles.submit].join(" ")}
      >
        {busy ? (
          <RefreshCw
            className={[desk.icon, desk.spin].join(" ")}
            aria-hidden="true"
          />
        ) : (
          <CheckCircle2 className={desk.icon} aria-hidden="true" />
        )}
        <span>
          {busy
            ? t("results:detail.transmitting")
            : t("results:detail.submit_decision")}
        </span>
      </button>
      <p className={desk.hint}>{t("results:detail.decision_locked")}</p>
    </form>
  );
}
