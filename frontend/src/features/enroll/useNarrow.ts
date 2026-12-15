import { useEffect, useState } from "react";

/** Matches AuthShell's single-column breakpoint, where the slab side hides. */
const QUERY = "(max-width: 900px)";

export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(
    () => window.matchMedia?.(QUERY).matches ?? false,
  );

  useEffect(() => {
    const query = window.matchMedia?.(QUERY);
    if (!query) return;
    const update = (): void => setNarrow(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  return narrow;
}
