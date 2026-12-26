/** Only a running subscription can take a payment; the API refuses the rest. */
export function isPayable(status: string): boolean {
  return status === "active" || status === "past_due";
}
