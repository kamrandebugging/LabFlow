/** Mirrors `apps.accounts.password_policy`. */
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

export const CODE_LENGTH = 10;

/** Server password rules that have their own sentence. */
export const PASSWORD_CODES = [
  "password_too_short",
  "password_too_long",
  "password_matches_email",
  "password_too_common",
  "password_breached",
];

/** Uppercases, drops separators and groups as `XXXXX-XXXXX`. */
export function formatSetupCode(raw: string): string {
  const clean = raw
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .slice(0, CODE_LENGTH);
  return clean.length > 5 ? `${clean.slice(0, 5)}-${clean.slice(5)}` : clean;
}

export const isCompleteSetupCode = (value: string): boolean =>
  value.replace("-", "").length === CODE_LENGTH;

export function passwordMatchesEmail(password: string, email: string): boolean {
  return (
    email.trim() !== "" &&
    password.trim().toLowerCase() === email.trim().toLowerCase()
  );
}
