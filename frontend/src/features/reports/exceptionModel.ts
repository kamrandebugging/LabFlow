/** Severity, order and search for the triage queue. */
import {
  Activity,
  FileX2,
  Hourglass,
  PlugZap,
  SendHorizontal,
  Truck,
  type LucideIcon,
} from "lucide-react";
import type { TriageTone } from "../../components/ui/triage";
import { minutesSince } from "../results/ui/wait";
import type { ExceptionCounts, ExceptionItem, ExceptionKind } from "./types";

/** Worst first. Every list, tab row and panel uses this order. */
export const TRIAGE_ORDER = [
  "critical_unacknowledged",
  "failed_generation",
  "failed_delivery",
  "late_transfer",
  "stuck_sample",
  "integration_off",
] as const satisfies readonly ExceptionKind[];

export const TRIAGE_TONES = ["critical", "failure", "delay"] as const;

export const KIND: Record<
  ExceptionKind,
  { tone: TriageTone; icon: LucideIcon; key: string }
> = {
  critical_unacknowledged: {
    tone: "critical",
    icon: Activity,
    key: "critical",
  },
  failed_generation: { tone: "failure", icon: FileX2, key: "failed_gen" },
  failed_delivery: { tone: "failure", icon: SendHorizontal, key: "failed_del" },
  late_transfer: { tone: "delay", icon: Truck, key: "late" },
  stuck_sample: { tone: "delay", icon: Hourglass, key: "stuck" },
  integration_off: { tone: "delay", icon: PlugZap, key: "service_off" },
};

/** Severity first, then the longest wait. */
export function inTriageOrder(items: ExceptionItem[]): ExceptionItem[] {
  const age = (item: ExceptionItem): number =>
    minutesSince(item.created_at, 0) === null
      ? Number.POSITIVE_INFINITY
      : new Date(item.created_at as string).getTime();
  return [...items].sort(
    (a, b) =>
      TRIAGE_ORDER.indexOf(a.kind) - TRIAGE_ORDER.indexOf(b.kind) ||
      (age(a) === age(b) ? 0 : age(a) - age(b)),
  );
}

/** The most serious tone that has anything open. */
export function worstTone(counts: ExceptionCounts): TriageTone {
  const kind = TRIAGE_ORDER.find((key) => (counts[key] ?? 0) > 0);
  return kind ? KIND[kind].tone : "delay";
}

/** One value from `details`, or "" when the API did not send it. */
export function detail(item: ExceptionItem, key: string): string {
  const value = item.details[key];
  return value === null || value === undefined ? "" : String(value);
}

export function matchesSearch(item: ExceptionItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return (
    needle === "" ||
    [
      item.reference_code,
      item.title,
      item.patient_name ?? "",
      item.branch_name ?? "",
      detail(item, "patient_mrn"),
    ].some((text) => text.toLowerCase().includes(needle))
  );
}
