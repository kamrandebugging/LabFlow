import { useState, type FormEvent, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy, Download, Loader2 } from "lucide-react";

import form from "../auth/AuthForm.module.css";
import styles from "./EnrollScreen.module.css";

/** The one-time recovery codes. Continuing needs the "I saved them" tick. */
export function RecoveryCodes({
  codes,
  email,
  disabled = false,
  busy = false,
  onContinue,
}: {
  codes: string[];
  email: string;
  disabled?: boolean;
  busy?: boolean;
  onContinue: () => void;
}): ReactElement {
  const { t } = useTranslation(["auth", "common"]);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (saved) onContinue();
  };

  const copyCodes = (): void => {
    void navigator.clipboard
      ?.writeText(codes.join("\n"))
      .then(() => setCopied(true));
  };

  const downloadCodes = (): void => {
    const url = URL.createObjectURL(
      new Blob([`${codes.join("\n")}\n`], { type: "text/plain" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "labflow-recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <form className={form.stack} onSubmit={submit}>
      <div className={styles.document}>
        <p className={styles.documentTitle}>
          {t("auth:join.codes_heading")}
          {email ? (
            <>
              {" · "}
              <bdi dir="ltr">{email}</bdi>
            </>
          ) : null}
        </p>
        <ul className={styles.codes} dir="ltr">
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
      </div>
      <div className={styles.codeActions}>
        <button type="button" className={form.secondary} onClick={copyCodes}>
          {copied ? (
            <Check size={15} aria-hidden="true" />
          ) : (
            <Copy size={15} aria-hidden="true" />
          )}
          {copied ? t("common:toast.copied") : t("auth:join.copy_codes")}
        </button>
        <button
          type="button"
          className={form.secondary}
          onClick={downloadCodes}
        >
          <Download size={15} aria-hidden="true" />
          {t("auth:join.download_codes")}
        </button>
      </div>
      <label className={styles.confirmSaved}>
        <input
          type="checkbox"
          checked={saved}
          onChange={(event) => setSaved(event.target.checked)}
        />
        <span>{t("auth:join.saved_confirm")}</span>
      </label>
      <button
        type="submit"
        className={form.primary}
        disabled={disabled || !saved}
      >
        {busy ? (
          <Loader2 className={form.spin} size={16} />
        ) : (
          t("common:actions.continue")
        )}
      </button>
    </form>
  );
}
