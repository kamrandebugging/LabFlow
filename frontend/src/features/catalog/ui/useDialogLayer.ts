import { useEffect, useRef, type RefObject } from "react";
import { getFocusableElements } from "../../controls/modalContract";
import type { StepBackRef } from "./dialogStep";
import { focusPageTitle } from "./focusPageTitle";

/** Open catalog popups, oldest first. Only the last one answers the keyboard. */
const layers: symbol[] = [];
let overflowBefore = "";

/**
 * Focus, Escape and Tab for popups that can sit on top of each other (range
 * history opens over the ranges). Escape closes the top one only, and never
 * reaches whatever is behind it.
 */
export function useDialogLayer(
  panelRef: RefObject<HTMLElement>,
  onClose: () => void,
  stepBackRef: StepBackRef,
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const layer = Symbol("catalog-dialog");
    const opener = document.activeElement as HTMLElement | null;
    if (layers.length === 0) {
      overflowBefore = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    layers.push(layer);

    const panel = panelRef.current;
    if (panel) {
      (
        panel.querySelector<HTMLElement>("[data-autofocus]") ??
        getFocusableElements(panel)[0] ??
        panel
      ).focus();
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (layers[layers.length - 1] !== layer || !panel) return;
      // Another part of the app (the 2FA code prompt) can open its own popup
      // over this one; its keys are not ours.
      const owner = (event.target as Element | null)?.closest?.(
        '[aria-modal="true"]',
      );
      if (owner && owner !== panel) return;

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        (stepBackRef.current ?? onCloseRef.current)();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = getFocusableElements(panel);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      const outside = !panel.contains(active) || active === panel;
      if (event.shiftKey ? active === first || outside : active === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (outside) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      layers.splice(layers.indexOf(layer), 1);
      if (layers.length === 0) document.body.style.overflow = overflowBefore;
      // The opener can be gone (its row changed). Unless the screen has already
      // chosen a place, land on the page title, not the top of the document.
      if (opener?.isConnected) opener.focus?.();
      else if (document.activeElement === document.body) focusPageTitle();
    };
  }, [panelRef, stepBackRef]);
}
