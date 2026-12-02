/** Initials for avatar circles: first letters of the two longest word
 *  tokens, uppercased; falls back to the first letter of any string. */
export function initialsFrom(nameOrEmail: string): string {
  const source = (nameOrEmail ?? "").trim();
  if (!source) return "?";
  const words = source
    .replace(/[^A-Za-z\u0600-\u06FF ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const first = words[0];
  if (!first) return "?";
  if (words.length === 1) return first.slice(0, 1).toUpperCase();
  const last = words[words.length - 1] ?? first;
  return (first.slice(0, 1) + last.slice(0, 1)).toUpperCase();
}
