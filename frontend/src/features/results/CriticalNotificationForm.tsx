/**
 * "Record critical notification" form (Doc 03 §8.5, Doc 07 §8.4), shown in the
 * Critical Notification panel of a result flagged critical with no record yet.
 * The table is append-only, so a saved record can only be read afterwards.
 */
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { PhoneCall, RefreshCw } from "lucide-react";
import { ApiError } from "../../lib/apiClient";
import { messageForError } from "../../lib/errors";
import { resultsService } from "./resultsService";
import { pushSuccessToast } from "./resultsNotifications";
import type { CriticalNotificationResponse } from "./types";
import desk from "./ui/desk.module.css";
import styles from "./CriticalNotificationForm.module.css";

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

/** Now as a `datetime-local` value on the Pakistan clock, whatever the device zone. */
function pktNowInput(): string {
  return new Date(Date.now() + PKT_OFFSET_MS).toISOString().slice(0, 16);
}

/** Doc 03 R-8: a first name alone does not identify who was told. */
function isFullName(name: string): boolean {
  return name.trim().split(/\s+/).length >= 2;
}

interface CriticalNotificationFormProps {
  resultId: string;
  approvedAt?: string;
  onRecorded: (record: CriticalNotificationResponse) => void;
}

export function CriticalNotificationForm({
  resultId,
  approvedAt,
  onRecorded,
}: CriticalNotificationFormProps): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  const uid = useId();
  const [name, setName] = useState("");
  const [when, setWhen] = useState(pktNowInput);
  // No default: the answer must be the recorder's own.
  const [readBack, setReadBack] = useState<boolean | null>(null);
  const [error, setError] = useState<{
    field: "name" | "when" | "readBack" | "server";
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!approvedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [approvedAt]);

  const waited = approvedAt
    ? Math.max(0, Math.floor((now - Date.parse(approvedAt)) / 60_000))
    : null;

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const fail = (field: "name" | "when" | "readBack", key: string): void =>
      setError({ field, message: t(`results:detail.notify_form.${key}`) });

    if (!isFullName(name)) return fail("name", "name_required");
    const notifiedAt = `${when.slice(0, 16)}:00+05:00`;
    const notifiedMs = Date.parse(notifiedAt);
    if (Number.isNaN(notifiedMs)) return fail("when", "when_required");
    if (notifiedMs > Date.now()) return fail("when", "when_future");
    if (readBack === null) return fail("readBack", "read_back_required");

    setSaving(true);
    setError(null);
    try {
      const record = await resultsService.recordCriticalNotification(resultId, {
        notified_name: name.trim(),
        notified_at: notifiedAt,
        read_back: readBack,
      });
      pushSuccessToast(t("results:detail.notify_form.saved"));
      onRecorded(record);
    } catch (err) {
      setSaving(false);
      if (err instanceof ApiError && err.code === "notification_in_future") {
        return fail("when", "when_future");
      }
      setError({
        field: "server",
        message:
          err instanceof ApiError
            ? messageForError(err, (key) => t(key))
            : t("results:detail.notify_form.save_error"),
      });
    }
  };

  const errorId = `${uid}-error`;
  const describe = (field: string): string | undefined =>
    error?.field === field ? errorId : undefined;
  const errorFor = (field: string): JSX.Element | null =>
    error?.field === field ? (
      <p id={errorId} role="alert" className={desk.fieldError}>
        {error.message}
      </p>
    ) : null;

  return (
    <form
      onSubmit={handleSubmit}
      className={styles.form}
      aria-label={t("results:detail.notify_form.title")}
      noValidate
    >
      {waited !== null ? (
        <p className={styles.waited}>
          {t("results:detail.notify_form.waiting", {
            hours: Math.floor(waited / 60),
            minutes: waited % 60,
          })}
        </p>
      ) : null}

      <div className={styles.fields}>
        <div>
          <label htmlFor={`${uid}-name`} className={desk.label}>
            {t("results:detail.notify_form.name")}
          </label>
          <input
            id={`${uid}-name`}
            type="text"
            value={name}
            maxLength={200}
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
            aria-invalid={error?.field === "name"}
            aria-describedby={describe("name")}
            className={desk.input}
          />
          {errorFor("name")}
        </div>

        <div>
          <label htmlFor={`${uid}-when`} className={desk.label}>
            {t("results:detail.notify_form.when")}
          </label>
          <input
            id={`${uid}-when`}
            type="datetime-local"
            dir="ltr"
            value={when}
            max={pktNowInput()}
            onChange={(e) => setWhen(e.target.value)}
            aria-invalid={error?.field === "when"}
            aria-describedby={describe("when")}
            className={desk.input}
          />
          {errorFor("when")}
        </div>
      </div>

      <fieldset
        className={styles.choices}
        aria-describedby={describe("readBack")}
      >
        <legend className={desk.label}>
          {t("results:detail.notify_form.read_back")}
        </legend>
        {[true, false].map((value) => (
          <label key={String(value)} className={styles.choice}>
            <input
              type="radio"
              name={`${uid}-read-back`}
              checked={readBack === value}
              onChange={() => setReadBack(value)}
            />
            {t(value ? "common:labels.yes" : "common:labels.no")}
          </label>
        ))}
        {errorFor("readBack")}
      </fieldset>

      {errorFor("server")}

      <button
        type="submit"
        disabled={saving}
        className={[desk.secondary, styles.submit].join(" ")}
      >
        {saving ? (
          <RefreshCw
            className={[desk.icon, desk.spin].join(" ")}
            aria-hidden="true"
          />
        ) : (
          <PhoneCall className={desk.icon} aria-hidden="true" />
        )}
        <span>{t("results:detail.notify_form.submit")}</span>
      </button>
    </form>
  );
}
