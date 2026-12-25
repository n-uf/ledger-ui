// ./patterns/math: bug families 2 (paths), 3 (bounded conservation), 4 (meter geometry) and 6 (hit partition, keys). One
// model per family, one property per rule. Imported by file until the subpath is in the manifest.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  bandAnchorRect,
  barPath,
  clamp,
  clamp01,
  columnBandLayout,
  commonShares,
  type FillEdge,
  hitIndexAtX,
  insideShare,
  linearScale,
  type MeterSegmentInput,
  monotonePath,
  niceScale,
  pointAnchorRect,
  positiveBarHeights,
  pt,
  resolveMeterSegments,
  scrubIndex,
  semanticKeys,
  seriesPeak,
  share,
  spreadLabels,
  stackedColumnHeights,
  thresholdLines,
  thresholdMarks,
  toggleLegendSeries,
  unionShares,
} from "../src/patterns/math.ts";

const EPS = 1e-9;
const BAD_TEXT = /NaN|Infinity|-0\.0|e[+-]/;
/** Any number at all: NaN, both infinities, -0, subnormals and the largest ones included. */
const anyNumber = fc.oneof(
  fc.double(),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0, 0, 5e-324, 1.7e308, -1.7e308),
  fc.double({ min: -500, max: 500, noNaN: true }),
);
const px = (max: number, min = 0) => fc.double({ min, max, noNaN: true });
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

/** The points of a path, command by command. Every command here takes whole `x,y` pairs. */
const commands = (d: string) =>
  [...d.matchAll(/([MLCQZ])([^MLCQZ]*)/g)].map(([, name, args]) => ({
    name: name!,
    points: args!
      .split(" ")
      .filter(Boolean)
      .map((pair) => pair.split(",").map(Number) as [number, number]),
  }));

