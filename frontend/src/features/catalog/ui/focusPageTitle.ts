/** A known place for the keyboard when the control it was on is gone. */
export function focusPageTitle(): void {
  document.querySelector<HTMLElement>("[data-catalog-title]")?.focus();
}
