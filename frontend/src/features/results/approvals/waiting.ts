import type { ApprovalQueueItem } from "../types";
import { LONG_WAIT_MINUTES } from "../ui/wait";

/** Parses "3h 20m" / "45m" into total minutes. */
export function waitingMinutes(waiting: string): number {
  const hours = Number(/(\d+)\s*h/i.exec(waiting)?.[1] ?? 0);
  const minutes = Number(/(\d+)\s*m/i.exec(waiting)?.[1] ?? 0);
  return hours * 60 + minutes;
}

/** Turnaround is breached once a result has waited more than two hours. */
export const isBreached = (item: ApprovalQueueItem): boolean =>
  waitingMinutes(item.waiting_time) > LONG_WAIT_MINUTES;
