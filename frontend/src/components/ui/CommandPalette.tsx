/**
 * CommandPalette — Ctrl+K / Cmd+K quick navigation palette for tenant app.
 *
 * Filters role-permitted sidebar items by case-insensitive substring on label.
 * Supports ArrowUp/ArrowDown (wrapping), Enter, Esc, hover, click, and
 * backdrop dismiss, returning focus to the trigger element on close.
 */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import styles from "./CommandPalette.module.css";

export interface CommandPaletteItem {
  to: string;
  label: string;
  section: string;
  icon: string;
}

export interface CommandPaletteProps {
  isOpen: boolean;
  items: ReadonlyArray<CommandPaletteItem>;
  placeholder: string;
  emptyText: string;
  dialogLabel: string;
  onSelect: (to: string) => void;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

export function CommandPalette({
  isOpen,
  items,
  placeholder,
  emptyText,
  dialogLabel,
  onSelect,
  onClose,
  returnFocusRef,
}: CommandPaletteProps): JSX.Element | null {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const wasOpenRef = useRef(false);
  const listboxId = useId();
  const baseOptionId = useId();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.label.toLowerCase().includes(q));
  }, [items, query]);

  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true;
      setQuery("");
      setActiveIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      returnFocusRef?.current?.focus();
    }
  }, [isOpen, returnFocusRef]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen || filtered.length === 0) return;
    const optionEl = listRef.current?.children[activeIndex] as
      | HTMLElement
      | undefined;
    optionEl?.scrollIntoView({ block: "nearest" });
  }, [isOpen, activeIndex, filtered.length]);

  if (!isOpen) return null;

  const activeItem = filtered[activeIndex];
  const activeOptionId = activeItem ? `${baseOptionId}-${activeIndex}` : undefined;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (filtered.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === "Enter" && activeItem) {
      e.preventDefault();
      onSelect(activeItem.to);
      onClose();
    }
  };

  return (
    <div
      className={styles.backdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={dialogLabel}
        className={styles.panel}
      >
        <div className={styles.inputRow}>
          <span
            aria-hidden="true"
            className={`material-symbols-outlined ${styles.searchIcon}`}
          >
            search
          </span>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={true}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeOptionId}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className={styles.input}
            autoComplete="off"
          />
        </div>

        {filtered.length === 0 ? (
          <div id={listboxId} role="listbox" className={styles.empty}>
            {emptyText}
          </div>
        ) : (
          <ul
            ref={listRef}
            id={listboxId}
            role="listbox"
            className={styles.list}
          >
            {filtered.map((item, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <li
                  key={item.to}
                  id={`${baseOptionId}-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelect(item.to);
                    onClose();
                  }}
                  className={[
                    styles.option,
                    isSelected ? styles.optionSelected : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  <span className={styles.optionMain}>
                    <span
                      aria-hidden="true"
                      className={`material-symbols-outlined ${styles.optionIcon}`}
                    >
                      {item.icon}
                    </span>
                    <span className={styles.optionLabel}>{item.label}</span>
                  </span>
                  <span className={styles.optionSection}>{item.section}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export default CommandPalette;
