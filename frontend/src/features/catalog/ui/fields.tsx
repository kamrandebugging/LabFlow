import type { InputHTMLAttributes, ReactNode } from "react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import ui from "./catalog.module.css";

export interface TextFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "onChange" | "value"
> {
  label: string;
  value: string;
  onValue?: (value: string) => void;
  hint?: ReactNode;
  error?: string;
  optional?: boolean;
  /** Numbers and money use the figure face. */
  figure?: boolean;
  autoFocusFirst?: boolean;
}

/** Label, input, then its hint and its own error, all tied together. */
export function TextField({
  label,
  value,
  onValue,
  hint,
  error,
  optional = false,
  figure = false,
  autoFocusFirst = false,
  ...input
}: TextFieldProps): JSX.Element {
  const { t } = useTranslation("settings");
  const id = useId();
  const described = [error ? `${id}-error` : "", hint ? `${id}-hint` : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={ui.field}>
      <label htmlFor={id} className={ui.label}>
        {label}
        {optional ? (
          <span className={ui.optional}> {t("settings:catalog.optional")}</span>
        ) : null}
      </label>
      <input
        type="text"
        autoComplete="off"
        {...input}
        id={id}
        value={value}
        onChange={(event) => onValue?.(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={described || undefined}
        data-autofocus={autoFocusFirst || undefined}
        className={[ui.input, figure ? ui.figureInput : ""].join(" ")}
      />
      {error ? (
        <p id={`${id}-error`} className={ui.fieldError}>
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={`${id}-hint`} className={ui.hint}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Shows that saving is under way. It is not disabled, because a disabled
 * button drops the keyboard focus; the form ignores a second press instead.
 */
export function SaveButton({
  saving,
  form,
  children,
}: {
  saving: boolean;
  /** Id of the form it submits, when it is drawn outside that form. */
  form?: string;
  children: ReactNode;
}): JSX.Element {
  const { t } = useTranslation("common");
  return (
    <button
      type="submit"
      form={form}
      aria-disabled={saving || undefined}
      className={ui.primary}
    >
      {saving ? (
        <RefreshCw
          className={[ui.icon, ui.spin].join(" ")}
          aria-hidden="true"
        />
      ) : null}
      {saving ? t("common:actions.saving") : children}
    </button>
  );
}
