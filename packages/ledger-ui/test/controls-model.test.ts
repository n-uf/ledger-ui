// Families 1–3, the pure halves: the popup tree and placement, roving and typeahead indexes, and calendar focus.
import {
  findTypeaheadOptionIndex,
  nextEnabledOptionIndex,
  nextSegmentedIndex,
  type PopupNodeSnapshot,
  placePopupRect,
  resolveDateGridFocus,
  resolveMonthGridFocus,
  resolvePopupEscape,
  resolvePopupOutsidePointer,
  syncDateFocusToMonth,
  syncMonthFocusToYear,
  VIEWPORT_MARGIN,
} from "@n-uf/ledger-ui/controls";
import { isValidIsoDate, isValidIsoMonth, monthGrid, splitIsoDate, splitIsoMonth } from "@n-uf/ledger-ui/dates";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

/** A random forest of open or closing popups: each node's parent is an earlier node or none. */
const forest = fc
  .array(fc.record({ parent: fc.nat(), root: fc.boolean(), closing: fc.boolean() }), { maxLength: 9 })
  .map((raw) =>
    raw.map(
      (node, i): PopupNodeSnapshot => ({
        id: `p${i}`,
        parentId: i === 0 || node.root ? null : `p${node.parent % i}`,
        state: node.closing ? "closing" : "open",
      }),
    ),
  );

function openIds(nodes: readonly PopupNodeSnapshot[]): Set<string> {
  return new Set(nodes.filter((n) => n.state === "open").map((n) => n.id));
}

function ancestorsOrSelf(nodes: readonly PopupNodeSnapshot[], id: string | null): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const open = openIds(nodes);
  const out = new Set<string>();
  let current = id;
  while (current !== null && open.has(current) && !out.has(current)) {
    out.add(current);
    current = byId.get(current)?.parentId ?? null;
  }
  return out;
}

describe("popup tree", () => {
  it("Escape picks an open leaf: no open popup names it as parent, and nothing is picked when none is open", () => {
    fc.assert(
      fc.property(forest, (nodes) => {
        const pick = resolvePopupEscape(nodes);
        const open = openIds(nodes);
        if (open.size === 0) {
          expect(pick).toBeNull();
        } else {
          expect(pick).not.toBeNull();
          expect(open.has(pick!)).toBe(true);
          expect(nodes.some((n) => n.state === "open" && n.parentId === pick)).toBe(false);
        }
      }),
    );
  });

  it("Escape picks the deepest leaf, and the last opened among equally deep ones", () => {
    const chain: PopupNodeSnapshot[] = [
      { id: "a", parentId: null, state: "open" },
      { id: "b", parentId: "a", state: "open" },
      { id: "c", parentId: "b", state: "open" },
      { id: "d", parentId: null, state: "open" },
    ];
    expect(resolvePopupEscape(chain)).toBe("c");
    expect(resolvePopupEscape([...chain, { id: "e", parentId: "b", state: "open" }])).toBe("e");
    // A closing child has left the tree: its parent is the leaf now.
    expect(resolvePopupEscape(chain.map((n) => (n.id === "c" ? { ...n, state: "closing" } : n)))).toBe("b");
  });

  it("an outside press closes exactly the open popups that are not ancestors of what it hit", () => {
    fc.assert(
      fc.property(forest, fc.nat(), fc.nat(), fc.boolean(), fc.boolean(), (nodes, hp, ha, hitPopup, hitAnchor) => {
        const ids = nodes.map((n) => n.id);
        const popupHit = hitPopup && ids.length ? ids[hp % ids.length]! : null;
        const anchorHit = hitAnchor && ids.length ? ids[ha % ids.length]! : null;
        const closed = resolvePopupOutsidePointer(nodes, popupHit, anchorHit);
        const keep = new Set([...ancestorsOrSelf(nodes, popupHit), ...ancestorsOrSelf(nodes, anchorHit)]);
        const expected = [...openIds(nodes)].filter((id) => !keep.has(id));
        expect([...closed].sort()).toEqual(expected.sort());
        // Never a closing popup, never twice.
        expect(new Set(closed).size).toBe(closed.length);
        for (const id of closed) expect(openIds(nodes).has(id)).toBe(true);
      }),
    );
  });

  it("a press inside a parent closes its open children only", () => {
    const nodes: PopupNodeSnapshot[] = [
      { id: "menu", parentId: null, state: "open" },
      { id: "sub", parentId: "menu", state: "open" },
      { id: "list", parentId: "sub", state: "open" },
    ];
    expect(resolvePopupOutsidePointer(nodes, "menu", null)).toEqual(["sub", "list"]);
    expect(resolvePopupOutsidePointer(nodes, null, "list")).toEqual([]);
    expect(resolvePopupOutsidePointer(nodes, null, null)).toEqual(["menu", "sub", "list"]);
  });
});

