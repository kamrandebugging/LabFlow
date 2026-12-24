/**
 * Bridge between the API client and the "enter your 2FA code" dialog.
 *
 * Some money actions need a fresh authenticator code on top of the role. The
 * server answers 403 `step_up_required`; the client asks here and retries.
 */

export const STEP_UP_REQUIRED = "step_up_required";

/** Resolves with the code, or null when the person cancels. */
export type StepUpPrompt = (
  previousWasWrong: boolean,
) => Promise<string | null>;

let prompt: StepUpPrompt | null = null;

export function registerStepUpPrompt(next: StepUpPrompt): () => void {
  prompt = next;
  return () => {
    if (prompt === next) prompt = null;
  };
}

export function askStepUpCode(
  previousWasWrong: boolean,
): Promise<string | null> {
  return prompt ? prompt(previousWasWrong) : Promise.resolve(null);
}
