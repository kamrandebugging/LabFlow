/**
 * Density preference (Settings > Appearance > Compact tables).
 *
 * A DEVICE preference, like the theme: stored in localStorage under
 * `labflow.density`, applied as `data-density` on <html>, and read by CSS in
 * the Worklist, Approvals, Reports and Catalog table modules to tighten row
 * padding. Default is comfortable (no attribute). It never touches the
 * backend and never changes what patients receive.
 */

export type Density = "comfortable" | "compact";

export const DENSITY_STORAGE_KEY = "labflow.density";

export function storedDensity(): Density {
  if (typeof window === "undefined") return "comfortable";
  try {
    return window.localStorage.getItem(DENSITY_STORAGE_KEY) === "compact"
      ? "compact"
      : "comfortable";
  } catch {
    return "comfortable";
  }
}

export function applyDensity(density: Density): void {
  if (typeof document === "undefined") return;
  if (density === "compact") {
    document.documentElement.setAttribute("data-density", "compact");
  } else {
    document.documentElement.removeAttribute("data-density");
  }
}

export function setDensity(density: Density): void {
  applyDensity(density);
  try {
    window.localStorage.setItem(DENSITY_STORAGE_KEY, density);
  } catch {
    // Storage disabled: the in-memory attribute still applies this session.
  }
}
