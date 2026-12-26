/** Puts the keyboard on the first field that needs attention. */
export function focusFirstError(form: HTMLElement | null): void {
  // After React has drawn the messages.
  requestAnimationFrame(() => {
    form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  });
}
