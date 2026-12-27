/**
 * Theme context + resolution helpers.
 *
 * Kept separate from ThemeProvider.tsx so that file only exports a component
 * (react-refresh requirement).
 */
import { createContext, useContext } from "react";

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

/** The console and the labs' app each remember their own choice. */
export type ThemeScope = "app" | "console";

export interface ThemeContextValue {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
  toggle: () => void;
  setScope: (scope: ThemeScope) => void;
}

export const THEME_STORAGE_KEY = "labflow.theme";
export const CONSOLE_THEME_STORAGE_KEY = "labflow.console-theme";

export function themeStorageKey(scope: ThemeScope): string {
  return scope === "console" ? CONSOLE_THEME_STORAGE_KEY : THEME_STORAGE_KEY;
}

export function themeScopeOf(pathname: string): ThemeScope {
  return /^\/platform([-/]|$)/.test(pathname) ? "console" : "app";
}

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function systemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function storedPreference(scope: ThemeScope): ThemePreference {
  // The labs' app defaults to Light; the platform console follows the computer
  // (Doc 07 §3.1). An explicit choice wins; anything else is the default.
  const fallback = scope === "console" ? "system" : "light";
  if (typeof window === "undefined") return fallback;
  try {
    const stored = window.localStorage.getItem(themeStorageKey(scope));
    if (stored === "dark" || stored === "system" || stored === "light") {
      return stored;
    }
  } catch {
    // Private mode / storage disabled: fall through to the default.
  }
  return fallback;
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  return preference === "system" ? systemTheme() : preference;
}

export function applyTheme(resolved: ResolvedTheme): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", resolved);
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) {
    throw new Error("useTheme must be used inside a ThemeProvider");
  }
  return value;
}
