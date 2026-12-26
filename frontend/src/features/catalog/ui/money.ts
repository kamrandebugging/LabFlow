/** "1,200" is how people write it; the server takes plain digits. */
export const cleanAmount = (value: string): string =>
  value.replace(/[,\s]/g, "");

/** Digits with at most two decimals, the server's own rule for money. */
export const isAmount = (value: string): boolean =>
  /^\d{1,10}(\.\d{1,2})?$/.test(cleanAmount(value));

export const sameAmount = (
  a: string,
  b: string | null | undefined,
): boolean => {
  const left = cleanAmount(a);
  const right = cleanAmount(b ?? "");
  if (!left || !right) return left === right;
  return Number(left) === Number(right);
};
