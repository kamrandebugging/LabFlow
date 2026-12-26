/**
 * The LabFlow triage language, shared by the Exceptions page, the bell, the
 * sidebar badge, dashboards, alerts and toasts.
 *
 * Tone says how serious something is. The wait band says how long it has been
 * standing. The specimen tube (TriageTube) draws both at once.
 */

export type TriageTone = "critical" | "failure" | "delay" | "done";

/** 0: under 2 hours, 1: 2 to 4 hours, 2: 4 to 24 hours, 3: a day or more. */
export type WaitBand = 0 | 1 | 2 | 3;

export function waitBand(minutes: number | null): WaitBand | null {
  if (minutes === null) return null;
  if (minutes < 120) return 0;
  if (minutes < 240) return 1;
  if (minutes < 1440) return 2;
  return 3;
}
