import {
  currentMonthLocal,
  currentMonthUtc,
  formatIsoMonth,
  isValidIsoDate,
  isValidIsoMonth,
  MONTHS_SHORT,
  monthGrid,
  monthLabel,
  shiftIsoDate,
  shiftMonth,
  splitIsoDate,
  splitIsoMonth,
  todayIsoLocal,
  todayIsoUtc,
} from "@n-uf/ledger-ui/dates";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

const pad = (n: number, width: number) => String(n).padStart(width, "0");
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** Days of a month, from the calendar's rule rather than from Date, which the code under test uses. */
const daysIn = (y: number, m: number) => (m === 2 ? (isLeap(y) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31);

const year = fc.integer({ min: 0, max: 9999 });
const month = fc.integer({ min: 1, max: 12 });
const isoMonth = fc.tuple(year, month).map(([y, m]) => `${pad(y, 4)}-${pad(m, 2)}`);
/** A real day, far enough from both ends of the range for the shifts below. */
const isoDate = fc
  .tuple(fc.integer({ min: 100, max: 9899 }), month, fc.nat())
  .map(([y, m, d]) => `${pad(y, 4)}-${pad(m, 2)}-${pad((d % daysIn(y, m)) + 1, 2)}`);
const deltaDays = fc.integer({ min: -36_000, max: 36_000 });
const notInteger = fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.5, -1.25);