describe("popup placement", () => {
  const box = fc.record({
    x: fc.integer({ min: -200, max: 2000 }),
    y: fc.integer({ min: -200, max: 1200 }),
    width: fc.integer({ min: 0, max: 400 }),
    height: fc.integer({ min: 0, max: 60 }),
  });
  const size = fc.record({ width: fc.integer({ min: 1, max: 600 }), height: fc.integer({ min: 1, max: 600 }) });
  const viewport = fc.record({
    width: fc.integer({ min: 200, max: 2000 }),
    height: fc.integer({ min: 200, max: 1400 }),
  });

  it("stays inside the viewport margin whenever the viewport can hold it", () => {
    fc.assert(
      fc.property(box, size, viewport, fc.constantFrom("left" as const, "right" as const), (anchor, s, vp, align) => {
        fc.pre(vp.width >= s.width + 2 * VIEWPORT_MARGIN && vp.height >= s.height + 2 * VIEWPORT_MARGIN);
        const placed = placePopupRect(anchor, s, vp, align);
        expect(placed.x).toBeGreaterThanOrEqual(VIEWPORT_MARGIN - 1e-9);
        expect(placed.y).toBeGreaterThanOrEqual(VIEWPORT_MARGIN - 1e-9);
        expect(placed.x + placed.width).toBeLessThanOrEqual(vp.width - VIEWPORT_MARGIN + 1e-9);
        expect(placed.y + placed.height).toBeLessThanOrEqual(vp.height - VIEWPORT_MARGIN + 1e-9);
        expect(placed.align).toBe(align);
      }),
    );
  });

  it("goes below the anchor when there is room, above when only that fits", () => {
    const vp = { width: 1280, height: 560 };
    const below = placePopupRect({ x: 100, y: 100, width: 120, height: 26 }, { width: 200, height: 200 }, vp);
    expect(below).toMatchObject({ side: "bottom", x: 100 });
    expect(below.y).toBeGreaterThanOrEqual(126);
    const above = placePopupRect({ x: 100, y: 480, width: 120, height: 26 }, { width: 200, height: 200 }, vp);
    expect(above.side).toBe("top");
    expect(above.y + above.height).toBeLessThanOrEqual(480);
    const right = placePopupRect({ x: 900, y: 100, width: 120, height: 26 }, { width: 200, height: 100 }, vp, "right");
    expect(right.x + right.width).toBe(1020);
  });
});

