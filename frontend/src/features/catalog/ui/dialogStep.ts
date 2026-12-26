import {
  createContext,
  useContext,
  useEffect,
  type MutableRefObject,
} from "react";

export type StepBackRef = MutableRefObject<(() => void) | null>;

/** Given by the popup to whatever is drawn inside it. */
export const DialogStepContext = createContext<StepBackRef | null>(null);

/**
 * While `step` is set, Escape runs it instead of closing the popup. A form
 * inside a popup uses it so Escape leaves the form first.
 */
export function useStepBack(step: (() => void) | null): void {
  const ref = useContext(DialogStepContext);
  useEffect(() => {
    if (!ref) return;
    ref.current = step;
    return () => {
      ref.current = null;
    };
  }, [ref, step]);
}
