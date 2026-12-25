// The tooltip's pure rules: placement, the hover group over random triggers and pointer paths, and the contrast of its
// tokens in every look and theme.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_TOOLTIP_TIMING,
  placeTooltipRect,
  resolveDeepestTrigger,
  type TooltipGroupEvent,
  type TooltipGroupState,
  tooltipGroupDeadline,
  tooltipGroupReducer,
  VIEWPORT_MARGIN,
} from "@n-uf/ledger-ui/controls";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

const EPS = 0.02;

describe("placeTooltipRect", () => {
  const side = fc.constantFrom("top" as const, "bottom" as const, "left" as const, "right" as const);
  const align = fc.constantFrom("start" as const, "center" as const, "end" as const);
  /** `fc.double` alone picks among all doubles, nearly all of them next to 0: an anchor in mid-page would be 1 in 2000. */
  const between = (min: number, max: number) =>
    fc.oneof(
      { weight: 3, arbitrary: fc.integer({ min: 0, max: 1000 }).map((n) => min + ((max - min) * n) / 1000) },
      { weight: 1, arbitrary: fc.double({ min, max, noNaN: true }) },
    );
  const scene = fc
    .record({
      width: fc.integer({ min: 1, max: 420 }),
      height: fc.integer({ min: 1, max: 320 }),
      spareX: fc.integer({ min: 0, max: 1200 }),
      spareY: fc.integer({ min: 0, max: 900 }),
      anchorWidth: fc.oneof(fc.constant(0), between(0, 500)),
      anchorHeight: fc.oneof(fc.constant(0), between(0, 200)),
      atX: between(-0.1, 1.1),
      atY: between(-0.1, 1.1),
      offset: between(0, 24),
      side,
      align,
    })
    .map((s) => {
      const viewport = { width: s.width + 2 * VIEWPORT_MARGIN + s.spareX, height: s.height + 16 + s.spareY };
      const anchor = {
        x: s.atX * viewport.width,
        y: s.atY * viewport.height,
        width: s.anchorWidth,
        height: s.anchorHeight,
      };
      return { ...s, viewport, anchor, size: { width: s.width, height: s.height } };
    });

  it("stays 8px inside any viewport that has the room, whole", () => {
    fc.assert(
      fc.property(scene, ({ anchor, size, viewport, side, align, offset }) => {
        const p = placeTooltipRect(anchor, size, viewport, { side, align, offset });
        expect(p.width).toBeCloseTo(size.width, 5);
        expect(p.height).toBeCloseTo(size.height, 5);
        expect(p.x).toBeGreaterThanOrEqual(VIEWPORT_MARGIN - EPS);
        expect(p.y).toBeGreaterThanOrEqual(VIEWPORT_MARGIN - EPS);
        expect(p.x + p.width).toBeLessThanOrEqual(viewport.width - VIEWPORT_MARGIN + EPS);
        expect(p.y + p.height).toBeLessThanOrEqual(viewport.height - VIEWPORT_MARGIN + EPS);
      }),
      { numRuns: 1000 },
    );
  });

  it("keeps its offset from the anchor whenever either side fits, and says which side it took", () => {
    fc.assert(
      fc.property(scene, ({ anchor, size, viewport, side, align, offset }) => {
        const vertical = side === "top" || side === "bottom";
        const [start, length, own, room] = vertical
          ? [anchor.y, anchor.height, size.height, viewport.height]
          : [anchor.x, anchor.width, size.width, viewport.width];
        const fits = (at: number) => at >= VIEWPORT_MARGIN && at + own <= room - VIEWPORT_MARGIN;
        const before = fits(start - offset - own);
        const after = fits(start + length + offset);
        fc.pre(before || after);
        const p = placeTooltipRect(anchor, size, viewport, { side, align, offset });
        const at = vertical ? p.y : p.x;
        const tookBefore = p.side === "top" || p.side === "left";
        expect(p.side === "top" || p.side === "bottom").toBe(vertical);
        expect(tookBefore ? before : after).toBe(true);
        if (tookBefore) expect(at + own).toBeCloseTo(start - offset, 5);
        else expect(at).toBeCloseTo(start + length + offset, 5);
        // The side asked for wins whenever it fits.
        const wantsBefore = side === "top" || side === "left";
        if (wantsBefore ? before : after) expect(p.side).toBe(side);
      }),
      { numRuns: 1000 },
    );
  });

  it("goes above, centered and 6px away by default, and lines up by the edge asked for", () => {
    const anchor = { x: 200, y: 200, width: 100, height: 20 };
    const size = { width: 60, height: 30 };
    const viewport = { width: 1000, height: 800 };
    expect(placeTooltipRect(anchor, size, viewport)).toEqual({
      x: 220,
      y: 164,
      width: 60,
      height: 30,
      side: "top",
      align: "center",
    });
    expect(placeTooltipRect(anchor, size, viewport, { side: "bottom", align: "start" })).toMatchObject({
      x: 200,
      y: 226,
    });
    expect(placeTooltipRect(anchor, size, viewport, { side: "bottom", align: "end" })).toMatchObject({ x: 240 });
    expect(placeTooltipRect(anchor, size, viewport, { side: "left", align: "start" })).toMatchObject({
      x: 134,
      y: 200,
    });
    expect(placeTooltipRect(anchor, size, viewport, { side: "right" })).toMatchObject({ x: 306, y: 195 });
  });

  it("on a phone, a side with no room on either hand goes below or above, whichever has more", () => {
    const viewport = { width: 390, height: 844 };
    const size = { width: 280, height: 90 };
    for (const side of ["left", "right"] as const) {
      const high = { x: 120, y: 200, width: 150, height: 24 };
      expect(placeTooltipRect(high, size, viewport, { side, align: "start" })).toEqual({
        x: 55,
        y: 230,
        ...size,
        side: "bottom",
        align: "center",
      });
      expect(placeTooltipRect({ ...high, y: 700 }, size, viewport, { side })).toMatchObject({ y: 604, side: "top" });
      // A point it would cover counts too, though the two share no area, and so does one that its edge would run through.
      const point = { x: 195, y: 200, width: 0, height: 0 };
      for (const align of ["start", "center", "end"] as const) {
        for (const offset of [0, 6, 14]) {
          const at = placeTooltipRect(point, size, viewport, { side, align, offset });
          expect(at).toMatchObject({ x: 55, y: 200 + offset, side: "bottom" });
        }
      }
    }
    // One side fits: it stays beside the anchor.
    const edge = { x: 10, y: 200, width: 40, height: 24 };
    expect(placeTooltipRect(edge, size, viewport, { side: "left" })).toMatchObject({ x: 56, side: "right" });
  });

  it("left and right never cover an anchor that some side has the room to clear", () => {
    const inline = scene.filter((s) => s.side === "left" || s.side === "right");
    fc.assert(
      fc.property(inline, ({ anchor, size, viewport, side, align, offset }) => {
        const free = {
          left: anchor.x - VIEWPORT_MARGIN,
          right: viewport.width - VIEWPORT_MARGIN - (anchor.x + anchor.width),
          top: anchor.y - VIEWPORT_MARGIN,
          bottom: viewport.height - VIEWPORT_MARGIN - (anchor.y + anchor.height),
        };
        const besides = Math.max(free.left, free.right) >= size.width + offset;
        const fitsAcross = Math.max(free.top, free.bottom) >= size.height + offset;
        fc.pre(besides || fitsAcross);
        const p = placeTooltipRect(anchor, size, viewport, { side, align, offset });
        // End against end, not the length they share: that is 0 for a point, wherever it lies. Beside a flat anchor, an
        // edge along it counts as over it; below or above, that edge is where an offset of 0 belongs.
        const flat = anchor.height === 0 && (p.side === "left" || p.side === "right");
        const slack = flat ? -EPS / 2 : 2 * EPS;
        const over =
          p.x + p.width > anchor.x + 2 * EPS &&
          anchor.x + anchor.width > p.x + 2 * EPS &&
          p.y + p.height > anchor.y + slack &&
          anchor.y + anchor.height > p.y + slack;
        expect(over).toBe(false);
      }),
      { numRuns: 1000 },
    );
  });

  it("cuts a tooltip taller than the viewport instead of hiding its start", () => {
    const p = placeTooltipRect(
      { x: 50, y: 50, width: 0, height: 0 },
      { width: 40, height: 900 },
      { width: 300, height: 200 },
    );
    expect(p).toMatchObject({ y: VIEWPORT_MARGIN, height: 200 - 2 * VIEWPORT_MARGIN });
  });
});

