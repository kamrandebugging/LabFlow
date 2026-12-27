/**
 * Theme preference (light | dark | system), kept apart for the labs' app and
 * the platform console.
 *
 * It lives in localStorage and is applied as `data-theme` on <html>. The inline
 * <head> script in index.html resolves the same value before first paint; this
 * provider keeps React in sync afterwards.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  ThemeContext,
  applyTheme,
  resolveTheme,
  storedPreference,
  systemTheme,
  themeScopeOf,
  themeStorageKey,
  type ResolvedTheme,
  type ThemePreference,
  type ThemeScope,
} from "./themeContext";

export function ThemeProvider({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  const [scope, setScope] = useState<ThemeScope>(() =>
    themeScopeOf(window.location.pathname),
  );
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    storedPreference(scope),
  );
  const [resolved, setResolved] = useState<ResolvedTheme>(() =>
    resolveTheme(preference),
  );

  useEffect(() => {
    const next = storedPreference(scope);
    setPreferenceState(next);
    setResolved(resolveTheme(next));
  }, [scope]);

  useEffect(() => {
    applyTheme(resolved);
  }, [resolved]);

  // A "system" preference follows the OS live.
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (): void => {
      if (preference === "system") setResolved(systemTheme());
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [preference]);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      setPreferenceState(next);
      setResolved(resolveTheme(next));
      try {
        window.localStorage.setItem(themeStorageKey(scope), next);
      } catch {
        // Persisting is best-effort; the in-memory preference still applies.
      }
    },
    [scope],
  );

  const toggle = useCallback(() => {
    setPreference(resolved === "dark" ? "light" : "dark");
  }, [resolved, setPreference]);

  const value = useMemo(
    () => ({ preference, resolved, setPreference, toggle, setScope }),
    [preference, resolved, setPreference, toggle],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}
