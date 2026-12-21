/**
 * Calendar math on ISO strings: `"YYYY-MM-DD"` days and `"YYYY-MM"` months, years 0000 to 9999.
 *
 * Everything is computed in UTC, so no result depends on the machine's time zone or locale. The two exceptions say so in
 * their names: `todayIsoLocal` and `currentMonthLocal`.
 *
 * One rule for bad input: the `isValid…` checks return false, the `split…` parsers return null, and everything else
 * throws a `RangeError` rather than hand back a wrong or malformed date. Check typed or stored text with an `isValid…`
 * function before you do math on it.
 */

export const MONTHS_SHORT: readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface IsoDateParts {
  readonly year: number;
  /** 1 to 12. */
  readonly month: number;
  readonly day: number;
}

export interface IsoMonthParts {
  readonly year: number;
  /** 1 to 12. */
  readonly month: number;
}

export interface MonthGridCell {
  /** `"YYYY-MM-DD"`. */
  readonly iso: string;
  /** Day of the month. */
  readonly day: number;
  /** False for the days of the neighbouring months that fill the grid. */
  readonly inMonth: boolean;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const GRID_CELLS = 42;

/** True for a real calendar day written strictly as `"YYYY-MM-DD"`: `"2026-02-31"` and `"2026-2-3"` are not. */
export function isValidIsoDate(value: string): boolean {
  return splitIsoDate(value) !== null;
}

/** The parts of a valid `"YYYY-MM-DD"`, or null. */
export function splitIsoDate(value: string): IsoDateParts | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Date rolls an impossible day over into the next month, so only a real one comes back unchanged.
  const at = utcDay(year, month, day);
  if (at.getUTCFullYear() !== year || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return null;
  return { year, month, day };
}

/**
 * The day `deltaDays` after `iso` (before it, when negative).
 *
 * @throws RangeError when `iso` is not a valid date, `deltaDays` is not an integer, or the result leaves years 0000 to
 * 9999.
 */
export function shiftIsoDate(iso: string, deltaDays: number): string {
  const parts = splitIsoDate(iso);
  if (!parts) throw new RangeError(`Not a valid "YYYY-MM-DD" date: ${JSON.stringify(iso)}`);
  assertInteger("deltaDays", deltaDays);
  return isoDayOf(utcDay(parts.year, parts.month, parts.day + deltaDays));
}

/** True for a strict `"YYYY-MM"` with a month 01 to 12. */
export function isValidIsoMonth(value: string): boolean {
  return ISO_MONTH.test(value);
}

/** The parts of a valid `"YYYY-MM"`, or null. */
export function splitIsoMonth(value: string): IsoMonthParts | null {
  const match = ISO_MONTH.exec(value);
  return match ? { year: Number(match[1]), month: Number(match[2]) } : null;
}

/**
 * `(2026, 3)` → `"2026-03"`.
 *
 * @throws RangeError when `year` is not an integer 0 to 9999 or `month` not an integer 1 to 12.
 */
export function formatIsoMonth(year: number, month: number): string {
  assertYear(year);
  assertMonth(month);
  return `${pad(year, 4)}-${pad(month, 2)}`;
}

/**
 * The short English name of a month: `1` → `"Jan"`, `12` → `"Dec"`.
 *
 * @throws RangeError when `month` is not an integer 1 to 12.
 */
export function monthLabel(month: number): string {
  assertMonth(month);
  return MONTHS_SHORT[month - 1]!;
}

/**
 * The month `deltaMonths` after `isoMonth` (before it, when negative).
 *
 * @throws RangeError when `isoMonth` is not a valid month, `deltaMonths` is not an integer, or the result leaves years
 * 0000 to 9999.
 */
export function shiftMonth(isoMonth: string, deltaMonths: number): string {
  const parts = splitIsoMonth(isoMonth);
  if (!parts) throw new RangeError(`Not a valid "YYYY-MM" month: ${JSON.stringify(isoMonth)}`);
  assertInteger("deltaMonths", deltaMonths);
  const months = parts.year * 12 + (parts.month - 1) + deltaMonths;
  const year = Math.floor(months / 12);
  return formatIsoMonth(year, months - year * 12 + 1);
}

/**
 * The days a calendar shows for a month: always 42 cells, six weeks from Monday to Sunday, so its height never changes
 * from month to month.
 *
 * @throws RangeError when `year` or `month` is out of range, and for `0000-01` and `9999-12`, whose grids need days
 * outside years 0000 to 9999.
 */
export function monthGrid(year: number, month: number): readonly MonthGridCell[] {
  assertYear(year);
  assertMonth(month);
  const daysAfterMonday = (utcDay(year, month, 1).getUTCDay() + 6) % 7;
  return Array.from({ length: GRID_CELLS }, (_, i) => {
    const at = utcDay(year, month, 1 - daysAfterMonday + i);
    return { iso: isoDayOf(at), day: at.getUTCDate(), inMonth: at.getUTCMonth() === month - 1 };
  });
}

/** The UTC day at `now`, as `"YYYY-MM-DD"`. */
export function todayIsoUtc(now: Date = new Date()): string {
  return isoDayOf(now);
}

/** The UTC month at `now`, as `"YYYY-MM"`. */
export function currentMonthUtc(now: Date = new Date()): string {
  return formatIsoMonth(now.getUTCFullYear(), now.getUTCMonth() + 1);
}

/** The day at `now` in the machine's time zone, as `"YYYY-MM-DD"`. */
export function todayIsoLocal(now: Date = new Date()): string {
  return `${currentMonthLocal(now)}-${pad(now.getDate(), 2)}`;
}

/** The month at `now` in the machine's time zone, as `"YYYY-MM"`. */
export function currentMonthLocal(now: Date = new Date()): string {
  return formatIsoMonth(now.getFullYear(), now.getMonth() + 1);
}

/** Midnight UTC of a day; out-of-range days roll over. (Date.UTC would read years 0 to 99 as 1900 to 1999.) */
function utcDay(year: number, month: number, day: number): Date {
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, day);
  return at;
}

function isoDayOf(at: Date): string {
  return `${formatIsoMonth(at.getUTCFullYear(), at.getUTCMonth() + 1)}-${pad(at.getUTCDate(), 2)}`;
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

function assertInteger(name: string, n: number): void {
  if (!Number.isInteger(n)) throw new RangeError(`${name} must be an integer: ${n}`);
}

function assertYear(year: number): void {
  if (!Number.isInteger(year) || year < 0 || year > 9999) throw new RangeError(`Year out of 0000 to 9999: ${year}`);
}

function assertMonth(month: number): void {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError(`Month out of 1 to 12: ${month}`);
}
