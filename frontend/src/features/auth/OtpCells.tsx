import {
  useEffect,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactElement,
} from "react";
import { useTranslation } from "react-i18next";

import { OTP_LENGTH } from "./otp";
import styles from "./OtpCells.module.css";

export interface OtpCellsProps {
  value: string[];
  onChange: (next: string[]) => void;
  /** Called with the code as soon as every cell is filled. */
  onComplete: (code: string) => void;
  /** Visible label for the group. */
  label: string;
  disabled?: boolean;
  /** Change this to move focus back to the first cell. */
  focusKey?: number;
}

/** Six one-digit cells: auto-advance, backspace, arrows and paste. */
export function OtpCells({
  value,
  onChange,
  onComplete,
  label,
  disabled = false,
  focusKey = 0,
}: OtpCellsProps): ReactElement {
  const { t } = useTranslation("auth");
  const refs = useRef<Array<HTMLInputElement | null>>([]);

  const focus = (index: number): void => {
    refs.current[Math.max(0, Math.min(OTP_LENGTH - 1, index))]?.focus();
  };

  useEffect(() => {
    if (!disabled) refs.current[0]?.focus();
  }, [focusKey, disabled]);

  const commit = (next: string[]): void => {
    onChange(next);
    if (next.every(Boolean)) onComplete(next.join(""));
  };

  /** Writes `digits` from `index` onwards; a full code starts at cell one. */
  const fill = (index: number, digits: string): void => {
    const start = digits.length >= OTP_LENGTH ? 0 : index;
    const next = [...value];
    let cursor = start;
    for (const digit of digits) {
      if (cursor >= OTP_LENGTH) break;
      next[cursor] = digit;
      cursor += 1;
    }
    commit(next);
    focus(cursor);
  };

  const type = (index: number, raw: string): void => {
    let digits = raw.replace(/\D/g, "");
    const current = value[index] ?? "";
    // Typing into a filled cell appends to it; keep only what is new.
    if (digits.length === 2 && current && digits.includes(current)) {
      digits = digits.replace(current, "");
    }
    if (!digits) {
      if (raw === "") {
        const next = [...value];
        next[index] = "";
        onChange(next);
      }
      return;
    }
    fill(index, digits);
  };

  const keyDown = (
    index: number,
    event: KeyboardEvent<HTMLInputElement>,
  ): void => {
    if (event.key === "Backspace") {
      event.preventDefault();
      const next = [...value];
      const target = next[index] ? index : Math.max(0, index - 1);
      next[target] = "";
      onChange(next);
      focus(target);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focus(index - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      focus(index + 1);
    }
  };

  const paste = (
    index: number,
    event: ClipboardEvent<HTMLInputElement>,
  ): void => {
    event.preventDefault();
    const digits = event.clipboardData.getData("text").replace(/\D/g, "");
    if (digits) fill(index, digits);
  };

  return (
    <div role="group" aria-label={label}>
      <p className={styles.label}>{label}</p>
      {/* Digits read left to right in every language. */}
      <div className={styles.row} dir="ltr">
        {value.map((digit, index) => (
          <input
            key={index}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="text"
            inputMode="numeric"
            autoComplete={index === 0 ? "one-time-code" : "off"}
            aria-label={t("totp.digit", { number: index + 1 })}
            value={digit}
            disabled={disabled}
            className={
              digit ? `${styles.cell} ${styles.filled}` : (styles.cell ?? "")
            }
            onChange={(event) => type(index, event.target.value)}
            onKeyDown={(event) => keyDown(index, event)}
            onPaste={(event) => paste(index, event)}
            onFocus={(event) => event.target.select()}
          />
        ))}
      </div>
    </div>
  );
}
