/**
 * Device-local calendar date helpers.
 * Do not use `toISOString().slice(0, 10)` for local calendar days — that is UTC.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function assertLocalDateString(value: string): void {
  if (!DATE_RE.test(value)) {
    throw new Error(`Invalid local date string: ${value}`);
  }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Current (or provided) device-local calendar date as `YYYY-MM-DD`. */
export function getLocalDateString(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Parse a `YYYY-MM-DD` string into a local midnight Date. */
export function parseLocalDateString(dateString: string): Date {
  assertLocalDateString(dateString);
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** Add (or subtract) whole calendar days in local time. */
export function addLocalDays(dateString: string, days: number): string {
  const date = parseLocalDateString(dateString);
  date.setDate(date.getDate() + days);
  return getLocalDateString(date);
}

/** Previous local calendar day relative to `dateString` (defaults to today). */
export function getPreviousLocalDate(dateString: string = getLocalDateString()): string {
  return addLocalDays(dateString, -1);
}

/** Lexicographic compare for `YYYY-MM-DD` strings (-1 / 0 / 1). */
export function compareLocalDates(a: string, b: string): number {
  assertLocalDateString(a);
  assertLocalDateString(b);
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function isSameLocalDate(a: string, b: string): boolean {
  return compareLocalDates(a, b) === 0;
}

/**
 * ISO weekday for a local calendar date:
 * Monday = 1 … Sunday = 7.
 */
export function getLocalIsoWeekday(dateString: string): number {
  const date = parseLocalDateString(dateString);
  const jsDay = date.getDay(); // 0 Sun … 6 Sat
  return jsDay === 0 ? 7 : jsDay;
}

/**
 * Inclusive local date range from `start` through `end`.
 * Returns [] if end is before start.
 */
export function eachLocalDateInclusive(start: string, end: string): string[] {
  if (compareLocalDates(end, start) < 0) return [];
  const dates: string[] = [];
  let cursor = start;
  while (compareLocalDates(cursor, end) <= 0) {
    dates.push(cursor);
    cursor = addLocalDays(cursor, 1);
  }
  return dates;
}

/**
 * Monday of the ISO week containing `dateString` (local calendar).
 * Monday = start of week, matching `getLocalIsoWeekday`.
 */
export function startOfLocalWeek(dateString: string = getLocalDateString()): string {
  const weekday = getLocalIsoWeekday(dateString);
  return addLocalDays(dateString, -(weekday - 1));
}

/** Sunday of the ISO week containing `dateString` (local calendar). */
export function endOfLocalWeek(dateString: string = getLocalDateString()): string {
  return addLocalDays(startOfLocalWeek(dateString), 6);
}

/** True when `date` is within inclusive `[start, end]` (null bound = open). */
export function isLocalDateInRange(
  date: string,
  start: string | null,
  end: string | null
): boolean {
  if (start != null && compareLocalDates(date, start) < 0) return false;
  if (end != null && compareLocalDates(date, end) > 0) return false;
  return true;
}
