import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CircleAlert,
  type LucideIcon,
} from "lucide-react";
import type { ResultFlag } from "../types";

export type FlagTone = "critical" | "high" | "low" | "normal" | "abnormal";

export const FLAG_ICON: Record<FlagTone, LucideIcon> = {
  critical: AlertTriangle,
  high: ArrowUp,
  low: ArrowDown,
  normal: Check,
  abnormal: CircleAlert,
};

/** One mapping from a stored flag to its tone, used on every results screen. */
export function flagTone(
  flag: ResultFlag | null,
  isCritical: boolean,
): FlagTone | null {
  if (isCritical || flag === "critical") return "critical";
  if (flag === "critical_high") return "high";
  if (flag === "critical_low") return "low";
  return flag;
}

/** Which side of the range a critical value is on, shown beside "Critical". */
export function directionTone(flag: ResultFlag | null): "high" | "low" | null {
  if (flag === "critical_high" || flag === "high") return "high";
  if (flag === "critical_low" || flag === "low") return "low";
  return null;
}
