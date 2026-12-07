import { describe, expect, test } from "bun:test";
import {
  CELLS,
  WEEKDAYS,
  buildMonth,
  canGoNext,
  canGoPrev,
  diffDays,
  sameDay,
  type DayCell,
} from "./calendar";

// August 2026 starts on a Saturday, which makes it a good default: a
// Monday-first grid has to spill five days in from July.
const TODAY = new Date(2026, 7, 14); // Fri 14 Aug 2026
const SELECTED = new Date(2026, 7, 28); // 14 days later

function august(today = TODAY, selected = SELECTED): DayCell[] {
  return buildMonth(2026, 7, today, selected);
}

describe("weekday headers", () => {
  test("lists all seven Monday-first days matching the 7-column grid", () => {
    expect(WEEKDAYS).toEqual(["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]);
    expect(WEEKDAYS).toHaveLength(CELLS / 6);
    const cells = august();
    expect(at(cells, 5).date.getDay()).toBe(6);
    expect(at(cells, 6).date.getDay()).toBe(0);
  });
});

/** Indexing under noUncheckedIndexedAccess yields `T | undefined`. Throwing
 *  here states the assumption rather than hiding it behind a cast. */
function at(cells: DayCell[], index: number): DayCell {
  const cell = cells[index];
  if (!cell) throw new Error(`no cell at index ${index}`);
  return cell;
}

// --------------------------------------------------------------------------
// Grid shape
// --------------------------------------------------------------------------

describe("grid shape", () => {
  test("always six weeks, so the popup does not resize between months", () => {
    expect(august()).toHaveLength(CELLS);
    for (let month = 0; month < 12; month++) {
      expect(buildMonth(2026, month, TODAY, SELECTED)).toHaveLength(CELLS);
    }
  });

  test("weeks start on Monday", () => {
    // 1 Aug 2026 is a Saturday, so the first cell is Monday 27 July.
    const first = at(august(), 0);
    expect(first.date.getDay()).toBe(1);
    expect(first.day).toBe(27);
    expect(first.outside).toBe(true);
  });

  test("a month starting on a Monday spills nothing at the front", () => {
    // 1 June 2026 is a Monday.
    const june = buildMonth(2026, 5, TODAY, SELECTED);
    expect(at(june, 0).day).toBe(1);
    expect(at(june, 0).outside).toBe(false);
  });

  test("every day of the month appears exactly once", () => {
    const inMonth = august().filter((c) => !c.outside);
    expect(inMonth).toHaveLength(31);
    expect(inMonth.map((c) => c.day)).toEqual(Array.from({ length: 31 }, (_, i) => i + 1));
  });

  test("cells run in unbroken date order", () => {
    const cells = august();
    for (let i = 1; i < cells.length; i++) {
      expect(diffDays(at(cells, i - 1).date, at(cells, i).date)).toBe(1);
    }
  });
});

// --------------------------------------------------------------------------
// Which days can be picked
//
// A deadline of today or earlier is meaningless, so the earliest valid choice
// is tomorrow. This is the off-by-one worth pinning.
// --------------------------------------------------------------------------

describe("selectable days", () => {
  test("today is not selectable", () => {
    const cell = august().find((c) => c.today);
    expect(cell?.day).toBe(14);
    expect(cell?.disabled).toBe(true);
  });

  test("tomorrow is the earliest selectable day", () => {
    const tomorrow = august().find((c) => c.day === 15 && !c.outside);
    expect(tomorrow?.disabled).toBe(false);
  });

  test("every past day is disabled and every future day is not", () => {
    for (const cell of august()) {
      expect(cell.disabled).toBe(diffDays(TODAY, cell.date) < 1);
    }
  });

  test("days spilled in from the previous month are disabled when past", () => {
    const july = august().filter((c) => c.outside && c.day > 20);
    expect(july.length).toBeGreaterThan(0);
    for (const cell of july) expect(cell.disabled).toBe(true);
  });
});

// --------------------------------------------------------------------------
// Marks
// --------------------------------------------------------------------------

describe("today and selection", () => {
  test("exactly one cell is today and one is selected", () => {
    expect(august().filter((c) => c.today)).toHaveLength(1);
    expect(august().filter((c) => c.selected)).toHaveLength(1);
  });

  test("the selected cell is the chosen date", () => {
    expect(august().find((c) => c.selected)?.day).toBe(28);
  });

  test("a month containing neither marks nothing", () => {
    const december = buildMonth(2026, 11, TODAY, SELECTED);
    expect(december.some((c) => c.today)).toBe(false);
    expect(december.some((c) => c.selected)).toBe(false);
  });
});

// --------------------------------------------------------------------------
// Paging
// --------------------------------------------------------------------------

describe("paging", () => {
  test("cannot page back before the current month", () => {
    expect(canGoPrev(2026, 7, TODAY)).toBe(false);
    expect(canGoPrev(2026, 6, TODAY)).toBe(false);
    expect(canGoPrev(2025, 11, TODAY)).toBe(false);
  });

  test("can page back from any later month", () => {
    expect(canGoPrev(2026, 8, TODAY)).toBe(true);
    expect(canGoPrev(2027, 0, TODAY)).toBe(true);
  });

  test("days beyond maxDays are disabled and cannot page past max month", () => {
    const aug = buildMonth(2026, 7, TODAY, SELECTED, 10);
    // TODAY is Aug 14 -> max selectable day is Aug 24; Aug 25 must be disabled.
    expect(aug.find((c) => c.day === 24 && !c.outside)?.disabled).toBe(false);
    expect(aug.find((c) => c.day === 25 && !c.outside)?.disabled).toBe(true);
    expect(canGoNext(2026, 7, TODAY, 10)).toBe(false);
    expect(canGoNext(2026, 7, TODAY, 30)).toBe(true);
  });
});

// --------------------------------------------------------------------------
// Date helpers
// --------------------------------------------------------------------------

describe("date helpers", () => {
  test("diffDays counts whole days in both directions", () => {
    expect(diffDays(new Date(2026, 7, 14), new Date(2026, 7, 28))).toBe(14);
    expect(diffDays(new Date(2026, 7, 28), new Date(2026, 7, 14))).toBe(-14);
    expect(diffDays(new Date(2026, 7, 14), new Date(2026, 7, 14))).toBe(0);
  });

  test("diffDays crosses a month and a year boundary", () => {
    expect(diffDays(new Date(2026, 0, 31), new Date(2026, 1, 1))).toBe(1);
    expect(diffDays(new Date(2026, 11, 31), new Date(2027, 0, 1))).toBe(1);
  });

  test("diffDays rounds, so a short or long day still counts as one", () => {
    // A daylight-saving change makes a local day 23 or 25 hours long. 23/24 is
    // 0.958, which truncation would report as 0 days, so the picker would treat
    // tomorrow as today and refuse to select it.
    //
    // Written as explicit hour offsets rather than real DST dates on purpose:
    // asserting against, say, 29 March 2026 only exercises anything in a zone
    // that observes European DST, and passes vacuously everywhere else.
    const base = new Date(2026, 2, 29);
    expect(diffDays(base, new Date(base.getTime() + 23 * 3_600_000))).toBe(1);
    expect(diffDays(base, new Date(base.getTime() + 25 * 3_600_000))).toBe(1);
  });

  test("sameDay ignores the time of day", () => {
    expect(sameDay(new Date(2026, 7, 14, 0, 0), new Date(2026, 7, 14, 23, 59))).toBe(true);
    expect(sameDay(new Date(2026, 7, 14), new Date(2026, 7, 15))).toBe(false);
    expect(sameDay(new Date(2026, 7, 14), new Date(2025, 7, 14))).toBe(false);
  });
});