// ---------- the hover group ----------

/** Triggers as a tree: `parents[i]` is an earlier trigger or null, no deeper than four. */
const tree = fc.array(fc.nat(), { minLength: 1, maxLength: 9 }).map((picks) => {
  const parents: (number | null)[] = [];
  const depth: number[] = [];
  for (const [i, pick] of picks.entries()) {
    const at = pick % (i + 1);
    const parent = at < i && depth[at]! < 4 ? at : null;
    parents.push(parent);
    depth.push(parent === null ? 1 : depth[parent]! + 1);
  }
  return parents;
});

const holds =
  (parents: readonly (number | null)[]) =>
  (ancestor: number, node: number): boolean => {
    for (let at = parents[node] ?? null; at !== null; at = parents[at] ?? null) if (at === ancestor) return true;
    return false;
  };

type Step =
  | { readonly kind: "move"; readonly to: number }
  | { readonly kind: "leave" | "onto-tooltip" | "escape" | "press" | "popup" | "wait" };

const step: fc.Arbitrary<Step> = fc.oneof(
  { weight: 8, arbitrary: fc.nat().map((to) => ({ kind: "move" as const, to })) },
  {
    weight: 6,
    arbitrary: fc.constantFrom("leave" as const, "onto-tooltip" as const, "wait" as const).map((kind) => ({ kind })),
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom("escape" as const, "press" as const, "popup" as const).map((kind) => ({ kind })),
  },
);
const path = fc.array(
  fc.record({ step, dt: fc.oneof(fc.integer({ min: 0, max: 40 }), fc.integer({ min: 0, max: 700 })) }),
  { maxLength: 40 },
);

