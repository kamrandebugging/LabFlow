/**
 * Veyla page transition for the tenant shell.
 *
 * Every route change inside the tenant app plays the same motion: the page
 * that is leaving fades out and lifts 4px (150ms), the page that is arriving
 * fades in and settles from 8px (280ms). Both are briefly on screen, which is
 * what the Veyla reference does. The sidebar and the top bar live outside
 * this component, so they never animate and never re-mount.
 *
 * Implementation notes:
 * - The router location keys the transition: every pathname change replays
 *   it, a re-click on the same path does nothing.
 * - The leaving page stays mounted until its exit animation ends. React keeps
 *   that instance alive because the layer keeps its key, so no screen is ever
 *   mounted twice and no request is ever sent twice.
 * - A leaving page keeps the location it was opened with. Otherwise its last
 *   150ms are spent reading the next page's location, and a screen that
 *   redirects when its state is missing hijacks the navigation.
 * - Redirect routes (<Navigate />) resolve themselves, so the current page
 *   stays on screen until the real destination arrives.
 */
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ContextType, ReactNode } from "react";
import { isValidElement } from "react";
import {
  Navigate,
  UNSAFE_LocationContext as LocationContext,
  useOutlet,
} from "react-router-dom";

import { motionDurationMs, prefersReducedMotion } from "../../lib/motion";

type LayerState = "enter" | "idle" | "exit";

function focusPageHeading(stack: HTMLElement | null): void {
  if (!stack) return;
  // Only focus the heading inside the entering layer. Never fall back to the
  // exiting layer — focusing it would lose focus when that layer unmounts.
  const layer = stack.querySelector(".lf-page-layer--enter");
  if (!layer) return;
  const h1 = layer.querySelector("h1");
  if (!h1) return;
  if (!h1.hasAttribute("tabindex")) {
    h1.setAttribute("tabindex", "-1");
  }
  h1.focus({ preventScroll: true });
}

interface PageLayer {
  id: number;
  pathname: string;
  element: ReactNode;
  state: LayerState;
  /** Set once the page is no longer current; frozen from then on. */
  router?: ContextType<typeof LocationContext>;
}

function isRedirectRoute(element: ReactNode): boolean {
  return isValidElement(element) && element.type === Navigate;
}

export function PageTransition(): JSX.Element {
  const router = useContext(LocationContext);
  const { location } = router;
  const outlet = useOutlet();
  const nextId = useRef(1);
  const livePath = useRef(location.pathname);
  const liveRouter = useRef(router);
  const timers = useRef<number[]>([]);

  const [layers, setLayers] = useState<PageLayer[]>(() => [
    { id: 0, pathname: location.pathname, element: outlet, state: "idle" },
  ]);
  const stackRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const leaving = liveRouter.current;
    liveRouter.current = router;
    if (livePath.current === location.pathname) return;
    livePath.current = location.pathname;

    // Cancel any pending timers from a previous transition so they do not
    // mutate state after a new navigation has already started.
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current = [];

    const incoming: PageLayer = {
      id: nextId.current++,
      pathname: location.pathname,
      element: outlet,
      state: "enter",
    };

    // A redirect route resolves itself; the current page stays on screen
    // until the destination route is known.
    if (isRedirectRoute(outlet)) {
      setLayers((prev): PageLayer[] => [
        { ...incoming, state: "idle" },
        ...prev.map((layer): PageLayer =>
          layer.state === "exit"
            ? layer
            : { ...layer, state: "idle", router: layer.router ?? leaving },
        ),
      ]);
      return;
    }

    // Reduced motion: the switch is instant. No fade, no slide.
    if (prefersReducedMotion()) {
      setLayers([{ ...incoming, state: "idle" }]);
      window.scrollTo(0, 0);
      window.requestAnimationFrame(() => focusPageHeading(stackRef.current));
      return;
    }

    setLayers((prev): PageLayer[] => [
      incoming,
      ...prev.map((layer): PageLayer =>
        layer.state === "exit"
          ? layer
          : { ...layer, state: "exit", router: layer.router ?? leaving },
      ),
    ]);

    // The arriving page starts at the top of the content area.
    window.scrollTo(0, 0);
    // Defer focus until React has committed the entering layer so we do not
    // accidentally focus the exiting layer.
    window.requestAnimationFrame(() => focusPageHeading(stackRef.current));

    const exitTimer = window.setTimeout(
      () => {
        setLayers((prev): PageLayer[] =>
          prev.filter((layer) => layer.state !== "exit"),
        );
        // Re-focus as a safety net in case the browser moved focus to body
        // when the exiting layer was removed.
        window.requestAnimationFrame(() => focusPageHeading(stackRef.current));
      },
      motionDurationMs("--motion-fast", 150),
    );

    const enterTimer = window.setTimeout(
      () => {
        setLayers((prev): PageLayer[] =>
          prev.map((layer): PageLayer =>
            layer.state === "enter" ? { ...layer, state: "idle" } : layer,
          ),
        );
      },
      motionDurationMs("--motion-drawer", 280),
    );

    timers.current.push(exitTimer, enterTimer);
  }, [location.pathname, outlet, router]);

  useEffect(
    () => () => {
      timers.current.forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );

  return (
    <div ref={stackRef} className="lf-page-stack">
      {layers.map((layer) => (
        <div
          key={layer.id}
          data-page-state={layer.state}
          className={`lf-page-layer lf-page-layer--${layer.state}`}
        >
          <LocationContext.Provider
            value={
              layer.router ??
              (layer.pathname === location.pathname
                ? router
                : liveRouter.current)
            }
          >
            {layer.element}
          </LocationContext.Provider>
        </div>
      ))}
    </div>
  );
}

export default PageTransition;
