const PKT_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" });
const PKT_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const PKT_DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi",
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Task 21: today's samples show the time; older ones show the date too. */
export function formatCollected(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return PKT_DAY.format(d) === PKT_DAY.format(now)
    ? PKT_TIME.format(d)
    : PKT_DATE_TIME.format(d);
}