const { openDelayMs, closeGraceMs, warmWindowMs } = DEFAULT_TOOLTIP_TIMING;
const shown = (state: TooltipGroupState): string | null =>
  state.phase === "open" || state.phase === "closing" ? state.id : null;

interface Seen {
  readonly t: number;
  readonly id: string | null;
}

/**
 * Walks a pointer over the tree as the browser reports it and records each change of the tooltip on screen, timers
 * included. `at` is the innermost trigger under the pointer, null outside, "tooltip" on the open tooltip.
 */
function walk(parents: readonly (number | null)[], steps: readonly { step: Step; dt: number }[]) {
  const isAncestor = holds(parents);
  let state: TooltipGroupState = { phase: "idle" };
  let t = 0;
  let at: number | "tooltip" | null = null;
  const seen: Seen[] = [{ t: 0, id: null }];
  // Indices into `seen` of the empty entries a dismissal happened in. Not times: a warm reopen and a dismissal can
  // share a millisecond, and only their order tells them apart.
  const dismissed = new Set<number>();

  const note = (time: number): void => {
    const id = shown(state);
    if (id !== seen.at(-1)!.id) seen.push({ t: time, id });
  };
  const send = (event: TooltipGroupEvent): void => {
    state = tooltipGroupReducer(state, event);
    note(event.t);
  };
  const activeId = (): number | null => ("id" in state ? Number(state.id) : null);
  const enter = (to: number): void => {
    const active = activeId();
    const isAncestorOfActive = active !== null && isAncestor(to, active);
    send({ type: "pointer-enter", id: String(to), t, isAncestorOfActive });
  };

  for (const { step, dt } of steps) {
    // Timers first, each at its own deadline.
    for (;;) {
      const deadline = tooltipGroupDeadline(state);
      if (deadline === null || deadline > t + dt) break;
      send({ type: "tick", t: deadline });
    }
    t += dt;
    const from: number | "tooltip" | null = at;
    if (step.kind === "move" || step.kind === "leave") {
      const to: number | null = step.kind === "move" ? step.to % parents.length : null;
      if (to === from) continue;
      if (from === "tooltip") {
        const id = shown(state);
        if (id !== null) send({ type: "tooltip-leave", id, t });
      } else if (from !== null && (to === null || !isAncestor(from, to))) {
        const fallbackAncestorId = to !== null && isAncestor(to, from) ? String(to) : null;
        send({ type: "pointer-leave", id: String(from), t, fallbackAncestorId });
      }
      // Going out to a trigger around it is a leave only: the pointer was inside that one all along.
      if (to !== null && (from === null || from === "tooltip" || !isAncestor(to, from))) enter(to);
      at = to;
    } else if (step.kind === "onto-tooltip") {
      const id = shown(state);
      if (id === null || at === "tooltip") continue;
      if (at !== null) send({ type: "pointer-leave", id: String(at), t, fallbackAncestorId: null });
      send({ type: "tooltip-enter", id, t });
      // Within the grace the tooltip is still there, and now it stays.
      expect(shown(state)).toBe(id);
      expect(tooltipGroupDeadline(state)).toBeNull();
      at = "tooltip";
    } else if (step.kind !== "wait") {
      if (step.kind === "escape") send({ type: "escape", t });
      else if (step.kind === "press") send({ type: "pointer-down", id: String(at ?? 0), t });
      else send({ type: "popup-open", t, shouldDismissActive: true });
      expect(state).toEqual({ phase: "idle" });
      dismissed.add(seen.length - 1);
      // Still over the same trigger, the pointer says nothing until it leaves.
      if (at === "tooltip") at = null;
    }
  }
  return { seen, dismissed, isAncestor };
}

