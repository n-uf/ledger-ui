// Bug family 2, the pure half: which columns a table shows. One model (resolveTableFit), one property per rule.
import {
  chooseColumns,
  droppedClasses,
  effectiveNeedsOf,
  type ResolveTableFitInput,
  resolveTableFit,
} from "@n-uf/ledger-ui/blocks";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

const COLS = ["a", "b", "c", "d", "e", "f"] as const;
type Col = (typeof COLS)[number] | "name";

const widthsOf = (max: number) =>
  fc.record(
    Object.fromEntries(COLS.map((col) => [col, fc.integer({ min: 1, max })])) as Record<Col, fc.Arbitrary<number>>,
    {
      requiredKeys: [],
    },
  ) as fc.Arbitrary<Partial<Record<Col, number>>>;

/** Any table: every column either never drops or has a place in the order; widths the user set, caps, both floors. */
const table = fc
  .record({
    columns: fc.shuffledSubarray([...COLS]),
    fixed: fc.nat(3),
    needs: fc.record(
      Object.fromEntries(COLS.map((col) => [col, fc.integer({ min: 1, max: 300 })])) as Record<
        Col,
        fc.Arbitrary<number>
      >,
    ),
    userWidths: widthsOf(900),
    userName: fc.option(fc.integer({ min: 1, max: 600 }), { nil: undefined }),
    cap: widthsOf(300),
    nameFloor: fc.nat(200),
    minNameFloor: fc.option(fc.nat(200), { nil: undefined }),
  })
  .map(({ columns, fixed, userWidths, userName, ...rest }) => ({
    ...rest,
    neverDrop: columns.slice(0, fixed) as Col[],
    order: columns.slice(fixed) as Col[],
    nameCol: "name" as Col,
    userWidths: userName === undefined ? userWidths : { ...userWidths, name: userName },
  }));
const width = fc.nat(2500);

const fit = (input: Omit<ResolveTableFitInput<Col>, "naturalNeeds"> & { needs: Partial<Record<Col, number>> }) => {
  const { needs, ...rest } = input;
  return resolveTableFit<Col>({ ...rest, naturalNeeds: needs });
};
const sumOf = (cols: Iterable<Col>, widths: Readonly<Partial<Record<Col, number>>>): number =>
  [...cols].filter((col) => col !== "name").reduce((sum, col) => sum + (widths[col] ?? 0), 0);

describe("effectiveNeedsOf", () => {
  it("is the need cut to its cap, raised by the user's width, and never below the need", () => {
    fc.assert(
      fc.property(table, ({ needs, userWidths, cap }) => {
        const out = effectiveNeedsOf<Col>(needs, userWidths, cap);
        expect(Object.keys(out).sort()).toEqual(Object.keys(needs).sort());
        for (const col of COLS) {
          const least = Math.min(needs[col], cap[col] ?? Number.POSITIVE_INFINITY);
          expect(out[col]).toBe(Math.max(least, userWidths[col] ?? 0));
        }
      }),
    );
  });

  it("ignores widths that are no widths", () => {
    const bad = { a: Number.NaN, b: -40, c: Number.POSITIVE_INFINITY } as Partial<Record<Col, number>>;
    expect(effectiveNeedsOf<Col>({ a: 50, b: 60, c: 70 }, bad)).toEqual({ a: 50, b: 60, c: 70 });
    expect(effectiveNeedsOf<Col>({ a: 50, b: 60, c: 70 }, undefined, bad)).toEqual({ a: 50, b: 60, c: 70 });
    expect(effectiveNeedsOf<Col>({ a: 50 }, { a: 80.6 })).toEqual({ a: 81 });
  });
});

describe("chooseColumns", () => {
  it("keeps the longest run of the order that fits beside the floor and the columns that never drop", () => {
    fc.assert(
      fc.property(table, width, ({ needs, order, neverDrop, nameFloor }, w) => {
        const got = chooseColumns<Col>(w, needs, order, neverDrop, nameFloor);
        const base = nameFloor + sumOf(neverDrop, needs);
        // The oracle: try every run from the longest down.
        let run = order.length;
        while (run > 0 && base + sumOf(order.slice(0, run), needs) > w) run--;
        expect(got.shown).toEqual([...neverDrop, ...order.slice(0, run)]);
        expect(got.hidden).toEqual(order.slice(run));
        expect(got.minWidthPx).toBe(base + sumOf(order.slice(0, run), needs));
        expect(got.unfit).toBe(got.minWidthPx > w);
      }),
    );
  });

  it("gives the name 112px unless told otherwise, and fits a width it equals", () => {
    const needs = { a: 50, b: 40 };
    expect(chooseColumns(202, needs, ["b"], ["a"])).toEqual({
      shown: ["a", "b"],
      hidden: [],
      unfit: false,
      minWidthPx: 202,
    });
    expect(chooseColumns(201, needs, ["b"], ["a"])).toEqual({
      shown: ["a"],
      hidden: ["b"],
      unfit: false,
      minWidthPx: 162,
    });
    expect(chooseColumns(161, needs, ["b"], ["a"]).unfit).toBe(true);
  });

  it("does not show a later column in place of one that does not fit", () => {
    expect(chooseColumns(300, { a: 250, b: 20 }, ["a", "b"], [], 100).shown).toEqual([]);
  });
});

describe("droppedClasses", () => {
  it("names the columns of the order that are not shown, under the app's prefix", () => {
    expect(droppedClasses(["a"], ["a", "b", "c"])).toBe("lu-x-b lu-x-c");
    expect(droppedClasses(new Set(["b"]), ["a", "b"], "s2")).toBe("s2-x-a");
    expect(droppedClasses(["a", "b"], ["a", "b"])).toBe("");
  });
});

