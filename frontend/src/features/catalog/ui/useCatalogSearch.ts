import { useEffect, useRef, useState, type RefObject } from "react";

const SEARCH_DEBOUNCE_MS = 300;

/** Search box shared by both screens: waits 300 ms to ask, "/" focuses it. */
export function useCatalogSearch(): {
  text: string;
  setText: (value: string) => void;
  /** Settled text, the one sent to the server. */
  query: string;
  inputRef: RefObject<HTMLInputElement>;
} {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey)
        return;
      const target = event.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "") ||
        // Not from behind an open popup.
        document.querySelector('[aria-modal="true"]')
      )
        return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return { text, setText, query, inputRef };
}
