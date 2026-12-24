import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { useDialogFocus } from "../../lib/dialogFocus";
import { registerStepUpPrompt } from "../../lib/stepUp";
import { OtpCells } from "./OtpCells";
import { emptyOtp } from "./otp";
import styles from "../../components/ui/PostLoginNotice.module.css";

interface Ask {
  wrong: boolean;
  resolve: (code: string | null) => void;
}

/** Asks for a fresh authenticator code when the server wants one. */
export function StepUpDialog(): JSX.Element | null {
  const { t } = useTranslation(["auth", "common"]);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [digits, setDigits] = useState<string[]>(emptyOtp);
  const askRef = useRef<Ask | null>(null);

  const finish = (code: string | null): void => {
    const current = askRef.current;
    askRef.current = null;
    setAsk(null);
    current?.resolve(code);
  };

  const panelRef = useDialogFocus<HTMLFormElement>(ask !== null, () =>
    finish(null),
  );

  useEffect(() => {
    const unregister = registerStepUpPrompt(
      (wrong) =>
        new Promise((resolve) => {
          // Two requests at once: only the newest question can be answered.
          askRef.current?.resolve(null);
          askRef.current = { wrong, resolve };
          setDigits(emptyOtp());
          setAsk(askRef.current);
        }),
    );
    return () => {
      unregister();
      askRef.current?.resolve(null);
      askRef.current = null;
    };
  }, []);

  // This opens on top of drawers that close on Escape too. Catch the key
  // before them, so it closes only this dialog.
  useEffect(() => {
    if (!ask) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      finish(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [ask]);

  if (!ask) return null;

  const code = digits.join("");
  const complete = code.length === digits.length;
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (complete) finish(code);
  };

  return (
    <div className={styles.overlay} role="presentation">
      <form
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="step-up-title"
        className={styles.card}
        onSubmit={submit}
      >
        <h2 id="step-up-title" className={styles.title}>
          {t("auth:totp.title")}
        </h2>
        <p className={styles.body}>{t("auth:totp.guidance")}</p>
        {ask.wrong && (
          <p role="alert" className={`${styles.body} ${styles.error}`}>
            {t("auth:errors.wrong_code")}
          </p>
        )}
        <div className={styles.body}>
          <OtpCells
            label={t("auth:totp.code_label")}
            value={digits}
            onChange={setDigits}
            onComplete={finish}
          />
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.ghost}
            onClick={() => finish(null)}
          >
            {t("common:actions.cancel")}
          </button>
          <button type="submit" className={styles.primary} disabled={!complete}>
            {t("common:actions.confirm")}
          </button>
        </div>
      </form>
    </div>
  );
}
