import { useEffect, useRef, useState } from "react";

import { useAuthStore } from "../auth/authStore";

export const DASHBOARD_TIMEOUT_MS = 15000;

/**
 * Loads one dashboard. `load` settles each read on its own, so a failed or
 * timed-out read comes back as null instead of failing the whole screen, and
 * a request that hangs cannot leave the screen loading forever (task 19).
 */
export function useDashboardData<T>(
  load: (signal: AbortSignal) => Promise<T>,
): { data: T | null; loading: boolean } {
  const accessToken = useAuthStore((state) => state.accessToken);
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!accessToken) {
      setLoading(false);
      return;
    }

    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(
      () => controller.abort(),
      DASHBOARD_TIMEOUT_MS,
    );

    loadRef
      .current(controller.signal)
      .then((next) => {
        if (active) setData(next);
      })
      .catch(() => undefined)
      .finally(() => {
        window.clearTimeout(timeout);
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [accessToken]);

  return { data, loading };
}

/** The value of a settled read, or null when it failed. */
export function settled<T>(result: PromiseSettledResult<T>): T | null {
  return result.status === "fulfilled" ? result.value : null;
}
