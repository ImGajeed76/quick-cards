/**
 * The deadline picker's month grid.
 *
 * Pulled out of the DOM renderer it used to live inside, because this is date
 * arithmetic with several off-by-one traps (Monday-first weeks, days spilling
 * in from neighbouring months, "tomorrow is the earliest valid deadline") and
 * none of it could be tested while it was building elements.
 */

/** Six weeks, so the grid height never changes as months are paged through. */
export const CELLS = 42;

/** Monday-first column headers matching `buildMonth`. */
export const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] as const;

export interface DayCell {
  date: Date;
  day: number;
  /** Spilled in from the previous or next month. */
  outside: boolean;
  today: boolean;
  selected: boolean;
  /** Today or earlier: a deadline has to be at least tomorrow. */
  disabled: boolean;
}

export function diffDays(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 86400000);
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function buildMonth(
  year: number,
  month: number,
  today: Date,
  selected: Date,
  maxDays?: number,
): DayCell[] {
  // Date.getDay() is Sunday-first; the grid is Monday-first.
  const firstOffset = (new Date(year, month, 1).getDay() + 6) % 7;

  const cells: DayCell[] = [];
  for (let i = 0; i < CELLS; i++) {
    // Day-of-month arithmetic below 1 or past the end rolls into the
    // neighbouring month, which is exactly the spill the grid wants.
    const date = new Date(year, month, 1 - firstOffset + i);
    const delta = diffDays(today, date);
    cells.push({
      date,
      day: date.getDate(),
      outside: date.getMonth() !== month,
      today: sameDay(date, today),
      selected: sameDay(date, selected),
      disabled: delta < 1 || (maxDays !== undefined && delta > maxDays),
    });
  }
  return cells;
}

/** Whether paging back would land before the current month, which is not offered. */
export function canGoPrev(viewYear: number, viewMonth: number, today: Date): boolean {
  return (
    viewYear > today.getFullYear() ||
    (viewYear === today.getFullYear() && viewMonth > today.getMonth())
  );
}

/** Whether paging forward still reaches at least one day within `maxDays`. */
export function canGoNext(
  viewYear: number,
  viewMonth: number,
  today: Date,
  maxDays: number,
): boolean {
  const maxDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() + maxDays);
  return (
    viewYear < maxDate.getFullYear() ||
    (viewYear === maxDate.getFullYear() && viewMonth < maxDate.getMonth())
  );
}