/** Every change of the tooltip in a walk was one the group may make. */
function expectLawfulChanges({ seen, dismissed, isAncestor }: ReturnType<typeof walk>): void {
  for (let i = 1; i < seen.length; i++) {
    const now = seen[i]!;
    if (now.id === null) continue;
    const before = seen[i - 1]!;
    if (before.id !== null) {
      // Handed over with no gap: never to a trigger around the one that was open.
      expect(isAncestor(Number(now.id), Number(before.id))).toBe(false);
      continue;
    }
    const previous = i >= 2 ? seen[i - 2]! : null;
    const idleFor = now.t - before.t;
    const wasDismissed = previous === null || dismissed.has(i - 1);
    // Opened from nothing: inside the warm window, or after a whole cold delay.
    if (wasDismissed || idleFor > warmWindowMs) expect(idleFor).toBeGreaterThanOrEqual(openDelayMs);
  }
}

describe("tooltipGroupReducer", () => {
  it("on any path over nested triggers: a cold hover waits, a warm one does not, and a gap never flashes the row", () => {
    fc.assert(
      fc.property(tree, path, (parents, steps) => {
        expectLawfulChanges(walk(parents, steps));
      }),
      { numRuns: 1500 },
    );
  });

  it("an Escape in the same millisecond as a warm reopen does not make that reopen a cold one", () => {
    const move: Step = { kind: "move", to: 0 };
    const reopened = walk(
      [null],
      [
        { step: move, dt: 0 },
        { step: move, dt: 40 },
        { step: { kind: "leave" }, dt: 310 },
        { step: move, dt: 120 },
        { step: { kind: "escape" }, dt: 0 },
      ],
    );
    expect(reopened.seen).toEqual([
      { t: 0, id: null },
      { t: 350, id: "0" },
      { t: 470, id: null },
      { t: 470, id: "0" },
      { t: 470, id: null },
    ]);
    expect([...reopened.dismissed]).toEqual([4]);
    expectLawfulChanges(reopened);

    // The other order: dismissed first, so the same trigger waits the whole cold delay.
    const afterEscape = walk(
      [null],
      [
        { step: move, dt: 0 },
        { step: { kind: "leave" }, dt: 400 },
        { step: { kind: "escape" }, dt: 0 },
        { step: move, dt: 0 },
        { step: { kind: "wait" }, dt: openDelayMs },
      ],
    );
    expect(afterEscape.seen).toEqual([
      { t: 0, id: null },
      { t: 350, id: "0" },
      { t: 400, id: null },
      { t: 400 + openDelayMs, id: "0" },
    ]);
    expect([...afterEscape.dismissed]).toEqual([2]);
    expectLawfulChanges(afterEscape);
    // And the oracle would refuse a warm reopen there.
    const early = afterEscape.seen.with(3, { t: 400, id: "0" });
    expect(() => expectLawfulChanges({ ...afterEscape, seen: early })).toThrow();
  });

  it("child to the trigger around it: the grace, then the cold delay, and nothing in between", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 0, max: 2000 }), (t, stay) => {
        let state: TooltipGroupState = { phase: "open", id: "child", mode: "pointer" };
        state = tooltipGroupReducer(state, { type: "pointer-leave", id: "child", t, fallbackAncestorId: "row" });
        expect(state).toMatchObject({ phase: "closing", id: "child", pendingAncestorId: "row" });
        state = tooltipGroupReducer(state, { type: "tick", t: t + stay });
        const expected = stay < closeGraceMs ? "child" : stay < closeGraceMs + openDelayMs ? null : "row";
        expect(shown(state)).toBe(expected);
        // Within the grace a sibling opens at once.
        if (stay >= closeGraceMs) return;
        const next = tooltipGroupReducer(state, { type: "pointer-enter", id: "sibling", t: t + stay });
        expect(next).toEqual({ phase: "open", id: "sibling", mode: "pointer" });
      }),
    );
  });

  it("the ancestor entered as an event, not a fallback, waits just the same", () => {
    let state: TooltipGroupState = { phase: "open", id: "child", mode: "pointer" };
    state = tooltipGroupReducer(state, { type: "pointer-enter", id: "row", t: 10, isAncestorOfActive: true });
    expect(state).toEqual({ phase: "closing", id: "child", since: 10, pendingAncestorId: "row" });
    state = tooltipGroupReducer(state, { type: "pointer-leave", id: "row", t: 20 });
    expect(state).toMatchObject({ phase: "closing", pendingAncestorId: null });
  });

  it("from an inner trigger that Escape or a press closed, the one around it gets its own cold delay", () => {
    for (const event of [{ type: "escape" as const }, { type: "pointer-down" as const, id: "child" }]) {
      let state: TooltipGroupState = { phase: "open", id: "child", mode: "pointer" };
      state = tooltipGroupReducer(state, { ...event, t: 100 });
      expect(state).toEqual({ phase: "idle" });
      expect(tooltipGroupReducer(state, { type: "pointer-leave", id: "child", t: 200 })).toEqual({ phase: "idle" });
      state = tooltipGroupReducer(state, { type: "pointer-leave", id: "child", t: 200, fallbackAncestorId: "row" });
      expect(state).toEqual({ phase: "opening", id: "row", since: 200 });
      expect(shown(tooltipGroupReducer(state, { type: "tick", t: 200 + openDelayMs - 1 }))).toBeNull();
      expect(shown(tooltipGroupReducer(state, { type: "tick", t: 200 + openDelayMs }))).toBe("row");
    }
  });

  it("the trigger, its tooltip and back within the grace never close it", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: closeGraceMs - 1 }), { maxLength: 12 }), (gaps) => {
        let state: TooltipGroupState = { phase: "open", id: "a", mode: "pointer" };
        let t = 0;
        let on: "trigger" | "tooltip" = "trigger";
        for (const gap of gaps) {
          state = tooltipGroupReducer(state, {
            type: on === "trigger" ? "pointer-leave" : "tooltip-leave",
            id: "a",
            t,
          });
          expect(shown(state)).toBe("a");
          t += gap;
          state = tooltipGroupReducer(state, { type: "tick", t });
          state = tooltipGroupReducer(state, {
            type: on === "trigger" ? "tooltip-enter" : "pointer-enter",
            id: "a",
            t,
          });
          expect(state).toEqual({ phase: "open", id: "a", mode: "pointer" });
          on = on === "trigger" ? "tooltip" : "trigger";
          t += 1000;
        }
      }),
    );
  });

  it("any event in any order: a valid state, deadlines that are met, and three ways straight to idle", () => {
    const id = fc.constantFrom("a", "b", "c");
    const event = fc.oneof(
      fc.record({ type: fc.constant("pointer-enter" as const), id, isAncestorOfActive: fc.boolean() }),
      fc.record({
        type: fc.constant("pointer-leave" as const),
        id,
        fallbackAncestorId: fc.option(id, { nil: null }),
      }),
      fc.record({
        type: fc.constantFrom(
          "tooltip-enter" as const,
          "tooltip-leave" as const,
          "focus" as const,
          "blur" as const,
          "pointer-down" as const,
          "unregister" as const,
        ),
        id,
      }),
      fc.record({ type: fc.constantFrom("escape" as const, "tick" as const) }),
      fc.record({ type: fc.constant("popup-open" as const), shouldDismissActive: fc.boolean() }),
    );
    const events = fc.array(fc.tuple(event, fc.integer({ min: 0, max: 600 })), { maxLength: 60 });
    fc.assert(
      fc.property(events, (list) => {
        let state: TooltipGroupState = { phase: "idle" };
        let t = 0;
        for (const [event, dt] of list) {
          t += dt;
          state = tooltipGroupReducer(state, { ...event, t });
          const toIdle =
            event.type === "escape" ||
            event.type === "pointer-down" ||
            (event.type === "popup-open" && event.shouldDismissActive);
          if (toIdle) expect(state).toEqual({ phase: "idle" });
          if (event.type === "focus") expect(state).toEqual({ phase: "open", id: event.id, mode: "focus" });
          if (event.type === "unregister" && "id" in state) expect(state.id).not.toBe(event.id);
          const deadline = tooltipGroupDeadline(state);
          if (deadline === null) continue;
          expect(deadline).toBeGreaterThan(t);
          expect(tooltipGroupReducer(state, { type: "tick", t: deadline - 0.5 })).toEqual(state);
          expect(tooltipGroupReducer(state, { type: "tick", t: deadline })).not.toEqual(state);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it("a tooltip the keyboard opened ignores the pointer leaving and goes with the focus", () => {
    let state = tooltipGroupReducer({ phase: "idle" }, { type: "focus", id: "a", t: 0 });
    state = tooltipGroupReducer(state, { type: "pointer-leave", id: "a", t: 10 });
    expect(state).toEqual({ phase: "open", id: "a", mode: "focus" });
    expect(tooltipGroupReducer(state, { type: "blur", id: "b", t: 20 })).toBe(state);
    expect(tooltipGroupReducer(state, { type: "blur", id: "a", t: 20 })).toEqual({ phase: "idle" });
  });

  it("takes its own timing", () => {
    const config = { openDelayMs: 0, closeGraceMs: 10, warmWindowMs: 0 };
    let state = tooltipGroupReducer({ phase: "idle" }, { type: "pointer-enter", id: "a", t: 0 }, config);
    expect(tooltipGroupDeadline(state, config)).toBe(0);
    state = tooltipGroupReducer(state, { type: "tick", t: 0 }, config);
    expect(state).toMatchObject({ phase: "open", id: "a" });
    state = tooltipGroupReducer(state, { type: "pointer-leave", id: "a", t: 5 }, config);
    expect(tooltipGroupReducer(state, { type: "tick", t: 15 }, config)).toEqual({ phase: "idle" });
  });
});

describe("resolveDeepestTrigger", () => {
  it("gives a hovered trigger that holds no other hovered one, whatever the order", () => {
    fc.assert(
      fc.property(tree, fc.array(fc.nat(), { maxLength: 12 }), (parents, picks) => {
        const hovered = picks.map((pick) => pick % parents.length);
        const contains = holds(parents);
        const deepest = resolveDeepestTrigger(hovered, contains);
        if (hovered.length === 0) {
          expect(deepest).toBeNull();
          return;
        }
        expect(hovered).toContain(deepest);
        expect(hovered.some((other) => contains(deepest!, other))).toBe(false);
        // As with Node.contains, a node that contains itself changes nothing.
        expect(resolveDeepestTrigger(hovered, (a, b) => a === b || contains(a, b))).toBe(deepest);
      }),
    );
  });
});

// ---------- the tokens ----------

describe("tooltip tokens", () => {
  const css = readFileSync(join(import.meta.dirname, "../src/styles/tokens.css"), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const block = (attributes: string): Record<string, string> => {
    const selector = `[data-ledger-scope]${attributes} {`;
    const at = css.indexOf(selector);
    expect(at, selector).toBeGreaterThan(-1);
    const body = css.slice(at + selector.length, css.indexOf("}", at));
    return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
  };
  const looks = ["s2-paper", "s2-cool", "s2-ink", "s2-air", "s2-ice"];
  const ofLook = (look: string) => (look === "s2-paper" ? {} : block(`[data-look="${look}"]`));
  const ofDark = (look: string) =>
    look === "s2-paper"
      ? block('[data-theme="dark"]')
      : { ...block('[data-theme="dark"]'), ...block(`[data-theme="dark"][data-look="${look}"]`) };

  type Rgb = readonly number[];
  const colorOf = (tokens: Record<string, string>, value: string): Rgb => {
    const hex = /^#([0-9a-f]{6})$/i.exec(value);
    if (hex) return [0, 2, 4].map((i) => Number.parseInt(hex[1]!.slice(i, i + 2), 16));
    const ref = /^var\((--[\w-]+)\)$/.exec(value);
    if (ref) return colorOf(tokens, tokens[ref[1]!]!);
    const mix = /^color-mix\(in srgb, (var\([^)]+\)) (\d+)%, (var\([^)]+\))\)$/.exec(value);
    if (!mix) throw new Error(`not a color this test reads: ${value}`);
    const [a, b, share] = [colorOf(tokens, mix[1]!), colorOf(tokens, mix[3]!), Number(mix[2]) / 100];
    return a.map((channel, i) => channel * share + b[i]! * (1 - share));
  };
  const luminance = (color: Rgb): number => {
    const [r, g, b] = color.map((channel) => {
      const v = channel / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };

  for (const look of looks) {
    for (const theme of ["light", "dark"]) {
      it(`${look} ${theme}: the edge reads on the panel and the page, and every text on the card`, () => {
        const tokens = { ...block(""), ...ofLook(look), ...(theme === "dark" ? ofDark(look) : {}) };
        const ratio = (a: string, b: string): number => {
          const [x, y] = [a, b].map((name) => luminance(colorOf(tokens, tokens[name]!)));
          return (Math.max(x!, y!) + 0.05) / (Math.min(x!, y!) + 0.05);
        };
        for (const surface of ["--panel", "--paper"]) {
          expect(ratio("--lu-tip-line", surface), surface).toBeGreaterThanOrEqual(3.5);
        }
        for (const text of ["ink", "mute", "accent", "warn", "danger"]) {
          expect(ratio(`--lu-tip-${text}`, "--lu-tip-bg"), text).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
});