describe("resolveTableFit", () => {
  it("a wider table never shows fewer columns", () => {
    fc.assert(
      fc.property(table, width, width, (input, w1, w2) => {
        const narrow = fit({ ...input, width: Math.min(w1, w2) });
        const wide = fit({ ...input, width: Math.max(w1, w2) });
        for (const col of narrow.shown) expect(wide.shown.has(col), col).toBe(true);
      }),
    );
  });

  it("always shows the name, the columns that never drop and the one being dragged; the rest is hidden, in order", () => {
    fc.assert(
      fc.property(table, width, fc.option(fc.constantFrom<Col>(...COLS, "name")), (input, w, active) => {
        const known: Col[] = ["name", ...input.neverDrop, ...input.order];
        const activeResizeCol = active !== null && known.includes(active) ? active : null;
        const got = fit({ ...input, width: w, activeResizeCol });
        for (const col of ["name" as Col, ...input.neverDrop]) expect(got.shown.has(col), col).toBe(true);
        if (activeResizeCol) expect(got.shown.has(activeResizeCol)).toBe(true);
        expect(got.hidden).toEqual(input.order.filter((col) => !got.shown.has(col)));
        expect(got.shown.size + got.hidden.length).toBe(known.length);
      }),
    );
  });

  it("a column the user resized drops only after every optional column they left alone", () => {
    fc.assert(
      fc.property(table, width, (input, w) => {
        const { hidden, shown } = fit({ ...input, width: w });
        const touched = (col: Col): boolean => input.userWidths[col] !== undefined;
        if (hidden.some(touched)) {
          expect(input.order.filter((col) => shown.has(col) && !touched(col))).toEqual([]);
        }
      }),
    );
  });

  it("holds the columns still during a drag, whatever width the drag gives", () => {
    fc.assert(
      fc.property(table, width, fc.integer({ min: 1, max: 900 }), fc.nat(), (input, w, dragged, pick) => {
        const before = fit({ ...input, width: w });
        const draggable = [...before.shown];
        const activeResizeCol = draggable[pick % draggable.length]!;
        const during = fit({
          ...input,
          width: w,
          userWidths: { ...input.userWidths, [activeResizeCol]: dragged },
          activeResizeCol,
          frozenShown: before.shown,
        });
        expect([...during.shown].sort()).toEqual([...before.shown].sort());
      }),
    );
  });

  it("keeps the budget: what it shows fits, or it says so and gives the width it needs", () => {
    fc.assert(
      fc.property(table, width, fc.boolean(), (input, w, frozen) => {
        const active = frozen ? (input.order[0] ?? null) : null;
        const got = fit({
          ...input,
          width: w,
          activeResizeCol: active,
          frozenShown: active ? new Set(input.order) : null,
        });
        const used = sumOf(got.shown, got.widths);
        const nameLeast = Math.max(input.minNameFloor ?? input.nameFloor, input.userWidths.name ?? 0);
        expect(got.minWidthPx).toBe(used + nameLeast);
        expect(got.unfit).toBe(got.minWidthPx > w);
        if (!got.unfit && w > 0) expect(used + got.nameMin).toBeLessThanOrEqual(w);
        // The name is drawn in all the room the others leave.
        expect(got.widths.name).toBe(Math.max(nameLeast, w - used));
      }),
    );
  });

  it("drops for nameFloor, and scrolls only below minNameFloor", () => {
    const base = { needs: { a: 100, b: 100 }, neverDrop: ["a"], order: ["b"], nameCol: "name" } as const;
    const at = (w: number) => fit({ ...base, width: w, nameFloor: 150, minNameFloor: 60 });
    expect(at(350)).toMatchObject({ hidden: [], unfit: false, nameMin: 150 });
    expect(at(349)).toMatchObject({ hidden: ["b"], unfit: false, nameMin: 249, minWidthPx: 160 });
    expect(at(160)).toMatchObject({ hidden: ["b"], unfit: false, nameMin: 60 });
    expect(at(159)).toMatchObject({ hidden: ["b"], unfit: true });
  });

  it("nameMin is the name's automatic width, also while the user holds it wider", () => {
    const base = {
      needs: { a: 100, b: 100 },
      neverDrop: ["a"],
      order: ["b"],
      nameCol: "name",
      nameFloor: 100,
    } as const;
    expect(fit({ ...base, width: 500 }).nameMin).toBe(300);
    const widened = fit({ ...base, width: 500, userWidths: { name: 380 } });
    expect(widened).toMatchObject({ hidden: ["b"], nameMin: 300, minWidthPx: 480 });
    expect(widened.widths.name).toBe(400);
  });

  it("widening a column pushes out untouched columns before itself", () => {
    const base = { needs: { a: 80, b: 80, c: 80 }, neverDrop: [], order: ["a", "b", "c"], nameCol: "name" } as const;
    expect(fit({ ...base, width: 380, nameFloor: 100 }).hidden).toEqual([]);
    expect(fit({ ...base, width: 380, nameFloor: 100, userWidths: { c: 200 } }).hidden).toEqual(["b"]);
    expect(fit({ ...base, width: 380, nameFloor: 100, userWidths: { c: 280 } }).hidden).toEqual(["a", "b"]);
    // Wider than the whole pane it goes too, last of all, rather than leave the table scrolling.
    expect(fit({ ...base, width: 380, nameFloor: 100, userWidths: { c: 500 } })).toMatchObject({
      hidden: ["a", "b", "c"],
      unfit: false,
    });
  });
});
