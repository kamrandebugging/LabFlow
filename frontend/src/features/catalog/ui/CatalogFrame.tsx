import type { ReactNode, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Plus, RefreshCw, Search, X } from "lucide-react";
import ui from "./catalog.module.css";

/** Title, what the page is for, its one main action, and the two sections. */
export function CatalogHeader({
  section,
  title,
  subtitle,
  actionLabel,
  onAction,
  onSwitch,
}: {
  section: "tests" | "panels";
  title: string;
  subtitle: string;
  actionLabel: string;
  onAction: () => void;
  onSwitch?: () => void;
}): JSX.Element {
  const { t } = useTranslation("settings");
  return (
    <>
      <header className={ui.header}>
        <div className={ui.headerText}>
          <h1 className={ui.title} tabIndex={-1} data-catalog-title>
            {title}
          </h1>
          <p className={ui.subtitle}>{subtitle}</p>
        </div>
        <button type="button" onClick={onAction} className={ui.primary}>
          <Plus className={ui.icon} aria-hidden="true" />
          {actionLabel}
        </button>
      </header>
      <nav
        className={ui.sections}
        aria-label={t("settings:catalog.sections_aria")}
      >
        {(["tests", "panels"] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-current={id === section ? "page" : undefined}
            onClick={id === section ? undefined : onSwitch}
            className={ui.section}
          >
            {t(`settings:catalog.section_${id}`)}
          </button>
        ))}
      </nav>
    </>
  );
}

export function CatalogSearch({
  inputRef,
  value,
  onChange,
  label,
}: {
  inputRef?: RefObject<HTMLInputElement>;
  value: string;
  onChange: (value: string) => void;
  label: string;
}): JSX.Element {
  return (
    <div className={ui.search}>
      <Search className={ui.searchIcon} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        aria-label={label}
        className={ui.input}
      />
    </div>
  );
}

export interface FilterOption<Id extends string> {
  id: Id;
  label: string;
  /** Null until the list has been read once. */
  count: number | null;
}

export function CatalogFilters<Id extends string>({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: FilterOption<Id>[];
  selected: Id;
  onSelect: (id: Id) => void;
}): JSX.Element {
  return (
    <div className={ui.filters} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === selected}
          data-testid={`catalog-filter-${option.id}`}
          onClick={() => onSelect(option.id)}
          className={ui.filter}
        >
          {option.label}
          {option.count !== null ? (
            <>
              {" "}
              <span className={ui.filterCount}>{option.count}</span>
            </>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export function RefreshButton({
  label,
  busy,
  onClick,
}: {
  label: string;
  busy: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-busy={busy}
      aria-label={label}
      title={label}
      className={[ui.secondary, ui.iconOnly].join(" ")}
    >
      <RefreshCw
        className={[ui.icon, busy ? ui.spin : ""].join(" ")}
        aria-hidden="true"
      />
    </button>
  );
}

/** A problem the reader can act on, kept until they act or dismiss it. */
export function Notice({
  tone = "error",
  children,
  onRetry,
  onDismiss,
}: {
  tone?: "error" | "warning";
  children: ReactNode;
  onRetry?: () => void;
  onDismiss?: () => void;
}): JSX.Element {
  const { t } = useTranslation("common");
  return (
    <div
      role={tone === "error" ? "alert" : "note"}
      className={[ui.notice, tone === "warning" ? ui.noticeWarn : ""].join(" ")}
    >
      <AlertCircle className={ui.icon} aria-hidden="true" />
      <div className={ui.noticeText}>{children}</div>
      {onRetry ? (
        <button type="button" onClick={onRetry} className={ui.secondary}>
          {t("common:actions.retry")}
        </button>
      ) : null}
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("common:actions.dismiss")}
          className={[ui.quiet, ui.iconOnly].join(" ")}
        >
          <X className={ui.icon} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/** In place of a list: nothing here, nothing found, or not readable. */
export function CatalogState({
  title,
  body,
  action,
  error = false,
}: {
  title: string;
  body: string;
  action?: ReactNode;
  error?: boolean;
}): JSX.Element {
  const { t } = useTranslation("common");
  return (
    <div className={ui.state} role={error ? "alert" : undefined}>
      <h2 className={ui.stateTitle}>{title}</h2>
      {/* With no reason from the server, say what to do, not the title twice. */}
      <p className={ui.stateBody}>
        {body === title ? t("common:errors.generic") : body}
      </p>
      {action}
    </div>
  );
}
