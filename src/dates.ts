/**
 * Date helpers. All timestamps are stored as UTC ISO strings
 * (Date#toISOString), which sort and compare correctly as text in SQL.
 * The UI works in "wall clock" time in the configured TIMEZONE.
 */

export const PRESETS = [
  { id: "6m", label: "6 months", months: 6 },
  { id: "1y", label: "1 year", months: 12 },
  { id: "3y", label: "3 years", months: 36 },
  { id: "5y", label: "5 years", months: 60 },
  { id: "10y", label: "10 years", months: 120 },
] as const;

export type PresetId = (typeof PRESETS)[number]["id"] | "custom";

export const MAX_YEARS_AHEAD = 100;

/** A wall-clock date and time in some time zone. month is 1-12. */
export interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export type DeliveryResult = { ok: true; date: Date } | { ok: false; error: string };

/** Resolve the delivery date chosen on the form (a preset or a custom datetime-local value) and validate it. */
export function resolveDeliveryDate(
  preset: string,
  customValue: string,
  now: Date,
  timeZone: string,
): DeliveryResult {
  let date: Date;
  if (preset === "custom") {
    const local = parseLocalInput(customValue);
    if (!local) return { ok: false, error: "Pick a valid custom date and time." };
    date = localToUtc(local, timeZone);
  } else {
    const match = PRESETS.find((p) => p.id === preset);
    if (!match) return { ok: false, error: "Choose when the letter should arrive." };
    date = presetDate(match.months, now, timeZone);
  }
  const error = validateDeliveryDate(date, now);
  return error ? { ok: false, error } : { ok: true, date };
}

/** Returns an error message, or null if the delivery date is acceptable. */
export function validateDeliveryDate(date: Date, now: Date): string | null {
  if (Number.isNaN(date.getTime())) return "That isn't a valid date.";
  if (date.getTime() <= now.getTime()) return "The delivery date must be in the future.";
  const limit = new Date(now);
  limit.setUTCFullYear(limit.getUTCFullYear() + MAX_YEARS_AHEAD);
  if (date.getTime() > limit.getTime()) return `The delivery date must be within ${MAX_YEARS_AHEAD} years.`;
  return null;
}

/** `months` calendar months after `now`, same wall-clock time. Clamps the day (Aug 31 + 6 months = Feb 28/29). */
export function presetDate(months: number, now: Date, timeZone: string): Date {
  const local = toLocalParts(now, timeZone);
  const monthIndex = local.month - 1 + months;
  const year = local.year + Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  const day = Math.min(local.day, daysInMonth(year, month));
  return localToUtc({ ...local, year, month, day }, timeZone);
}

/** Parse an `<input type="datetime-local">` value ("2027-05-24T14:30"). Returns null if malformed or impossible (Feb 30). */
export function parseLocalInput(value: string): LocalDateTime | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value.trim());
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1, 6).map(Number) as [number, number, number, number, number];
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  if (hour > 23 || minute > 59) return null;
  return { year, month, day, hour, minute };
}

/** Format a date as a datetime-local value in the given zone. */
export function toLocalInput(date: Date, timeZone: string): string {
  const p = toLocalParts(date, timeZone);
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * Convert a wall-clock time in `timeZone` to the UTC instant.
 * Near DST changes: an ambiguous time (fall back) picks the earlier instant; a
 * nonexistent time (spring forward gap, e.g. 02:30) moves forward (03:30).
 */
export function localToUtc(local: LocalDateTime, timeZone: string): Date {
  const wallAsUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  const first = wallAsUtc - offsetMs(wallAsUtc, timeZone);
  const second = wallAsUtc - offsetMs(first, timeZone);
  const candidates = [first, second].sort((a, b) => a - b);
  const exact = candidates.find((utc) => sameWallTime(toLocalParts(new Date(utc), timeZone), local));
  return new Date(exact ?? candidates[1]!);
}

function sameWallTime(a: LocalDateTime, b: LocalDateTime): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute;
}

export function toLocalParts(date: Date, timeZone: string): LocalDateTime & { second: number } {
  const parts = formatter(timeZone).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Human countdown such as "in 1 year, 2 months", "in 5 days", "in 3 hours, 10 minutes". */
export function countdown(now: Date, target: Date, timeZone: string): string {
  const diffMs = target.getTime() - now.getTime();
  if (diffMs <= 0) return "any moment now";

  const months = wholeMonthsBetween(now, target, timeZone);
  if (months >= 12) {
    const years = Math.floor(months / 12);
    const rest = months % 12;
    return `in ${plural(years, "year")}${rest ? `, ${plural(rest, "month")}` : ""}`;
  }
  if (months >= 1) return `in ${plural(months, "month")}`;

  const minutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days >= 3) return `in ${plural(days, "day")}`;
  if (days >= 1) return `in ${plural(days, "day")}${hours ? `, ${plural(hours, "hour")}` : ""}`;
  if (hours >= 1) return `in ${plural(hours, "hour")}${minutes % 60 ? `, ${plural(minutes % 60, "minute")}` : ""}`;
  return minutes >= 1 ? `in ${plural(minutes, "minute")}` : "in less than a minute";
}

/** "Nov 24, 2027, 2:30 PM" */
export function formatDateTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(date);
}

/** "Nov 24, 2027" */
export function formatDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "medium" }).format(date);
}

/** "November 24, 2026" */
export function formatLongDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "long" }).format(date);
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function wholeMonthsBetween(from: Date, to: Date, timeZone: string): number {
  const a = toLocalParts(from, timeZone);
  const b = toLocalParts(to, timeZone);
  let months = (b.year - a.year) * 12 + (b.month - a.month);
  // A preset can clamp Aug 31 to Feb 28; treat the end of a short month as reaching day 31.
  const bDay = b.day === daysInMonth(b.year, b.month) ? Math.max(b.day, a.day) : b.day;
  const aTime = a.hour * 60 + a.minute;
  const bTime = b.hour * 60 + b.minute;
  if (bDay < a.day || (bDay === a.day && bTime < aTime)) months--;
  return months;
}

/** UTC offset of `timeZone` at the given instant, in ms (e.g. +7h for Asia/Ho_Chi_Minh). */
function offsetMs(utcMs: number, timeZone: string): number {
  const p = toLocalParts(new Date(utcMs), timeZone);
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wallAsUtc - Math.floor(utcMs / 1000) * 1000;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