describe("days", () => {
  it("accepts exactly the days the calendar has", () => {
    fc.assert(
      fc.property(year, fc.integer({ min: 0, max: 99 }), fc.integer({ min: 0, max: 99 }), (y, m, d) => {
        const iso = `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
        const real = m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
        expect(isValidIsoDate(iso)).toBe(real);
        expect(splitIsoDate(iso)).toEqual(real ? { year: y, month: m, day: d } : null);
      }),
      { numRuns: 2000 },
    );
  });

  it.each([
    "2026-02-31",
    "2026-00-01",
    "2026-13-01",
    "2026-02-29",
    "1900-02-29",
    "2026-1-1",
    "2026-01-01T00:00:00Z",
    " 2026-01-01",
    "2026-01-01\n",
    "+002026-01-01",
    "",
  ])("rejects %j", (text) => {
    expect(isValidIsoDate(text)).toBe(false);
    expect(splitIsoDate(text)).toBeNull();
    expect(() => shiftIsoDate(text, 1)).toThrow(RangeError);
  });

  it("only accepts text that is written back the same", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), isoDate, fc.stringMatching(/^\d{4}-\d{2}-\d{2}$/)), (text) => {
        const parts = splitIsoDate(text);
        if (parts) expect(`${pad(parts.year, 4)}-${pad(parts.month, 2)}-${pad(parts.day, 2)}`).toBe(text);
      }),
    );
  });

  it("shifting there and back returns the same day", () => {
    fc.assert(
      fc.property(isoDate, deltaDays, (iso, k) => {
        const there = shiftIsoDate(iso, k);
        expect(isValidIsoDate(there)).toBe(true);
        expect(shiftIsoDate(there, -k)).toBe(iso);
        // ISO text sorts as time does.
        expect(Math.sign(k)).toBe(there === iso ? 0 : there > iso ? 1 : -1);
      }),
    );
  });

  it("one day on is the next day of the month, or the first of the next month", () => {
    fc.assert(
      fc.property(isoDate, (iso) => {
        const { year: y, month: m, day: d } = splitIsoDate(iso)!;
        const next = d < daysIn(y, m) ? `${iso.slice(0, 8)}${pad(d + 1, 2)}` : `${shiftMonth(iso.slice(0, 7), 1)}-01`;
        expect(shiftIsoDate(iso, 1)).toBe(next);
      }),
    );
  });

  it("throws instead of leaving the range or taking a part of a day", () => {
    expect(() => shiftIsoDate("9999-12-31", 1)).toThrow(RangeError);
    expect(() => shiftIsoDate("0000-01-01", -1)).toThrow(RangeError);
    expect(() => shiftIsoDate("2026-01-01", Number.MAX_SAFE_INTEGER)).toThrow(RangeError);
    fc.assert(
      fc.property(isoDate, notInteger, (iso, k) => {
        expect(() => shiftIsoDate(iso, k)).toThrow(RangeError);
      }),
    );
  });
});

describe("months", () => {
  it("splits and formats back to the same text, and accepts nothing else", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), isoMonth, fc.stringMatching(/^\d{4}-\d{2}$/)), (text) => {
        const parts = splitIsoMonth(text);
        const m = Number(text.slice(5));
        expect(parts !== null).toBe(/^\d{4}-\d{2}$/.test(text) && m >= 1 && m <= 12);
        expect(isValidIsoMonth(text)).toBe(parts !== null);
        if (parts) expect(formatIsoMonth(parts.year, parts.month)).toBe(text);
      }),
    );
  });

  it("shifting there and back returns the same month, and twelve months are a year", () => {
    const inner = fc.tuple(fc.integer({ min: 100, max: 9899 }), month);
    fc.assert(
      fc.property(inner, fc.integer({ min: -1190, max: 1190 }), ([y, m], k) => {
        const iso = formatIsoMonth(y, m);
        expect(shiftMonth(shiftMonth(iso, k), -k)).toBe(iso);
        expect(shiftMonth(iso, 12)).toBe(formatIsoMonth(y + 1, m));
        expect(shiftMonth(shiftMonth(iso, k), 1)).toBe(shiftMonth(iso, k + 1));
      }),
    );
  });

  it("names the twelve months", () => {
    expect(MONTHS_SHORT.map((_, i) => monthLabel(i + 1))).toEqual([...MONTHS_SHORT]);
    expect([monthLabel(1), monthLabel(12)]).toEqual(["Jan", "Dec"]);
  });

  it("throws for a month, year or shift that is out of range", () => {
    for (const m of [0, 13, -1, 1.5, Number.NaN]) {
      expect(() => monthLabel(m)).toThrow(RangeError);
      expect(() => formatIsoMonth(2026, m)).toThrow(RangeError);
      expect(() => monthGrid(2026, m)).toThrow(RangeError);
    }
    for (const y of [-1, 10_000, 2026.5, Number.NaN]) {
      expect(() => formatIsoMonth(y, 1)).toThrow(RangeError);
      expect(() => monthGrid(y, 1)).toThrow(RangeError);
    }
    expect(() => shiftMonth("9999-12", 1)).toThrow(RangeError);
    expect(() => shiftMonth("0000-01", -1)).toThrow(RangeError);
    expect(() => shiftMonth("2026-13", 1)).toThrow(RangeError);
    fc.assert(
      fc.property(isoMonth, notInteger, (iso, k) => {
        expect(() => shiftMonth(iso, k)).toThrow(RangeError);
      }),
    );
  });
});

describe("month grid", () => {
  const checkGrid = (y: number, m: number) => {
    const cells = monthGrid(y, m);
    expect(cells).toHaveLength(42);
    // The first cell is a Monday, by Zeller's congruence rather than by Date.
    const first = splitIsoDate(cells[0]!.iso)!;
    const [zy, zm] = first.month < 3 ? [first.year - 1, first.month + 12] : [first.year, first.month];
    const h = first.day + Math.floor((13 * (zm + 1)) / 5) + zy + Math.floor(zy / 4) - Math.floor(zy / 100);
    expect((h + Math.floor(zy / 400) + 700) % 7).toBe(2);
    for (let i = 1; i < cells.length; i++) expect(cells[i]!.iso).toBe(shiftIsoDate(cells[i - 1]!.iso, 1));
    // The month's own days are all there, in one run that starts in the first week.
    const own = cells.filter((cell) => cell.inMonth);
    expect(own.map((cell) => cell.day)).toEqual(Array.from({ length: daysIn(y, m) }, (_, i) => i + 1));
    expect(own.every((cell) => cell.iso.startsWith(`${formatIsoMonth(y, m)}-`))).toBe(true);
    expect(cells.findIndex((cell) => cell.inMonth)).toBeLessThan(7);
    expect(cells.every((cell) => cell.day === Number(cell.iso.slice(8)))).toBe(true);
  };

  it("has 42 cells from a Monday for every month from 1970 to 2099", () => {
    for (let y = 1970; y <= 2099; y++) for (let m = 1; m <= 12; m++) checkGrid(y, m);
  });

  it("holds over the whole range but its first and last month, which throw", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 9998 }), month, (y, m) => checkGrid(y, m)),
      { numRuns: 300 },
    );
    checkGrid(0, 2);
    checkGrid(9999, 11);
    expect(() => monthGrid(0, 1)).toThrow(RangeError);
    expect(() => monthGrid(9999, 12)).toThrow(RangeError);
  });
});

describe("now", () => {
  const instant = fc.date({
    min: new Date("0001-01-02T00:00:00Z"),
    max: new Date("9999-12-30T00:00:00Z"),
    noInvalidDate: true,
  });

  it("writes the UTC day as Date does", () => {
    fc.assert(
      fc.property(instant, (now) => {
        expect(todayIsoUtc(now)).toBe(now.toISOString().slice(0, 10));
        expect(currentMonthUtc(now)).toBe(now.toISOString().slice(0, 7));
      }),
    );
  });

  it("writes the local day in the machine's time zone", () => {
    const zone = process.env.TZ;
    try {
      const now = new Date("2026-12-31T23:30:00Z");
      process.env.TZ = "Asia/Tokyo";
      expect([todayIsoLocal(now), currentMonthLocal(now)]).toEqual(["2027-01-01", "2027-01"]);
      process.env.TZ = "America/Los_Angeles";
      expect([todayIsoLocal(now), currentMonthLocal(now)]).toEqual(["2026-12-31", "2026-12"]);
      expect([todayIsoUtc(now), currentMonthUtc(now)]).toEqual(["2026-12-31", "2026-12"]);
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it("throws for an invalid Date", () => {
    for (const read of [todayIsoUtc, currentMonthUtc, todayIsoLocal, currentMonthLocal]) {
      expect(() => read(new Date(Number.NaN))).toThrow(RangeError);
    }
  });
});
