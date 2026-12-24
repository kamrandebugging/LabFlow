/**
 * Shared formatting module (Doc 07 §10) — screens never format inline.
 *
 * Everything here obeys two rules in both languages:
 *   - digits are Latin 0-9; dates use English month names;
 *   - money, dates, IDs and phones stay LTR and are never re-ordered by RTL.
 */
import { businessTodayIso } from "../features/billing/dayCloseDefaults";
import statusValues from "./statusValues.json";

export type Lang = "en" | "ur";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * Group the integer part with thousands separators: "32200.00" -> "32,200.00".
 * String-based, so it never rounds or changes the decimals (task 20).
 * Anything that is not a plain number is returned unchanged.
 */
export function groupThousands(raw: string): string {
  const match = /^(-?)(\d+)(\.\d+)?$/.exec(raw);
  if (!match) return raw;
  const sign = match[1] ?? "";
  const int = (match[2] ?? "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${int}${match[3] ?? ""}`;
}

/** PKR 1,250.00 in English, روپے 1,250.00 in Urdu. Groups thousands, never rounds. */
export function formatMoney(
  value: string | number | null | undefined,
  lang: Lang = "en",
): string {
  const raw = value === null || value === undefined ? "" : String(value).trim();
  if (!raw) return "—";
  const grouped = groupThousands(raw);
  return lang === "ur" ? `روپے ${grouped}` : `PKR ${grouped}`;
}

/** The one money formatter (task 20); same as formatMoney. */
export const formatPKR = formatMoney;

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

/**
 * Bring a timestamp to Pakistan wall-clock before its fields are read.
 *
 * Most endpoints already send +05:00, but some send UTC; reading those as they
 * stand prints a time five hours early. Pakistan has no daylight saving, so a
 * fixed offset is exact. Plain dates and zone-less values are left untouched.
 */
function toPktWall(value: string): string {
  const text = value.trim();
  const match = /^\d{4}-\d{2}-\d{2}[T ].*?(Z|[+-]\d{2}:?\d{2})$/i.exec(text);
  if (!match || match[1] === "+05:00" || match[1] === "+0500") return text;
  const stamp = Date.parse(text.replace(" ", "T"));
  if (Number.isNaN(stamp)) return text;
  return new Date(stamp + PKT_OFFSET_MS).toISOString();
}

interface DateParts {
  year: string;
  month: string;
  day: string;
}

function parseDateParts(value: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(toPktWall(value));
  if (!match) return null;
  return {
    year: match[1] as string,
    month: match[2] as string,
    day: match[3] as string,
  };
}

/** YYYY-MM-DD → DD MMM YYYY (English month names in both languages). */
export function formatDate(
  value: string | null | undefined,
  fallback = "—",
): string {
  if (!value) return fallback;
  const parts = parseDateParts(value);
  if (!parts) return value;
  const monthIndex = Number(parts.month) - 1;
  const month = MONTHS[monthIndex] ?? parts.month;
  return `${parts.day} ${month} ${parts.year}`;
}

/**
 * ISO 8601 datetime → DD MMM YYYY, HH:mm.
 * Always Pakistan time: the browser's own zone never re-derives it.
 */
export function formatDateTime(
  value: string | null | undefined,
  fallback = "—",
): string {
  if (!value) return fallback;
  const date = formatDate(value, fallback);
  const match = /^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})/.exec(toPktWall(value));
  if (!match) return date;
  return `${date}, ${match[1]}:${match[2]}`;
}

/**
 * ISO 8601 datetime → HH:mm (24h, PKT wall-clock from the wire string).
 */
export function formatClock(value: string | null | undefined): string {
  if (!value) return "—";
  const match = /^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})/.exec(toPktWall(value));
  return match ? `${match[1]}:${match[2]}` : "—";
}

/**
 * YYYY-MM → "Dec 2026" (always Latin digits and English month names, G-89).
 */
export function formatMonth(
  value: string | null | undefined,
  fallback = "—",
): string {
  if (!value) return fallback;
  const match = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (!match) return value;
  const monthIdx = Number(match[2]) - 1;
  const monthName = MONTHS[monthIdx];
  return monthName ? `${monthName} ${match[1]}` : value;
}