describe("the file", () => {
  it("imports nothing and names no browser global", () => {
    const source = readFileSync(join(import.meta.dirname, "../src/patterns/math.ts"), "utf8");
    const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    expect(code).not.toMatch(/\bimport\b|\brequire\b|\bfrom\s*["']/);
    expect(code).not.toMatch(/\b(react|document|window|navigator|localStorage|globalThis)\b/i);
  });
});

describe("scalars and shares", () => {
  it("clamp and share stay in range for any number", () => {
    fc.assert(
      fc.property(anyNumber, anyNumber, (a, b) => {
        for (const v of [clamp01(a), share(a, b)]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        const held = clamp(a, -3, 7);
        expect(held >= -3 && held <= 7).toBe(true);
      }),
    );
  });

  it("follow their stated rules at the edges", () => {
    expect([Number.NaN, -1, -0, 0.4, 1, 3, Number.POSITIVE_INFINITY].map(clamp01)).toEqual([0, 0, 0, 0.4, 1, 1, 1]);
    expect(clamp(5, 10, 0)).toBe(10);
    expect(clamp(20, 10, 0)).toBe(10);
    expect([share(1, 4), share(5, 4), share(-1, 4), share(1, 0), share(1, Number.POSITIVE_INFINITY)]).toEqual([
      0.25, 1, 0, 0, 0,
    ]);
    expect([0, 0.5, 1, Number.NaN, Number.POSITIVE_INFINITY].map(insideShare)).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
  });
});

describe("scales", () => {
  it("linearScale is held in 0..px and never decreases", () => {
    fc.assert(
      fc.property(anyNumber, anyNumber, anyNumber, anyNumber, (max, length, a, b) => {
        const y = linearScale(max, length);
        const [low, high] = a <= b ? [y(a), y(b)] : [y(b), y(a)];
        const top = Number.isFinite(length) ? Math.max(0, length) : 1e300;
        for (const v of [low, high]) expect(v >= 0 && v <= top).toBe(true);
        if (!Number.isNaN(a) && !Number.isNaN(b)) expect(low).toBeLessThanOrEqual(high);
      }),
    );
    expect([0, 25, 50, 100, 200, -5].map(linearScale(100, 40))).toEqual([0, 10, 20, 40, 40, 0]);
  });

  it("niceScale reaches every finite target with whole, even, bounded steps from 0", () => {
    const targets = fc.oneof(
      fc.double({ min: 0, minExcluded: true, noNaN: true, noDefaultInfinity: true }),
      px(1e6, 1e-6),
      // Sums of cents carry the float drift that used to drop the top tick.
      fc
        .array(fc.integer({ min: 1, max: 5000 }), { minLength: 1, maxLength: 20 })
        .map((c) => sum(c.map((v) => v / 100))),
    );
    fc.assert(
      fc.property(targets, fc.integer({ min: 1, max: 12 }), (target, count) => {
        const { max, step, ticks } = niceScale(target, count);
        expect(ticks[0]).toBe(0);
        expect(ticks.at(-1)).toBe(max);
        expect(max).toBeGreaterThanOrEqual(target);
        expect(ticks.length - 1).toBeLessThanOrEqual(count);
        expect(ticks.length).toBeGreaterThan(1);
        for (const [k, tick] of ticks.entries()) {
          expect(Number.isFinite(tick)).toBe(true);
          expect(Math.abs(tick / step - k)).toBeLessThanOrEqual(1e-6);
        }
        // No step of the axis is empty: the target is in the last one.
        expect(max - target).toBeLessThanOrEqual(step * (1 + 1e-6));
      }),
      { numRuns: 1000 },
    );
  });

  it("niceScale gives plain decimals, and an axis to 10 for no target", () => {
    expect(niceScale(0.3)).toEqual({ max: 0.3, step: 0.05, ticks: [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3] });
    expect(niceScale(0.6).ticks).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6]);
    expect(niceScale(100)).toEqual({ max: 100, step: 20, ticks: [0, 20, 40, 60, 80, 100] });
    expect(niceScale(1234).max).toBe(1250);
    for (const none of [0, -4, Number.NaN, Number.POSITIVE_INFINITY]) expect(niceScale(none).max).toBe(10);
    expect(niceScale(100, Number.NaN)).toEqual(niceScale(100));
    expect(niceScale(100, 0).ticks).toEqual([0, 100]);
  });

  it("seriesPeak is the largest finite positive amount of every series", () => {
    expect(seriesPeak([])).toBe(0);
    expect(seriesPeak([{ values: [-3, Number.NaN] }, { values: [] }])).toBe(0);
    expect(seriesPeak([{ values: [1, 9, Number.POSITIVE_INFINITY] }, { values: [4] }])).toBe(9);
  });
});

describe("bug family 2: total finite monotone paths", () => {
  const points = fc.array(fc.tuple(anyNumber, anyNumber), { maxLength: 12 });
  /** Points in increasing x, plateaus and near-equal neighbours included, as a chart gives them. */
  const series = fc
    .array(fc.tuple(px(40), fc.oneof(px(300, -300), fc.constantFrom(0, 50, 50.0000001))), {
      minLength: 2,
      maxLength: 20,
    })
    .map((steps) => {
      let x = 0;
      return steps.map(([dx, y]) => {
        x += dx;
        return [x, y] as const;
      });
    });

  it("no path holds NaN, Infinity, -0.0 or an exponent, for any input", () => {
    fc.assert(
      fc.property(points, anyNumber, anyNumber, anyNumber, anyNumber, anyNumber, (pts, x, y, w, h, r) => {
        for (const d of [monotonePath(pts), barPath(x, y, w, h, r), pt(x, y)]) expect(d).not.toMatch(BAD_TEXT);
        for (const { points: at } of commands(monotonePath(pts) + barPath(x, y, w, h, r))) {
          for (const pair of at) expect(pair.every(Number.isFinite) && pair.length === 2).toBe(true);
        }
      }),
      { numRuns: 2000 },
    );
    expect(pt(-0.04, -0)).toBe("0.0,0.0");
    expect(pt(12.34, -4.56)).toBe("12.3,-4.6");
  });

  it("monotonePath passes through every point and never leaves the band between two neighbours", () => {
    fc.assert(
      fc.property(fc.oneof(series, points), (pts) => {
        const finite = pts.filter((p) => p.every(Number.isFinite));
        const [start, ...pieces] = commands(monotonePath(pts));
        if (finite.length === 0) {
          expect(start).toBeUndefined();
          return;
        }
        expect(start!.name).toBe("M");
        expect(pieces).toHaveLength(Math.max(1, finite.length - 1));
        let from = start!.points[0]!;
        for (const [i, piece] of pieces.entries()) {
          const to = piece.points.at(-1)!;
          expect(pt(...to)).toBe(pt(...finite[Math.min(i + 1, finite.length - 1)]!));
          for (const [axis, held] of [0, 1].flatMap((a) => piece.points.map((p) => [a, p[a]!] as const))) {
            expect(held).toBeGreaterThanOrEqual(Math.min(from[axis]!, to[axis]!));
            expect(held).toBeLessThanOrEqual(Math.max(from[axis]!, to[axis]!));
          }
          from = to;
        }
      }),
      { numRuns: 1000 },
    );
  });

  it("monotonePath draws one point, a plateau, a repeated x and a gap in the data", () => {
    expect(monotonePath([])).toBe("");
    expect(monotonePath([[Number.NaN, 1]])).toBe("");
    expect(monotonePath([[3, 4]])).toBe("M3.0,4.0L3.0,4.0");
    // Flat stays flat, and the curve arrives flat at the plateau.
    expect(
      monotonePath([
        [0, 9],
        [3, 6],
        [6, 6],
      ]),
    ).toBe("M0.0,9.0C1.0,8.0 2.0,6.0 3.0,6.0C4.0,6.0 5.0,6.0 6.0,6.0");
    // A clock set back is a straight line; the curves on either side keep their own slope.
    expect(
      monotonePath([
        [0, 0],
        [3, 3],
        [2, 5],
        [5, 8],
      ]),
    ).toBe("M0.0,0.0C1.0,1.0 2.0,2.0 3.0,3.0L2.0,5.0C3.0,6.0 4.0,7.0 5.0,8.0");
    // A point that is not a number is skipped, not drawn at 0.
    expect(
      monotonePath([
        [0, 0],
        [1, Number.NaN],
        [3, 3],
      ]),
    ).toBe("M0.0,0.0C1.0,1.0 2.0,2.0 3.0,3.0");
  });

  it("monotonePath is smooth where the data keeps its direction", () => {
    // Equal steps at slopes 1 and 2: the tangent at the middle is their mean, 1.5, on both sides.
    expect(
      monotonePath([
        [0, 0],
        [6, 6],
        [12, 18],
      ]),
    ).toBe("M0.0,0.0C2.0,2.0 4.0,3.0 6.0,6.0C8.0,9.0 10.0,14.0 12.0,18.0");
  });

  it("barPath stays inside its box, closes, and keeps the same commands at every size", () => {
    const box = fc.tuple(px(500, -500), px(500, -500), px(200, -5), px(200, -5), fc.oneof(px(300, -5), anyNumber));
    const size = (v: number) => Number(v.toFixed(1));
    fc.assert(
      fc.property(box, ([x, y, w, h, r]) => {
        const d = barPath(x, y, w, h, r);
        if (w <= 0 || h <= 0) {
          expect(d).toBe("");
          return;
        }
        const list = commands(d);
        expect(list.map((c) => c.name).join("")).toBe("MLQLQLZ");
        const all = list.flatMap((c) => c.points);
        for (const [cx, cy] of all) {
          expect(cx >= size(x) && cx <= size(x + w)).toBe(true);
          expect(cy >= size(y) && cy <= size(y + h)).toBe(true);
        }
        // Left to right along the top: no radius turns the arcs into horns.
        const xs = all.map(([cx]) => cx);
        expect(xs).toEqual([...xs].sort((a, b) => a - b));
      }),
      { numRuns: 1000 },
    );
    expect(barPath(0, 0, 10, 20, 3)).toBe("M0.0,20.0L0.0,3.0Q0.0,0.0 3.0,0.0L7.0,0.0Q10.0,0.0 10.0,3.0L10.0,20.0Z");
    // More radius than bar: half the width, or the height.
    expect(barPath(0, 0, 10, 20, 99)).toBe(barPath(0, 0, 10, 20, 5));
    expect(barPath(0, 0, 10, 2, 99)).toBe(barPath(0, 0, 10, 2, 2));
  });
});

describe("bug family 3: order kept, bounds and sums exact", () => {
  const amounts = fc.oneof(px(1e6, -10), px(5, -1), fc.constantFrom(0, 1, 1, Number.NaN, Number.POSITIVE_INFINITY));
  const columns = fc.array(fc.array(amounts, { maxLength: 6 }), { maxLength: 8 });
  const drawn = (v: number) => (Number.isFinite(v) ? Math.max(0, v) : 0);

  it("stackedColumnHeights: parts add up, empties draw nothing, floors hold, larger is never shorter", () => {
    fc.assert(
      fc.property(columns, amounts, px(400), px(6), px(6), (cols, peak, plotH, minBarPx, minSegmentPx) => {
        const out = stackedColumnHeights(cols, peak, plotH, { minBarPx, minSegmentPx });
        expect(out).toHaveLength(cols.length);
        for (const [i, { height, segments }] of out.entries()) {
          const values = cols[i]!.map(drawn);
          const positive = values.filter((v) => v > 0).length;
          expect(height >= 0 && height <= plotH).toBe(true);
          expect(segments).toHaveLength(values.length);
          expect(Math.abs(sum(segments) - height)).toBeLessThanOrEqual(EPS);
          if (positive > 0) expect(height).toBeGreaterThanOrEqual(Math.min(plotH, minBarPx));
          else expect(height).toBe(0);
          for (const [j, v] of values.entries()) {
            const part = segments[j]!;
            if (v === 0) expect(part).toBe(0);
            else if (height >= positive * minSegmentPx) expect(part).toBeGreaterThanOrEqual(minSegmentPx - EPS);
            else expect(Math.abs(part - height / positive)).toBeLessThanOrEqual(EPS);
            for (const [k, other] of values.entries()) {
              if (v <= other) expect(part).toBeLessThanOrEqual(segments[k]! + EPS);
            }
          }
          for (const [k, other] of out.entries()) {
            if (sum(values) <= sum(cols[k]!.map(drawn))) expect(height).toBeLessThanOrEqual(other.height + EPS);
          }
        }
      }),
      { numRuns: 1000 },
    );
  });

  it("stackedColumnHeights and positiveBarHeights are total", () => {
    const wild = fc.array(anyNumber, { maxLength: 5 });
    fc.assert(
      fc.property(fc.array(wild, { maxLength: 4 }), anyNumber, anyNumber, anyNumber, (cols, peak, plotH, min) => {
        const stacks = stackedColumnHeights(cols, peak, plotH, { minBarPx: min, minSegmentPx: min });
        const bars = cols.flatMap((col) => positiveBarHeights(col, peak, plotH, min));
        for (const v of [...bars, ...stacks.flatMap((s) => [s.height, ...s.segments])]) {
          expect(Number.isFinite(v) && v >= 0).toBe(true);
        }
      }),
    );
  });

  it("divides a covered and an overage part as the Included panel does", () => {
    const parts = (covered: number, overage: number, peak = 100) =>
      stackedColumnHeights([[covered, overage]], peak, 100, { minBarPx: 2, minSegmentPx: 3 })[0]!;
    expect(parts(60, 40)).toEqual({ height: 100, segments: [60, 40] });
    // The small part gets its floor, taken off the large one.
    expect(parts(99.9, 0.1)).toEqual({ height: 100, segments: [97, 3] });
    // No phantom part for a zero.
    expect(parts(50, 0)).toEqual({ height: 50, segments: [50, 0] });
    expect(parts(0, 0)).toEqual({ height: 0, segments: [0, 0] });
    // A bar too short for both floors splits evenly.
    expect(parts(3.9, 0.1)).toEqual({ height: 4, segments: [2, 2] });
    // A column over the peak sets the scale instead of being cut off.
    expect(stackedColumnHeights([[200], [100]], 100, 80).map((c) => c.height)).toEqual([80, 40]);
  });

  it("positiveBarHeights: a floor for a positive amount, nothing for the rest", () => {
    expect(positiveBarHeights([100, 50, 0.1, 0, -20, Number.NaN], 0, 40, 1)).toEqual([40, 20, 1, 0, 0, 0]);
    expect(positiveBarHeights([0.1, 100], 0, 40)[0]).toBe(2);
    expect(positiveBarHeights([50], 200, 40)).toEqual([10]);
    expect(positiveBarHeights([], 10, 40)).toEqual([]);
  });

  it("spreadLabels keeps rank and bounds, and the gap whenever it fits", () => {
    const ys = fc.array(fc.oneof(px(400, -100), fc.constantFrom(50, 50, 1e12), anyNumber), { maxLength: 10 });
    fc.assert(
      fc.property(ys, px(40), px(100, -50), px(300), (at, gap, top, room) => {
        const bottom = top + room;
        const out = spreadLabels(at, gap, top, bottom);
        expect(out).toHaveLength(at.length);
        for (const y of out) expect(y >= top && y <= bottom).toBe(true);
        for (const [i, a] of at.entries()) {
          for (const [j, b] of at.entries()) {
            if (a < b || (a === b && i < j)) expect(out[i]!).toBeLessThanOrEqual(out[j]!);
          }
        }
        const step = Math.min(gap, room / Math.max(1, at.length - 1));
        const sorted = [...out].sort((a, b) => a - b);
        for (let k = 1; k < sorted.length; k++) {
          expect(sorted[k]! - sorted[k - 1]!).toBeGreaterThanOrEqual(step - EPS);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it("spreadLabels moves nothing that already fits, and is total", () => {
    expect(spreadLabels([80, 10, 40], 14, 0, 100)).toEqual([80, 10, 40]);
    expect(spreadLabels([50, 50], 14, 0, 100)).toEqual([50, 64]);
    expect(spreadLabels([98, 99, 20], 10, 0, 100)).toEqual([90, 100, 20]);
    // Past the same edge, the lower one stays the lower one.
    expect(spreadLabels([600, 500], 10, 0, 100)).toEqual([100, 90]);
    expect(spreadLabels([1, 2, 3], 80, 0, 100)).toEqual([0, 50, 100]);
    fc.assert(
      fc.property(fc.array(anyNumber, { maxLength: 6 }), anyNumber, anyNumber, anyNumber, (ys, gap, top, bottom) => {
        for (const y of spreadLabels(ys, gap, top, bottom)) expect(Number.isFinite(y)).toBe(true);
      }),
    );
  });

  it("thresholdLines: lines keep their gaps, labels never touch, leave the drawing or sit between tight lines", () => {
    const shares = fc.array(fc.oneof(px(1.2, -0.1), fc.constantFrom(0.5, 0.8, 0.9, Number.NaN)), { maxLength: 8 });
    const INK = 6;
    fc.assert(
      fc.property(shares, px(30), px(300, 20), px(20), (list, yCap, plotH, top) => {
        const floor = yCap + plotH;
        const lines = thresholdLines(list, (s) => floor - s * plotH, yCap, floor, { top });
        let line = yCap;
        let ink = Number.NEGATIVE_INFINITY;
        for (const [i, { share: s, y, placement }] of lines.entries()) {
          expect(list).toContain(s);
          expect(y - line).toBeGreaterThanOrEqual(5);
          expect(floor - y).toBeGreaterThanOrEqual(5);
          if (placement === "over") expect(y - line).toBeGreaterThanOrEqual(12);
          if (placement === "under") expect((lines[i + 1]?.y ?? floor) - y).toBeGreaterThanOrEqual(12);
          line = y;
          if (placement === null) continue;
          const start = { over: y - 2.5 - INK, under: y + 2.5, on: y - INK / 2 }[placement];
          expect(start).toBeGreaterThanOrEqual(Math.max(top, ink + 1.75) - EPS);
          expect(start + INK).toBeLessThanOrEqual(floor);
          ink = start + INK;
        }
      }),
      { numRuns: 1000 },
    );
  });

  it("thresholdLines: the place of each label, and an omitted one that blocks no other", () => {
    const at = (ys: Record<string, number>, yCap = 0, floor = 100) =>
      thresholdLines(Object.keys(ys).map(Number), (s) => ys[s]!, yCap, floor).map((l) => [l.y, l.placement]);
    expect(at({ 0.8: 30, 0.5: 60 })).toEqual([
      [30, "over"],
      [60, "over"],
    ]);
    // Close to the cap line: under. Close on both sides: on the line.
    expect(at({ 0.9: 8 })).toEqual([[8, "under"]]);
    expect(at({ 0.9: 8, 0.8: 16 })).toEqual([
      [8, "on"],
      [16, "under"],
    ]);
    // The second line has no clear place. The third still gets its own, which a label drawn on the second would touch.
    expect(at({ 0.9: 6, 0.8: 12, 0.7: 18, 0.6: 24 })).toEqual([
      [6, "on"],
      [12, null],
      [18, "on"],
      [24, "under"],
    ]);
    // Over the line would leave the drawing.
    expect(at({ 0.9: 5 }, -20)).toEqual([[5, "under"]]);
    // Too close to the line above, the cap or the floor: left out.
    expect(at({ 0.9: 3, 0.8: 40, 0.7: 43, 0.1: 97 }).map(([y]) => y)).toEqual([40]);
  });

  it("commonShares and unionShares hold each share once, within the tolerance", () => {
    const lists = [
      [0.5, 0.8, 0.8],
      [0.8 + 1e-7, 0.9, 0.5],
    ];
    expect(commonShares(lists)).toEqual([0.5, 0.8]);
    expect(unionShares(lists)).toEqual([0.5, 0.8, 0.9]);
    expect(commonShares([...lists, []])).toEqual([]);
    expect([commonShares([]), unionShares([]), unionShares([[Number.NaN]])]).toEqual([[], [], []]);
    expect(unionShares([[0.5, 0.55]], 0.1)).toEqual([0.5]);
    expect(commonShares([[0.5], [0.55]], 0.1)).toEqual([0.5]);
  });

  it("thresholdMarks keeps each share next to its place", () => {
    expect(thresholdMarks([0.5, 0, 1, 1.4, Number.NaN, 0.8], 50)).toEqual([
      { share: 0.5, at: 25 },
      { share: 0.8, at: 40 },
    ]);
    expect(thresholdMarks([0.5], Number.NaN)).toEqual([{ share: 0.5, at: 0 }]);
  });
});

describe("bug family 4: identity and meter geometry", () => {
  const ids = fc.array(fc.constantFrom("a", "b", "a-1", "a-2", "settled"), { maxLength: 8 });

  it("semanticKeys are unique, and a key depends on nothing after it", () => {
    fc.assert(
      fc.property(ids, (list) => {
        const keys = semanticKeys("fill", list);
        expect(new Set(keys).size).toBe(list.length);
        for (let n = 0; n <= list.length; n++) expect(semanticKeys("fill", list.slice(0, n))).toEqual(keys.slice(0, n));
      }),
    );
    expect(semanticKeys("div", ["warn", "warn", "over", "warn"])).toEqual([
      "div-warn",
      "div-warn-1",
      "div-over",
      "div-warn-2",
    ]);
  });

  const segment = fc.record(
    { id: fc.constantFrom("a", "b", "c"), x0: fc.oneof(px(1), anyNumber), x1: fc.oneof(px(1), anyNumber) },
    { requiredKeys: ["id", "x1"] },
  ) as fc.Arbitrary<MeterSegmentInput>;

  it("any segments: inside the track, in order, never over each other, each visible one at its floor", () => {
    fc.assert(
      fc.property(fc.array(segment, { maxLength: 8 }), px(1200, 80), px(6), (list, trackPx, minPx) => {
        const out = resolveMeterSegments("s", list, { trackPx, minPx });
        expect(out.map((s) => s.key)).toEqual(
          semanticKeys(
            "s",
            list.map((s) => s.id),
          ),
        );
        const visible = out.filter((s) => s.x1 > s.x0);
        const least = Math.min(minPx / trackPx, 1 / Math.max(1, visible.length));
        let end = 0;
        for (const s of out) {
          expect(s.x0).toBeGreaterThanOrEqual(end);
          expect(s.x1).toBeGreaterThanOrEqual(s.x0);
          expect(s.x1).toBeLessThanOrEqual(1);
          end = s.x1;
        }
        for (const s of visible) expect(s.x1 - s.x0).toBeGreaterThanOrEqual(least - EPS);
      }),
      { numRuns: 2000 },
    );
  });

  it("a lone fill from the left edge never narrows as its amount grows, across the old 1% step too", () => {
    const amountOf = fc.oneof(px(1, 1e-6), px(0.02, 0.005));
    fc.assert(
      fc.property(px(1200, 80), px(6), amountOf, amountOf, (trackPx, minPx, a, b) => {
        const width = (x1: number) => {
          const [only] = resolveMeterSegments("s", [{ id: "a", x1 }], { trackPx, minPx });
          expect(only).toMatchObject({ x0: 0, edge: "only" });
          return only!.x1;
        };
        const [small, large] = a <= b ? [a, b] : [b, a];
        expect(width(small)).toBeLessThanOrEqual(width(large));
        expect(width(large)).toBe(Math.max(large, Math.min(1, minPx / trackPx)));
      }),
      { numRuns: 1000 },
    );
  });

  it("touching segments share one exact seam, through float drift either way", () => {
    const cuts = fc.uniqueArray(fc.integer({ min: 1, max: 99 }), { minLength: 2, maxLength: 6 });
    fc.assert(
      fc.property(cuts, px(9e-5, -9e-5), fc.boolean(), (list, drift, floors) => {
        const ends = list.sort((a, b) => a - b).map((c) => c / 100);
        const input = ends.map((x1, i) => ({ id: "s", x0: i === 0 ? 0 : ends[i - 1]! + drift, x1 }));
        const out = resolveMeterSegments("s", input, floors ? { trackPx: 100, minPx: 3 } : {});
        for (let i = 1; i < out.length; i++) expect(out[i]!.x0).toBe(out[i - 1]!.x1);
        const edges: FillEdge[] = out.map((_, i) => (i === 0 ? "start" : i === out.length - 1 ? "end" : "mid"));
        expect(out.map((s) => s.edge)).toEqual(edges);
        // The run ends where its data does: floors are taken from its own larger parts.
        const room = ends.at(-1)! >= out.length * 0.03;
        if (!floors || room) expect(out.at(-1)!.x1).toBe(ends.at(-1));
      }),
      { numRuns: 1000 },
    );
  });

  it("gaps past the tolerance split runs, and an omitted start continues the last segment", () => {
    const edges = (...list: MeterSegmentInput[]) =>
      resolveMeterSegments("s", list).map((s) => [s.x0, s.x1, s.edge] as const);
    expect(edges({ id: "a", x1: 0.3 }, { id: "b", x1: 0.5 })).toEqual([
      [0, 0.3, "start"],
      [0.3, 0.5, "end"],
    ]);
    expect(edges({ id: "a", x1: 0.3 }, { id: "b", x0: 0.3002, x1: 0.5 })).toEqual([
      [0, 0.3, "only"],
      [0.3002, 0.5, "only"],
    ]);
    const wide = resolveMeterSegments(
      "s",
      [
        { id: "a", x1: 0.3 },
        { id: "b", x0: 0.32, x1: 0.5 },
      ],
      { joinEps: 0.05 },
    );
    expect(wide[1]!.x0).toBe(0.3);
  });

  it("an empty segment keeps its key, takes no width and rounds no cap of its neighbours", () => {
    const out = resolveMeterSegments(
      "s",
      [
        { id: "a", x1: 0.3, tone: "ok" },
        { id: "a", x1: 0.3, tone: "warn" },
        { id: "a", x1: 0.6, tone: "danger" },
      ],
      { trackPx: 100 },
    );
    expect(out.map(({ key, x0, x1, edge, tone }) => [key, x0, x1, edge, tone])).toEqual([
      ["s-a", 0, 0.3, "start", "ok"],
      ["s-a-1", 0.3, 0.3, "mid", "warn"],
      ["s-a-2", 0.3, 0.6, "end", "danger"],
    ]);
    // Float noise is empty, not a 3px fill.
    expect(resolveMeterSegments("s", [{ id: "a", x0: 0.3, x1: 0.1 + 0.2 }], { trackPx: 100 })[0]).toMatchObject({
      x0: 0.3,
      x1: 0.3,
    });
  });

  it("a small fill at the end of the track grows back from it", () => {
    const [only] = resolveMeterSegments("s", [{ id: "a", x0: 0.999, x1: 1 }], { trackPx: 100, minPx: 3 });
    expect(only!.x0).toBeCloseTo(0.97, 12);
    expect(only!.x1).toBe(1);
    // The default floor is 3px, and only with a track width.
    expect(resolveMeterSegments("s", [{ id: "a", x1: 0.001 }], { trackPx: 100 })[0]!.x1).toBe(0.03);
    expect(resolveMeterSegments("s", [{ id: "a", x1: 0.001 }])[0]!.x1).toBe(0.001);
  });

  it("joins edges when minPx expansion brings separated runs into contact, keeping true gaps separate", () => {
    const touching = resolveMeterSegments(
      "s",
      [
        { id: "a", x0: 0, x1: 0.01 },
        { id: "b", x0: 0.02, x1: 0.2 },
      ],
      { trackPx: 100, minPx: 3 },
    );
    expect(touching[0]!.x1).toBe(touching[1]!.x0);
    expect(touching.map((s) => s.edge)).toEqual(["start", "end"]);

    const separated = resolveMeterSegments(
      "s",
      [
        { id: "a", x0: 0, x1: 0.01 },
        { id: "b", x0: 0.1, x1: 0.2 },
      ],
      { trackPx: 100, minPx: 3 },
    );
    expect(separated[0]!.x1).toBeLessThan(separated[1]!.x0);
    expect(separated.map((s) => s.edge)).toEqual(["only", "only"]);
  });
});

describe("legend", () => {
  const all = ["a", "b", "c"];
  const hiddenSets = fc.subarray([...all, "gone"]).map((list) => new Set(list));

  it("toggle undoes itself, solo shows one and then all, and other ids keep their state", () => {
    fc.assert(
      fc.property(hiddenSets, fc.constantFrom(...all), (hidden, id) => {
        const before = new Set(hidden);
        const once = toggleLegendSeries(all, hidden, id, "toggle");
        expect(once.has(id)).toBe(!hidden.has(id));
        expect(toggleLegendSeries(all, once, id, "toggle")).toEqual(hidden);
        const alone = all.every((other) => hidden.has(other) === (other !== id));
        const solo = toggleLegendSeries(all, hidden, id, "solo");
        expect(all.filter((other) => !solo.has(other))).toEqual(alone ? all : [id]);
        expect(solo.has("gone")).toBe(hidden.has("gone"));
        // The set passed in is the caller's state: never changed, never handed back.
        expect(hidden).toEqual(before);
        expect(once).not.toBe(hidden);
      }),
    );
    expect(toggleLegendSeries(all, new Set(["a"]), "nope", "solo")).toEqual(new Set(["a"]));
  });
});

describe("bug family 6: contiguous hits and keys", () => {
  const layout = fc.record({
    count: fc.integer({ min: 1, max: 120 }),
    width: px(1200, 0.5),
    gap: px(12),
    dividerGap: px(12),
    dividers: fc.array(fc.integer({ min: -1, max: 130 }), { maxLength: 6 }),
  });

  it("columnBandLayout: hits meet exactly and cover the plot, equal bars inside them", () => {
    fc.assert(
      fc.property(layout, ({ count, width, gap, dividerGap, dividers }) => {
        const bands = columnBandLayout(count, width, { gap, dividerGap, dividerBefore: new Set(dividers) });
        expect(bands.map((b) => b.index)).toEqual(Array.from({ length: count }, (_, i) => i));
        expect(bands[0]!.hitX0).toBe(0);
        expect(bands[0]!.x).toBe(0);
        expect(bands.at(-1)!.hitX1).toBe(width);
        expect(Math.abs(bands.at(-1)!.x + bands[0]!.width - width)).toBeLessThanOrEqual(EPS);
        for (const [i, band] of bands.entries()) {
          if (i > 0) expect(band.hitX0).toBe(bands[i - 1]!.hitX1);
          expect(band.width).toBe(bands[0]!.width);
          expect(band.width).toBeGreaterThanOrEqual(Math.min(1, width / count / 2) - EPS);
          expect(band.x).toBeGreaterThanOrEqual(band.hitX0 - EPS);
          expect(band.x + band.width).toBeLessThanOrEqual(band.hitX1 + EPS);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it("hitIndexAtX: every x of the plot has one column, rising from the first to the last", () => {
    fc.assert(
      fc.property(layout, fc.array(px(1), { minLength: 1, maxLength: 30 }), ({ count, width, gap }, fractions) => {
        const bands = columnBandLayout(count, width, { gap });
        const hits = [0, ...fractions.sort((a, b) => a - b).map((f) => f * width), width].map((x) => {
          const i = hitIndexAtX(bands, x);
          expect(i).not.toBeNull();
          expect(x >= bands[i!]!.hitX0 && x <= bands[i!]!.hitX1).toBe(true);
          return i!;
        });
        expect(hits[0]).toBe(0);
        expect(hits.at(-1)).toBe(count - 1);
        expect(hits).toEqual([...hits].sort((a, b) => a - b));
        for (const { index, x, width: w } of bands) expect(hitIndexAtX(bands, x + w / 2)).toBe(index);
        for (const outside of [-0.01, width + 0.01, Number.NaN]) expect(hitIndexAtX(bands, outside)).toBeNull();
      }),
    );
    expect(hitIndexAtX([], 0)).toBeNull();
  });

  it("columnBandLayout: the asked gaps when they fit, a wider one before a divider, never before the first", () => {
    const at = columnBandLayout(3, 34, { gap: 2, dividerBefore: new Set([0, 2]), dividerGap: 6 });
    expect(at).toEqual([
      { index: 0, x: 0, width: 8, hitX0: 0, hitX1: 9 },
      { index: 1, x: 10, width: 8, hitX0: 9, hitX1: 22 },
      { index: 2, x: 26, width: 8, hitX0: 22, hitX1: 34 },
    ]);
    expect(columnBandLayout(2, 22).map((b) => b.x)).toEqual([0, 12]);
    // A hidden pane measures 0: the columns stay, with no width.
    expect(columnBandLayout(2, 0).map((b) => [b.width, b.hitX1])).toEqual([
      [0, 0],
      [0, 0],
    ]);
    for (const none of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) expect(columnBandLayout(none, 100)).toEqual([]);
  });

  it("anchors: a full-height slice over the band, scaled to the screen, and finite for any input", () => {
    const surface = { x: 100, y: 50, width: 600, height: 40 };
    expect(bandAnchorRect(surface, { x: 30, width: 10 }, 300)).toEqual({ x: 160, y: 50, width: 20, height: 40 });
    expect(bandAnchorRect(surface, { x: 30, width: 10 }, 0)).toEqual({ x: 130, y: 50, width: 10, height: 40 });
    const point = { x: 30, y: 8 };
    const size = { width: 300, height: 80 };
    expect(pointAnchorRect(surface, point, size)).toEqual({ x: 160, y: 50, width: 0, height: 40 });
    expect(pointAnchorRect(surface, point, size, "point")).toEqual({ x: 160, y: 54, width: 0, height: 0 });
    const rect = fc.record({ x: anyNumber, y: anyNumber, width: anyNumber, height: anyNumber });
    fc.assert(
      fc.property(rect, rect, fc.constantFrom("slice" as const, "point" as const), (at, inner, mode) => {
        for (const r of [bandAnchorRect(at, inner, inner.height), pointAnchorRect(at, inner, inner, mode)]) {
          expect(Object.values(r).every(Number.isFinite)).toBe(true);
          expect(r.width >= 0 && r.height >= 0).toBe(true);
        }
      }),
    );
  });

  it("scrubIndex answers its own keys and leaves every other one, Tab first, to the page", () => {
    const NAV = ["ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"];
    const counts = fc.integer({ min: 1, max: 100 });
    fc.assert(
      fc.property(counts, fc.option(fc.nat(120)), px(20, -2), fc.string(), (count, current, page, other) => {
        for (const key of NAV) {
          const result = scrubIndex(key, current, count, page);
          expect(result?.action).toBe("move");
          if (result?.action === "move") {
            expect(Number.isInteger(result.index) && result.index >= 0 && result.index < count).toBe(true);
          }
        }
        for (const key of ["Tab", "Enter", " ", "ArrowUp", "ArrowDown", other].filter((k) => !NAV.includes(k))) {
          if (key !== "Escape") expect(scrubIndex(key, current, count, page)).toBeNull();
        }
        for (const key of [...NAV, "Escape", "Tab"]) expect(scrubIndex(key, current, 0)).toBeNull();
      }),
    );
  });

  it("scrubIndex: steps, held ends, the way in and the way out", () => {
    const go = (key: string, current: number | null, page?: number) => {
      const result = scrubIndex(key, current, 30, page);
      return result?.action === "move" ? result.index : result;
    };
    expect([go("ArrowLeft", 10), go("ArrowRight", 10), go("PageUp", 10), go("PageDown", 10)]).toEqual([9, 11, 3, 17]);
    expect([go("PageDown", 10, 5), go("Home", 10), go("End", 10)]).toEqual([15, 0, 29]);
    // Held at an end it is still a move: the caller prevents the page's own scroll.
    expect([go("ArrowLeft", 0), go("PageUp", 2), go("ArrowRight", 29), go("PageDown", 28)]).toEqual([0, 0, 29, 29]);
    expect([go("ArrowRight", null), go("PageDown", null), go("ArrowLeft", null), go("PageUp", null)]).toEqual([
      0, 0, 29, 29,
    ]);
    expect(go("Escape", 4)).toEqual({ action: "clear" });
    expect([go("Escape", null), go("Tab", 4)]).toEqual([null, null]);
  });
});
