/**
 * Promise helper shared by screens that fetch on mount (G-68 rule: every
 * loading state gets a timeout and a real error state — a skeleton must
 * never be the final state).
 */

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`Request timed out after ${Math.round(ms / 1000)}s`);
    this.name = "TimeoutError";
  }
}

export function withTimeout<T>(promise: Promise<T>, ms = 15000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new TimeoutError(ms)), ms);
    }),
  ]);
}