describe("roving indexes", () => {
  const options = fc.array(
    fc.record({ value: fc.string({ maxLength: 4 }), label: fc.string({ maxLength: 8 }), disabled: fc.boolean() }),
    { maxLength: 12 },
  );
  const key = fc.constantFrom("ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "a", "Tab", "Enter");

  it("nextSegmentedIndex never lands on a disabled option, and keeps the index for other keys", () => {
    fc.assert(
      fc.property(options, fc.integer({ min: -2, max: 14 }), key, (opts, from, k) => {
        const next = nextSegmentedIndex(opts, from, k);
        if (next !== from) expect(opts[next]?.disabled).toBe(false);
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(k)) expect(next).toBe(from);
        if (opts.every((o) => o.disabled)) expect(next).toBe(from);
      }),
    );
  });

  it("nextSegmentedIndex wraps over disabled options", () => {
    const opts = [
      { value: "a", label: "A" },
      { value: "b", label: "B", disabled: true },
      { value: "c", label: "C" },
    ];
    expect(nextSegmentedIndex(opts, 0, "ArrowRight")).toBe(2);
    expect(nextSegmentedIndex(opts, 2, "ArrowRight")).toBe(0);
    expect(nextSegmentedIndex(opts, 0, "ArrowLeft")).toBe(2);
    expect(nextSegmentedIndex(opts, 1, "End")).toBe(2);
  });

  it("nextEnabledOptionIndex returns an enabled index or -1, moving the asked way", () => {
    fc.assert(
      fc.property(
        options,
        fc.integer({ min: -3, max: 15 }),
        fc.constantFrom(1 as const, -1 as const),
        (opts, from, d) => {
          const next = nextEnabledOptionIndex(opts, from, d);
          if (next === -1) {
            const inRange = from >= 0 && from < opts.length;
            const beyond = opts.filter((o, i) => !o.disabled && (inRange ? (d === 1 ? i > from : i < from) : true));
            expect(beyond).toHaveLength(0);
            return;
          }
          expect(opts[next]?.disabled).toBe(false);
          if (from >= 0 && from < opts.length && next !== from) expect(Math.sign(next - from)).toBe(d);
        },
      ),
    );
  });

  it("findTypeaheadOptionIndex finds the first enabled prefix match, case-insensitively", () => {
    fc.assert(
      fc.property(options, fc.string({ maxLength: 3 }), (opts, query) => {
        const found = findTypeaheadOptionIndex(opts, query);
        const q = query.trim().toLocaleLowerCase();
        const expected = q ? opts.findIndex((o) => !o.disabled && o.label.toLocaleLowerCase().startsWith(q)) : -1;
        expect(found).toBe(expected);
      }),
    );
    const list = [
      { value: "a", label: "Archived", disabled: true },
      { value: "b", label: "alpha" },
    ];
    expect(findTypeaheadOptionIndex(list, "A")).toBe(1);
  });
});

describe("calendar focus", () => {
  const year = fc.integer({ min: 1, max: 9998 });
  const month = fc.integer({ min: 1, max: 12 });
  const anyFocus = fc.oneof(
    fc
      .tuple(year, month, fc.integer({ min: 1, max: 31 }))
      .map(([y, m, d]) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`),
    fc.string({ maxLength: 12 }),
  );

  it("syncDateFocusToMonth always gives a valid day inside the target month, keeping the day where it fits", () => {
    fc.assert(
      fc.property(anyFocus, year, month, (focus, y, m) => {
        const next = syncDateFocusToMonth(focus, y, m);
        expect(isValidIsoDate(next)).toBe(true);
        const parts = splitIsoDate(next)!;
        expect([parts.year, parts.month]).toEqual([y, m]);
        const from = splitIsoDate(focus);
        const length = monthGrid(y, m).filter((c) => c.inMonth).length;
        expect(parts.day).toBe(Math.min(from && isValidIsoDate(focus) ? from.day : parts.day, length));
      }),
    );
    expect(syncDateFocusToMonth("2026-01-31", 2026, 2)).toBe("2026-02-28");
    expect(syncDateFocusToMonth("2024-01-31", 2024, 2)).toBe("2024-02-29");
  });

  it("resolveDateGridFocus is a day of the grid's own month", () => {
    fc.assert(
      fc.property(year, month, anyFocus, (y, m, focus) => {
        const cells = monthGrid(y, m);
        expect(cells).toHaveLength(42);
        const next = resolveDateGridFocus(cells, focus);
        expect(cells.some((c) => c.inMonth && c.iso === next)).toBe(true);
        if (cells.some((c) => c.inMonth && c.iso === focus)) expect(next).toBe(focus);
      }),
    );
  });

  it("syncMonthFocusToYear and resolveMonthGridFocus keep the month and land in the year", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.tuple(year, month).map(([y, m]) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`),
          fc.string({ maxLength: 8 }),
        ),
        year,
        (focus, y) => {
          const synced = syncMonthFocusToYear(focus, y);
          expect(isValidIsoMonth(synced)).toBe(true);
          expect(splitIsoMonth(synced)?.year).toBe(y);
          expect(splitIsoMonth(synced)?.month).toBe(isValidIsoMonth(focus) ? splitIsoMonth(focus)!.month : 1);
          const resolved = resolveMonthGridFocus(y, focus);
          expect(splitIsoMonth(resolved)?.year).toBe(y);
          if (isValidIsoMonth(focus) && splitIsoMonth(focus)!.year === y) expect(resolved).toBe(focus);
        },
      ),
    );
  });
});
