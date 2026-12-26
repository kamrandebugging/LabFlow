import { messageForError } from "../../../lib/errors";
import type { Translate } from "./rangeModel";

export function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : "";
}

/** The catalogue's words for a coded error, or the screen's own fallback. */
export function describeError(
  error: unknown,
  t: Translate,
  fallbackKey: string,
): string {
  return errorCode(error)
    ? messageForError(error, (key, options) => t(`common:${key}`, options))
    : t(fallbackKey);
}
