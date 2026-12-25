import { useRef, type KeyboardEvent } from "react";
import styles from "./TriageTabs.module.css";

export interface TriageTab<Id extends string> {
  id: Id;
  label: string;
  count: number;
}

/**
 * Filter tabs with a count each. One tab stop: arrow keys, Home and End move
 * between tabs, following the reading direction.
 */
export function TriageTabs<Id extends string>({
  tabs,
  value,
  onChange,
  label,
  panelId,
}: {
  tabs: TriageTab<Id>[];
  value: Id;
  onChange: (id: Id) => void;
  label: string;
  panelId: string;
}): JSX.Element {
  const listRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const rtl =
      event.currentTarget.closest("[dir]")?.getAttribute("dir") === "rtl";
    const at = tabs.findIndex((tab) => tab.id === value);
    const last = tabs.length - 1;
    const step = rtl ? -1 : 1;
    let next: number;
    if (event.key === "ArrowRight") next = at + step;
    else if (event.key === "ArrowLeft") next = at - step;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    else return;
    event.preventDefault();
    next = next < 0 ? last : next > last ? 0 : next;
    const tab = tabs[next];
    if (!tab) return;
    onChange(tab.id);
    listRef.current
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [next]?.focus();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      className={styles.tabs}
      onKeyDown={onKeyDown}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`${panelId}-tab-${tab.id}`}
          aria-selected={tab.id === value}
          aria-controls={panelId}
          tabIndex={tab.id === value ? 0 : -1}
          data-testid={`triage-filter-${tab.id}`}
          data-zero={tab.count === 0 || undefined}
          onClick={() => onChange(tab.id)}
          className={styles.tab}
        >
          <span>{tab.label}</span>{" "}
          <bdi dir="ltr" className={styles.count}>
            {tab.count}
          </bdi>
        </button>
      ))}
    </div>
  );
}
