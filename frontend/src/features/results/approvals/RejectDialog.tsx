import { useId, useState, type FormEvent } from "react";
import { Trans, useTranslation } from "react-i18next";
import { AlertCircle, RefreshCw } from "lucide-react";
import type { ApprovalQueueItem } from "../types";
import desk from "../ui/desk.module.css";
import { DeskDialog } from "../ui/DeskDialog";
import styles from "../ApprovalsQueueScreen.module.css";

const NOTE_LIMIT = 2000;
const COMPONENTS = { bdi: <bdi dir="ltr" />, strong: <strong /> };

export interface RejectDialogProps {
  item: ApprovalQueueItem;
  /** Resolves to an error message, or null once the rejection is recorded. */
  onReject: (note: string) => Promise<string | null>;
  onClose: () => void;
}

/** A rejection always carries a written clinical reason (RS-5). */
export function RejectDialog({
  item,
  onReject,
  onClose,
}: RejectDialogProps): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const uid = useId();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!note.trim()) {
      setError(t("results:approvals.reject_note_required"));
      document.getElementById(`${uid}-note`)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const failure = await onReject(note.trim());
    // On success the parent has already unmounted this dialog.
    if (failure !== null) {
      setError(failure);
      setBusy(false);
    }
  };

  return (
    <DeskDialog
      title={t("results:approvals.reject_modal_title")}
      icon={<AlertCircle className={styles.rejectIcon} aria-hidden="true" />}
      closeLabel={t("results:approvals.close_modal_aria")}
      onClose={onClose}
      actions={
        <>
          <button type="button" onClick={onClose} className={desk.secondary}>
            {t("common:actions.cancel")}
          </button>
          <button
            type="submit"
            form={`${uid}-form`}
            disabled={busy}
            className={desk.danger}
          >
            {busy ? (
              <RefreshCw
                className={[desk.icon, desk.spin].join(" ")}
                aria-hidden="true"
              />
            ) : null}
            <span>{t("results:approvals.confirm_reject")}</span>
          </button>
        </>
      }
    >
      <form
        id={`${uid}-form`}
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <label htmlFor={`${uid}-note`} className={styles.rejectIntro}>
          <Trans
            i18nKey="results:approvals.reject_modal_body"
            values={{ patient: item.patient_name, test: item.test_name }}
            components={COMPONENTS}
          />
        </label>
        <textarea
          id={`${uid}-note`}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            setError(null);
          }}
          placeholder={t("results:approvals.reject_placeholder")}
          aria-invalid={error !== null}
          aria-describedby={error ? `${uid}-error` : undefined}
          rows={4}
          maxLength={NOTE_LIMIT}
          className={desk.input}
        />
        <div className={styles.noteFoot}>
          {error ? (
            <p id={`${uid}-error`} role="alert" className={desk.fieldError}>
              {error}
            </p>
          ) : null}
          <span className={styles.charCount}>
            <bdi dir="ltr">
              {note.length} / {NOTE_LIMIT}
            </bdi>
          </span>
        </div>
      </form>
    </DeskDialog>
  );
}
