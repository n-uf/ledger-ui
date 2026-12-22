// Pure focus rules for the date and month grids: where keyboard focus lands when the shown month or year changes.

import { formatIsoMonth, monthGrid, splitIsoDate, splitIsoMonth } from "../dates/index.ts";

/** Year bounds the pickers page within, so every grid they draw stays inside years 0000 to 9999. */
export const PICKER_MIN_YEAR = 1;
export const PICKER_MAX_YEAR = 9998;

function clampYear(year: number): number {
  return Math.min(PICKER_MAX_YEAR, Math.max(PICKER_MIN_YEAR, Math.trunc(year)));
}

function daysIn(year: number, month: number): number {
  return monthGrid(year, month).filter((cell) => cell.inMonth).length;
}

/**
 * The day to focus after paging to `year`-`month`: the same day of the month, cut to the month's length (Jan 31 →
 * Feb 28). A focus that is not a valid day starts at the 1st. Always a valid ISO day inside that month.
 */
export function syncDateFocusToMonth(focusIso: string, year: number, month: number): string {
  const y = clampYear(year);
  const m = Number.isInteger(month) && month >= 1 && month <= 12 ? month : 1;
  const day = Math.min(splitIsoDate(focusIso)?.day ?? 1, daysIn(y, m));
  return `${formatIsoMonth(y, m)}-${String(day).padStart(2, "0")}`;
}

/**
 * The day a grid focuses: `focusIso` when the grid shows it inside its month, else the same day number cut to the
 * grid's month (the 1st for a focus that is not a valid day). A grid without days of its own keeps `focusIso`.
 */
export function resolveDateGridFocus(
  cells: readonly { readonly iso: string; readonly inMonth: boolean }[],
  focusIso: string,
): string {
  const own = cells.filter((cell) => cell.inMonth);
  if (own.length === 0) return focusIso;
  if (own.some((cell) => cell.iso === focusIso)) return focusIso;
  const day = Math.min(Math.max(splitIsoDate(focusIso)?.day ?? 1, 1), own.length);
  return own[day - 1]!.iso;
}

/** The month to focus after paging to `year`: the same month of that year (January for a focus that is not a month). */
export function syncMonthFocusToYear(focusMonth: string, year: number): string {
  return formatIsoMonth(clampYear(year), splitIsoMonth(focusMonth)?.month ?? 1);
}

/** The month a year grid for `viewY` focuses: `focusMonth` when it is in that year, else its month in `viewY`. */
export function resolveMonthGridFocus(viewY: number, focusMonth: string): string {
  const parts = splitIsoMonth(focusMonth);
  if (parts && parts.year === viewY) return focusMonth;
  return syncMonthFocusToYear(focusMonth, viewY);
}
