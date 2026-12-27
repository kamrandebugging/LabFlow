import { formatMoney } from "../../lib/format";
import type { SubscriptionBillingCycle } from "./types";

/** The console's one money format: "PKR 5,999", with paisa only when there are any. */
export function pkr(value: string | number | null | undefined): string {
  return formatMoney(value).replace(/\.00$/, "");
}

/** Mirrors `apps.platform.billing`; the server decides what a lab is charged. */
const ANNUAL_PRICE_IN_MONTHS = 10;

export const BILLING_CYCLES: ReadonlyArray<{
  value: SubscriptionBillingCycle;
  label: string;
}> = [
  { value: "monthly", label: "Monthly" },
  { value: "annual", label: "Annual" },
  { value: "lifetime", label: "Lifetime" },
];

export function isLifetimePlan(plan: { name: string }): boolean {
  return plan.name.toLowerCase().includes("lifetime");
}

export function priceFor(
  plan: { price: string },
  cycle: SubscriptionBillingCycle,
): number {
  return Number(plan.price) * (cycle === "annual" ? ANNUAL_PRICE_IN_MONTHS : 1);
}

/** "PKR 29,990 / year"; a lifetime licence is paid once. */
export function cycleSuffix(
  cycle: SubscriptionBillingCycle | null | undefined,
): string {
  if (cycle === "lifetime") return "one time";
  return cycle === "annual" ? "/ year" : "/ month";
}