export interface AgeBand {
  value: number;
  unit: "days" | "months" | "years";
}

/** Doc 07 §10: under 90 days, under 2 years, otherwise years. */
export function ageBand(
  dateOfBirth: string | null | undefined,
  now: Date = new Date(),
): AgeBand | null {
  const parts = dateOfBirth ? parseDateParts(dateOfBirth) : null;
  if (!parts) return null;
  const today = parseDateParts(businessTodayIso(now));
  if (!today) return null;
  const utc = (p: typeof parts) =>
    Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day));
  const born = utc(parts);
  if (!Number.isFinite(born)) return null;
  const days = Math.round((utc(today) - born) / 86_400_000);
  if (days < 0) return null;
  if (days < 90) return { value: days, unit: "days" };
  // Calendar months, as the printed report counts them, so both show the same
  // age on a birthday.
  const months =
    (Number(today.year) - Number(parts.year)) * 12 +
    Number(today.month) -
    Number(parts.month) -
    (Number(today.day) < Number(parts.day) ? 1 : 0);
  return months < 24
    ? { value: months, unit: "months" }
    : { value: Math.floor(months / 12), unit: "years" };
}

const AGE_UNITS: Record<Lang, Record<AgeBand["unit"], string>> = {
  en: { days: "days", months: "months", years: "years" },
  ur: { days: "دن", months: "ماہ", years: "سال" },
};

/** Age display, e.g. "34 years" / "34 سال". Null DOB is never guessed. */
export function formatAge(
  dateOfBirth: string | null | undefined,
  lang: Lang = "en",
  notRecorded = "Not recorded",
): string {
  const band = ageBand(dateOfBirth);
  if (!band) return `${notRecorded}`;
  return `${band.value} ${AGE_UNITS[lang][band.unit]}`;
}

/** Decimal string plus %, never an arithmetic operation. */
export function formatPercent(
  value: string | number | null | undefined,
): string {
  const raw = value === null || value === undefined ? "" : String(value).trim();
  return raw ? `${raw}%` : "—";
}

/**
 * One invoice ID format everywhere (task 20): the server's invoice_number, or
 * INV-XXXXXXXX from the id. Never a raw UUID fragment.
 */
export function formatInvoiceId(invoice: {
  id: string;
  invoice_number?: string | null;
}): string {
  if (invoice.invoice_number) return invoice.invoice_number;
  return `INV-${invoice.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

/** IDs are monospace and forced LTR wherever they appear. */
export function formatId(value: string | null | undefined): string {
  return value ?? "—";
}

export const idProps = {
  dir: "ltr",
  className: "font-mono lf-ltr",
} as const;

export type StatusDomain = keyof typeof statusValues;

/**
 * Translate a raw Doc 02 status value from the common namespace. A value with
 * no key fails `npm run i18n:check`, not silently at runtime.
 */
export function statusLabel(
  domain: StatusDomain,
  raw: string | null | undefined,
  t: (key: string) => string,
): string {
  if (!raw) return "—";
  return t(`status.${domain}.${raw}`);
}

/** True when the value is a known raw status for that domain. */
export function isKnownStatus(domain: StatusDomain, raw: string): boolean {
  return (statusValues[domain] as readonly string[]).includes(raw);
}

/** "times are PKT" stated once per screen, never per row. */
export function pktNotice(t: (key: string) => string): string {
  return t("time.pkt");
}

/** Humanised duration in seconds: 40s, 12m 05s, 1h 55m, 23h 07m (G-05). */
export function humanizeDuration(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 60) return `${total}s`;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  return `${minutes}m ${String(secs).padStart(2, "0")}s`;
}

/**
 * Task 22: a percentage over a tiny baseline ("↑ 11,350% vs 8") is noise.
 * Above this many percent, screens show the absolute change instead.
 */
export const TINY_BASELINE_PCT = 500;

export function deltaIsNoise(deltaPct: number | null | undefined): boolean {
  return (
    deltaPct !== null &&
    deltaPct !== undefined &&
    Math.abs(deltaPct) > TINY_BASELINE_PCT
  );
}
