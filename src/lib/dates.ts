// One fixed time zone, so the server (UTC on Vercel) and the browser agree on "today".
export const APP_TIMEZONE = "Asia/Kolkata";

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function todayISO(now: Date = new Date(), timeZone: string = APP_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function toUTC(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`);
}

export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = toUTC(value);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUTC(to) - toUTC(from)) / DAY_MS);
}

export function addDays(iso: string, days: number): string {
  return new Date(toUTC(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The Monday of the week a date is in. */
export function mondayOf(iso: string): string {
  return addDays(iso, -((new Date(toUTC(iso)).getUTCDay() + 6) % 7));
}

/** The week an upload belongs to: the one it is made in, under the date that week's sheet already has, if it has one. */
export function uploadWeek(existing: string[], today: string): string {
  const monday = mondayOf(today);
  return existing.find((week) => mondayOf(week) === monday) ?? monday;
}

/**
 * The sheet a new week is carried over from: the latest earlier one. Null when this week already has a sheet, or there
 * is no earlier sheet to carry. `existing` is newest first.
 */
export function weekToCarry(existing: string[], today: string): string | null {
  const monday = mondayOf(today);
  if (existing.some((week) => mondayOf(week) === monday)) return null;
  return existing.find((week) => week < monday) ?? null;
}

/** "03-Dec-2026", the format the Excel sheet uses. */
export function formatSheetDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}-${MONTHS[Number(m) - 1]}-${y}`;
}

/** "20 Nov 2026", or "20 Nov" with `short`. */
export function formatDay(iso: string, short = false): string {
  const [y, m, d] = iso.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]}${short ? "" : ` ${y}`}`;
}

export function dateToISO(date: Date): string {
  return date.toISOString().slice(0, 10);
}

// A week as weekRange writes it: "7 – 11 Dec 2026", "30 Nov – 4 Dec 2026" or "28 Dec 2026 – 1 Jan 2027".
const WEEK_RANGE = /(\d{1,2})(?: ([A-Za-z]{3}))?(?: (\d{4}))? ?– ?\d{1,2} ([A-Za-z]{3}) (\d{4})/;

const monthOf = (name: string) => MONTHS.findIndex((month) => month.toLowerCase() === name.slice(0, 3).toLowerCase());

/** The first day of a week written as a range. Whatever the first day leaves out is the same as the last day's. */
function rangeStart(match: RegExpMatchArray): string | null {
  const [, day, month, year, endMonth, endYear] = match;
  const index = monthOf(month ?? endMonth);
  return index < 0 ? null : checked(Number(year ?? endYear), index + 1, Number(day));
}

/** Reads "20-Nov-2026", "20 Nov 2026", "20/11/2026", "2026-11-20" or a week range, which gives its first day. */
export function parseLooseDate(text: string): string | null {
  const value = text.trim();
  if (isRealDate(value)) return value;
  const range = value.match(new RegExp(`^${WEEK_RANGE.source}$`));
  if (range) return rangeStart(range);
  let match = value.match(/^(\d{1,2})[-\s/.]([A-Za-z]{3,9})[-\s/.,]+(\d{4})$/);
  if (match) {
    const month = MONTHS.findIndex((name) => name.toLowerCase() === match![2].slice(0, 3).toLowerCase());
    if (month >= 0) return checked(Number(match[3]), month + 1, Number(match[1]));
  }
  match = value.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (match) return checked(Number(match[3]), Number(match[2]), Number(match[1]));
  return null;
}

function checked(year: number, month: number, day: number): string | null {
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isRealDate(iso) ? iso : null;
}

export function relativeTime(iso: string, now = Date.now()): string {
  const minutes = Math.round((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/** "7 – 11 Dec 2026": the working week a date is in. This is how a week is written everywhere. */
export function weekRange(weekOf: string): string {
  const start = mondayOf(weekOf);
  const end = addDays(start, 4);
  const [y1, m1, d1] = start.split("-").map(Number);
  const [y2, m2, d2] = end.split("-").map(Number);
  if (y1 !== y2) return `${formatDay(start)} – ${formatDay(end)}`;
  if (m1 !== m2) return `${d1} ${MONTHS[m1 - 1]} – ${d2} ${MONTHS[m2 - 1]} ${y2}`;
  return `${d1} – ${d2} ${MONTHS[m2 - 1]} ${y2}`;
}

/** Finds the first date in a title such as "Priority Activity List (7th Dec to 11th Dec)". */
export function dateInTitle(text: string, fallbackYear: number): string | null {
  const range = text.match(WEEK_RANGE);
  if (range) return rangeStart(range);
  const match = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\b(?:,?\s+(\d{4}))?/);
  if (!match) return null;
  const month = MONTHS.findIndex((name) => name.toLowerCase() === match[2].slice(0, 3).toLowerCase());
  if (month < 0) return null;
  const year = match[3] ? Number(match[3]) : Number(text.match(/\b(20\d{2})\b/)?.[1] ?? fallbackYear);
  return checked(year, month + 1, Number(match[1]));
}

/** "3:07" for 187 seconds. */
export function formatSeconds(total: number): string {
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(Math.floor(total % 60)).padStart(2, "0")}`;
}
