/**
 * Geometry for bars, meters, sparkbars and small charts: numbers in, pixels, shares and SVG path strings out.
 *
 * This file has no dependencies and touches no browser API, so it runs the same in a server, a test or a page. Amounts are
 * plain numbers for drawing only: a caller that keeps money as decimal strings converts at its own edge, and never prints
 * a figure that comes out of here.
 *
 * One rule for bad input: every function is total. Not-a-number and infinite amounts count as nothing, coordinates are
 * held inside a finite range, and no path string ever holds `NaN`, `Infinity` or `-0.0`.
 */

/** No drawing is wider than this, px. It keeps every difference finite and every coordinate free of an exponent. */
const COORD_LIMIT = 1e9;
/** The largest amount told apart from its neighbours: a column of them still adds up to a finite number. */
const AMOUNT_LIMIT = 1e300;

/** A coordinate held inside the drawable range, 0 for NaN. */
const coord = (v: number): number => (Number.isNaN(v) ? 0 : clamp(v, -COORD_LIMIT, COORD_LIMIT));

/** A drawable amount: finite and positive, or 0. */
const amount = (v: number): number => (Number.isFinite(v) && v > 0 ? Math.min(v, AMOUNT_LIMIT) : 0);

/** A coordinate to one decimal, never `-0.0`. */
function num(v: number): string {
  const text = coord(v).toFixed(1);
  return text === "-0.0" ? "0.0" : text;
}

// ---------- scalars and shares ----------

/** `v` held in `[min, max]`. NaN gives `min`, and so does a range whose `max` is below its `min`. */
export function clamp(v: number, min: number, max: number): number {
  return v > min ? Math.min(v, Math.max(min, max)) : min;
}

/** A share held in 0 to 1. NaN gives 0. */
export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/** Whether a mark at this share has a place inside its bar: finite, past the start and short of the end. */
export function insideShare(s: number): boolean {
  return Number.isFinite(s) && s > 0 && s < 1;
}

/** `part / whole` held in 0 to 1. 0 when either is not a finite positive number. */
export function share(part: number, whole: number): number {
  return amount(part) > 0 && amount(whole) > 0 ? clamp01(part / whole) : 0;
}

/** A point of an SVG path, px to one decimal: `"12.3,4.5"`. */
export function pt(x: number, y: number): string {
  return `${num(x)},${num(y)}`;
}

// ---------- scales ----------

/** A linear scale from 0…`max` onto 0…`px`, held at both ends. Everything maps to 0 when `max` or `px` is not positive. */
export function linearScale(max: number, px: number): (v: number) => number {
  const length = amount(px);
  if (length === 0 || amount(max) === 0) return () => 0;
  return (v) => clamp((v / max) * length, 0, length);
}

export interface NiceScale {
  /** The axis top: the last tick, never below the target. */
  readonly max: number;
  readonly step: number;
  /** From 0 to `max`. */
  readonly ticks: readonly number[];
}

/**
 * A round axis at or above `targetMax` in at most `targetTicks` steps of 1, 2, 2.5 or 5 times a power of ten. A target
 * that is not a finite positive number gives an axis to 10.
 */
export function niceScale(targetMax: number, targetTicks = 6): NiceScale {
  const target = Number.isFinite(targetMax) && targetMax > 0 ? targetMax : 10;
  const steps = Number.isFinite(targetTicks) ? clamp(Math.floor(targetTicks), 1, 100) : 6;
  // Past these a power of ten or a step leaves the range of a number: one step, no rounding.
  if (target > 1e-300 && target < 1e300) {
    const from = Math.floor(Math.log10(target / steps)) - 1;
    for (let e = from; e < from + 9; e++) {
      // Dividing by a whole power of ten gives the nearest number to the decimal: 0.3, not 0.30000000000000004.
      const times = (n: number): number => (e < 0 ? n / 10 ** -e : n * 10 ** e);
      for (const m of [1, 2, 2.5, 5]) {
        // The tolerance keeps a target such as 0.1 + 0.2 on three steps of 0.1.
        const count = Math.ceil(target / times(m) - 1e-9);
        if (count > steps) continue;
        const max = Math.max(target, times(count * m));
        const ticks = Array.from({ length: count + 1 }, (_, k) => (k === count ? max : times(k * m)));
        return { max, step: times(m), ticks };
      }
    }
  }
  return { max: target, step: target, ticks: [0, target] };
}

/** The largest amount in any series, 0 for none. Pass every series, hidden ones too: hiding one then never rescales. */
export function seriesPeak(series: readonly { readonly values: readonly number[] }[]): number {
  let peak = 0;
  for (const { values } of series) for (const v of values) peak = Math.max(peak, amount(v));
  return peak;
}

// ---------- thresholds and labels ----------

/** Two shares this close are one threshold. */
const SAME_SHARE = 1e-6;

const holds = (list: readonly number[], s: number, eps: number): boolean => list.some((x) => Math.abs(x - s) <= eps);

/** The shares every list holds, each once, in the first list's order. None for no list. */
export function commonShares(lists: readonly (readonly number[])[], eps: number = SAME_SHARE): number[] {
  const first = lists[0] ?? [];
  return unionShares([first.filter((s) => lists.every((list) => holds(list, s, eps)))], eps);
}

/** The shares any list holds, each once, in the order they first appear. */
export function unionShares(lists: readonly (readonly number[])[], eps: number = SAME_SHARE): number[] {
  const out: number[] = [];
  for (const s of lists.flat()) if (Number.isFinite(s) && !holds(out, s, eps)) out.push(s);
  return out;
}

export interface ThresholdMark {
  /** The share as given: the mark's identity, for keys and tooltips. */
  readonly share: number;
  /** Its place, in the unit of `end`. */
  readonly at: number;
}

/** Where thresholds sit on a bar whose whole is `end` long (100 for percent). Shares outside the bar are left out. */
export function thresholdMarks(shares: readonly number[], end: number): readonly ThresholdMark[] {
  const length = amount(end);
  return shares.filter(insideShare).map((s) => ({ share: s, at: s * length }));
}

/** A label's place against its line: above it, below it, centred on it, or no room for one. */
export type LabelPlacement = "over" | "under" | "on" | null;

export interface ThresholdLine {
  readonly share: number;
  readonly y: number;
  readonly placement: LabelPlacement;
}

export interface ThresholdLineOptions {
  /** The least room between a line and the cap line, the floor or the line kept above it, px. Default 5. */
  readonly minLineGap?: number;
  /** Two lines closer than this leave no room for a label between them, px. Default 12. */
  readonly minLabelGap?: number;
  /** A label's height of ink, px. Default 6. */
  readonly labelInk?: number;
  /** The room between the ink of two labels, px. Default 1.75. */
  readonly labelClear?: number;
  /** The top edge of the drawing: no label's ink starts above it. Default 0. */
  readonly top?: number;
}

/** The room between a line and the ink of a label over or under it, px. */
const LABEL_OFFSET = 2.5;

/**
 * The threshold lines a plot has room for, top down, and where each label goes. A line too close to the cap line, the
 * floor or the line kept above it is left out. A label sits over its line, else under it, else on it: the first place that
 * is not between two tight lines and clears the label above. A line with no such place keeps its line and loses its label.
 */
export function thresholdLines(
  shares: readonly number[],
  yOf: (share: number) => number,
  yCap: number,
  floor: number,
  opts: ThresholdLineOptions = {},
): ThresholdLine[] {
  const { minLineGap = 5, minLabelGap = 12, labelInk = 6, labelClear = 1.75, top = 0 } = opts;
  const kept: { share: number; y: number }[] = [];
  for (const s of shares.filter(insideShare).sort((a, b) => b - a)) {
    const y = yOf(s);
    if (y - (kept.at(-1)?.y ?? yCap) >= minLineGap && floor - y >= minLineGap) kept.push({ share: s, y });
  }
  // Where the next label's ink may start. Only a label that is placed moves it.
  let free = top;
  return kept.map(({ share: s, y }, i) => {
    const roomOver = y - (kept[i - 1]?.y ?? yCap) >= minLabelGap;
    const roomUnder = (kept[i + 1]?.y ?? floor) - y >= minLabelGap;
    const places: { placement: LabelPlacement; ink: number }[] = [];
    if (roomOver) places.push({ placement: "over", ink: y - LABEL_OFFSET - labelInk });
    if (roomUnder) places.push({ placement: "under", ink: y + LABEL_OFFSET });
    places.push({ placement: "on", ink: y - labelInk / 2 });
    const place = places.find(({ ink }) => ink >= free && ink + labelInk <= floor);
    if (!place) return { share: s, y, placement: null };
    free = place.ink + labelInk + labelClear;
    return { share: s, y, placement: place.placement };
  });
}

/**
 * Label positions pushed apart to at least `gap`, inside `[top, bottom]`, in the order of `ys`: a label never passes
 * another. When they cannot all fit at that gap they share the room evenly. NaN goes to the top.
 */
export function spreadLabels(ys: readonly number[], gap: number, top: number, bottom: number): number[] {
  const lo = coord(top);
  const hi = Math.max(lo, coord(bottom));
  // Ranked before they are held in range, so two labels past the same edge keep their order.
  const order = ys
    .map((y, i) => ({ y: Number.isNaN(y) ? Number.NEGATIVE_INFINITY : y, i }))
    .sort((a, b) => (a.y < b.y ? -1 : a.y > b.y ? 1 : a.i - b.i));
  const step = clamp(gap, 0, (hi - lo) / Math.max(1, order.length - 1));
  const placed: number[] = [];
  for (const [k, { y }] of order.entries()) {
    placed.push(Math.max(clamp(y, lo, hi), k === 0 ? lo : placed[k - 1]! + step));
  }
  let limit = hi;
  const out: number[] = new Array(ys.length).fill(lo);
  for (let k = order.length - 1; k >= 0; k--) {
    const y = Math.max(lo, Math.min(placed[k]!, limit));
    out[order[k]!.i] = y;
    limit = y - step;
  }
  return out;
}

// ---------- paths ----------

/** Two points closer than this along x have no slope between them, px. */
const MIN_RUN = 1e-6;

/**
 * A monotone cubic path through the points: smooth, and never above or below the two points a piece joins. Points that are
 * not finite are skipped. A step that does not move right (a repeated x, a clock set back) is a straight line. One point
 * alone is a line of no length, which draws as a dot with `stroke-linecap: round`.
 */
export function monotonePath(points: readonly (readonly [number, number])[]): string {
  const at = points
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
    .map(([x, y]) => [coord(x), coord(y)] as const);
  const first = at[0];
  if (!first) return "";
  const start = `M${pt(...first)}`;
  if (at.length === 1) return `${start}L${pt(...first)}`;

  /** The slope of the piece after each point, null where it does not move right. */
  const slopes = at.slice(1).map(([x, y], i) => {
    const [x0, y0] = at[i]!;
    return x - x0 >= MIN_RUN ? (y - y0) / (x - x0) : null;
  });
  // The tangent at a point: flat at a peak, a dip or a plateau, else the mean of both slopes, at most 3 times either. That
  // limit is what keeps each control point between its two ends.
  const tangents = at.map((_, i) => {
    const before = slopes[i - 1] ?? slopes[i] ?? 0;
    const after = slopes[i] ?? before;
    if (Math.sign(before) !== Math.sign(after)) return 0;
    return Math.sign(after) * Math.min(Math.abs(before + after) / 2, 3 * Math.min(Math.abs(before), Math.abs(after)));
  });

  let d = start;
  for (const [i, slope] of slopes.entries()) {
    const [x0, y0] = at[i]!;
    const [x1, y1] = at[i + 1]!;
    if (slope === null) {
      d += `L${pt(x1, y1)}`;
      continue;
    }
    const third = (x1 - x0) / 3;
    const inside = (y: number): number => clamp(y, Math.min(y0, y1), Math.max(y0, y1));
    const c0 = pt(x0 + third, inside(y0 + tangents[i]! * third));
    const c1 = pt(x1 - third, inside(y1 - tangents[i + 1]! * third));
    d += `C${c0} ${c1} ${pt(x1, y1)}`;
  }
  return d;
}

/**
 * A bar from its top left corner: rounded at the top, square on its baseline. The radius never passes half the width or
 * the height. The commands are the same at every size, so a CSS transition of `d` runs. Empty for a bar with no area.
 */
export function barPath(x: number, y: number, w: number, h: number, r: number): string {
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return "";
  const round = clamp(r, 0, Math.min(w / 2, h));
  const right = x + w;
  const base = y + h;
  // On a full pill both arcs meet in the middle: rounding must not swap them.
  const flatStart = x + round;
  const flatEnd = Math.max(flatStart, right - round);
  return (
    `M${pt(x, base)}L${pt(x, y + round)}Q${pt(x, y)} ${pt(flatStart, y)}` +
    `L${pt(flatEnd, y)}Q${pt(right, y)} ${pt(right, y + round)}L${pt(right, base)}Z`
  );
}

// ---------- columns ----------

/**
 * `total` divided over the amounts in proportion, at least `floor` for each positive one and nothing for the rest. The
 * parts add up to `total` and keep the order of the amounts. With no room for every floor the positive ones share evenly.
 */
function allot(amounts: readonly number[], total: number, floor: number): number[] {
  const out: number[] = new Array(amounts.length).fill(0);
  const rank = amounts
    .map((v, i) => ({ v, i }))
    .filter(({ v }) => v > 0)
    .sort((a, b) => a.v - b.v);
  if (total < rank.length * floor) {
    for (const { i } of rank) out[i] = total / rank.length;
    return out;
  }
  /** What each amount and all the larger ones add up to. */
  const sums = rank.map(({ v }) => v);
  for (let k = sums.length - 2; k >= 0; k--) sums[k]! += sums[k + 1]!;
  // Smallest first: what a floor takes comes off the larger ones, and the largest takes all that is left.
  let left = total;
  for (const [k, { v, i }] of rank.entries()) {
    const part = Math.max(floor, (v / sums[k]!) * left);
    out[i] = part;
    left -= part;
  }
  return out;
}

/** A bar's height against the largest amount: at least `minPx` for a positive amount, never over the plot. */
const barHeight = (v: number, max: number, plotH: number, minPx: number): number =>
  v > 0 ? Math.min(plotH, Math.max(minPx, (v / max) * plotH)) : 0;

export interface StackedColumnAlloc {
  /** The whole column, px. */
  readonly height: number;
  /** One height per amount, in the order given, px. They add up to `height`. */
  readonly segments: readonly number[];
}

/**
 * Column heights and how each divides over its segments, px, not rounded. The scale is the larger of `peak` and the
 * tallest column, so no column is cut off. An amount that is not positive draws nothing. A positive one gets at least
 * `minSegmentPx` (default 2) where the column has the room, and a column that holds anything at least `minBarPx`
 * (default 2).
 */
export function stackedColumnHeights(
  columns: readonly (readonly number[])[],
  peak: number,
  plotH: number,
  opts: { readonly minBarPx?: number; readonly minSegmentPx?: number } = {},
): StackedColumnAlloc[] {
  const { minBarPx = 2, minSegmentPx = 2 } = opts;
  const amounts = columns.map((column) => column.map(amount));
  const totals = amounts.map((column) => column.reduce((sum, v) => sum + v, 0));
  const max = totals.reduce((a, b) => Math.max(a, b), amount(peak));
  return amounts.map((column, i) => {
    const height = barHeight(totals[i]!, max, amount(plotH), amount(minBarPx));
    return { height, segments: allot(column, height, amount(minSegmentPx)) };
  });
}

/**
 * Bar heights for one amount each, px, not rounded, on the same scale rule as `stackedColumnHeights`: at least `minPx`
 * (default 2) for a positive amount, 0 for the rest.
 */
export function positiveBarHeights(values: readonly number[], peak: number, plotH: number, minPx = 2): number[] {
  const amounts = values.map(amount);
  const max = amounts.reduce((a, b) => Math.max(a, b), amount(peak));
  return amounts.map((v) => barHeight(v, max, amount(plotH), amount(minPx)));
}

export interface ColumnBand {
  readonly index: number;
  /** The bar's left edge and width, px. */
  readonly x: number;
  readonly width: number;
  /** The stretch that answers the pointer: it meets its neighbours', and all of them together cover the plot. */
  readonly hitX0: number;
  readonly hitX1: number;
}

/**
 * Equal columns across `width`, with `gap` between them (default 2) and `dividerGap` more (default 4) before each index in
 * `dividerBefore`. Gaps shrink together before they would take the last pixel of each bar or half the width.
 */
export function columnBandLayout(
  count: number,
  width: number,
  opts: { readonly gap?: number; readonly dividerBefore?: ReadonlySet<number>; readonly dividerGap?: number } = {},
): ColumnBand[] {
  const { gap = 2, dividerBefore, dividerGap = 4 } = opts;
  const n = Math.floor(amount(count));
  const room = Math.min(amount(width), COORD_LIMIT);
  /** The gap before each column; the first has none. */
  const gaps = Array.from({ length: n }, (_, i) =>
    i === 0 ? 0 : Math.min(amount(gap) + (dividerBefore?.has(i) ? amount(dividerGap) : 0), COORD_LIMIT),
  );
  const asked = gaps.reduce((sum, g) => sum + g, 0);
  const given = Math.min(asked, Math.max(room - n, room / 2));
  const shrink = asked > 0 ? given / asked : 1;
  const bar = (room - given) / Math.max(1, n);

  let end = 0;
  let edge = 0;
  return gaps.map((asIs, index) => {
    const x = end + asIs * shrink;
    end = x + bar;
    const hitX0 = edge;
    edge = index === n - 1 ? room : end + (gaps[index + 1]! * shrink) / 2;
    return { index, x, width: bar, hitX0, hitX1: edge };
  });
}

/** The band under `x`, the right one of two on their shared edge. Null outside every band. */
export function hitIndexAtX(
  bands: readonly { readonly hitX0: number; readonly hitX1: number }[],
  x: number,
): number | null {
  const i = bands.findLastIndex((band) => band.hitX0 <= x);
  return i >= 0 && x <= bands[i]!.hitX1 ? i : null;
}

// ---------- anchors ----------

/** A rectangle in the coordinates of the page's viewport, px. */
export interface MathRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How much larger a surface is on screen than in its own layout units. 1 when either is not known. */
const zoom = (onScreen: number, inLayout: number): number =>
  amount(onScreen) > 0 && amount(inLayout) > 0 ? onScreen / inLayout : 1;

/**
 * The full-height slice of a surface over one band, for a tooltip that must not jump with the height of each bar.
 * `layoutWidth` is the width the band was laid out in, which a scaled drawing shows at another size.
 */
export function bandAnchorRect(
  surfaceRect: MathRect,
  band: { readonly x: number; readonly width: number },
  layoutWidth: number,
): MathRect {
  const k = zoom(surfaceRect.width, layoutWidth);
  return {
    x: coord(surfaceRect.x + band.x * k),
    y: coord(surfaceRect.y),
    width: coord(amount(band.width) * k),
    height: coord(amount(surfaceRect.height)),
  };
}

/**
 * The anchor of one point of a surface: by default a full-height slice of no width at its x (`"slice"`), or the point
 * itself, with no size (`"point"`).
 */
export function pointAnchorRect(
  surfaceRect: MathRect,
  point: { readonly x: number; readonly y: number },
  layoutSize: { readonly width: number; readonly height: number },
  mode: "slice" | "point" = "slice",
): MathRect {
  const x = coord(surfaceRect.x + point.x * zoom(surfaceRect.width, layoutSize.width));
  if (mode === "slice") {
    return { x, y: coord(surfaceRect.y), width: 0, height: coord(amount(surfaceRect.height)) };
  }
  const y = coord(surfaceRect.y + point.y * zoom(surfaceRect.height, layoutSize.height));
  return { x, y, width: 0, height: 0 };
}

// ---------- meter segments ----------

/**
 * A stable, unique key per id: `prefix-id`, with `-1`, `-2`… for a repeat. Only ids go in, never an amount or a tone, so a
 * live update keeps each element and its CSS transition runs.
 */
export function semanticKeys(prefix: string, ids: readonly string[]): string[] {
  const used = new Set<string>();
  return ids.map((id) => {
    let key = `${prefix}-${id}`;
    for (let n = 1; used.has(key); n++) key = `${prefix}-${id}-${n}`;
    used.add(key);
    return key;
  });
}

/** Where a segment sits in its run of touching segments, which says which of its ends are round. */
export type FillEdge = "only" | "start" | "end" | "mid";

export interface MeterSegmentInput {
  readonly id: string;
  /** Where it starts, 0 to 1. Default: where the segment before it ends, 0 for the first. */
  readonly x0?: number;
  /** Where it ends, 0 to 1. */
  readonly x1: number;
}

export interface ResolvedMeterSegment {
  readonly key: string;
  readonly id: string;
  readonly x0: number;
  readonly x1: number;
  readonly edge: FillEdge;
}

/** A width this small is float noise, not a fill. */
const NO_WIDTH = 1e-12;

/**
 * A meter's segments, given left to right, ready to draw: inside 0 to 1, never over each other, each with a stable key.
 *
 * - A start within `joinEps` (default 1e-4) of the end before it, or over it, moves onto it, so touching segments share the
 *   exact same number and draw no seam. Touching segments form a run, and `edge` rounds the ends of the run only.
 * - With `trackPx` known, a segment that holds anything is at least `minPx` wide (default 3), as a share of the track. The
 *   room comes from the rest of its run, so the run's own end moves only when the whole run is too small. Growing the
 *   amount never makes it narrower.
 * - Every segment comes back, an empty one with no width: its element stays, and it can grow with a transition.
 */
export function resolveMeterSegments<T extends MeterSegmentInput>(
  prefix: string,
  segments: readonly T[],
  opts: { readonly trackPx?: number; readonly minPx?: number; readonly joinEps?: number } = {},
): (T & ResolvedMeterSegment)[] {
  const { trackPx = 0, minPx = 3, joinEps = 1e-4 } = opts;
  const join = amount(joinEps);

  let before = 0;
  let filled = 0;
  const spans = segments.map((segment) => {
    const from = segment.x0 === undefined ? before : clamp01(segment.x0);
    const to = Math.max(from, clamp01(segment.x1));
    before = to;
    const x0 = from <= filled + join ? filled : from;
    const drawn = to - from > NO_WIDTH && to - x0 > NO_WIDTH;
    if (drawn) filled = to;
    return { x0: drawn ? x0 : from, x1: drawn ? to : from, drawn, edge: "mid" as FillEdge };
  });

  const runs: { start: number; end: number; items: typeof spans }[] = [];
  for (const span of spans) {
    if (!span.drawn) continue;
    const run = runs.at(-1);
    if (run && run.end === span.x0) {
      run.items.push(span);
      run.end = span.x1;
    } else runs.push({ start: span.x0, end: span.x1, items: [span] });
  }

  // The floor, never more than an even share, so all the floors together fit the track.
  const least = Math.min(share(minPx, trackPx), 1 / Math.max(1, spans.filter((span) => span.drawn).length));
  // A run too small for its floors grows to the right, then back from the end of the track.
  const wanted = runs.map(({ start, end }) => ({ start, end }));
  let from = 0;
  for (const run of runs) {
    run.start = Math.max(run.start, from);
    run.end = Math.max(run.end, run.start + run.items.length * least);
    from = run.end;
  }
  let limit = 1;
  for (const run of runs.toReversed()) {
    run.end = Math.min(run.end, limit);
    run.start = clamp01(Math.min(run.start, run.end - run.items.length * least));
    limit = run.start;
  }

  for (const [r, { start, end, items }] of runs.entries()) {
    const widths = items.map((span) => span.x1 - span.x0);
    const moved = start !== wanted[r]!.start || end !== wanted[r]!.end;
    if (moved || widths.some((width) => width < least)) {
      const parts = allot(widths, end - start, least);
      let x = start;
      for (const [k, span] of items.entries()) {
        span.x0 = x;
        x = k === items.length - 1 ? end : Math.min(end, x + parts[k]!);
        span.x1 = x;
      }
    }
    for (const [k, span] of items.entries()) {
      const last = k === items.length - 1;
      const touchesLeft = k > 0 || (r > 0 && runs[r - 1]!.end >= start - NO_WIDTH);
      const touchesRight = !last || (r + 1 < runs.length && end >= runs[r + 1]!.start - NO_WIDTH);
      span.edge = touchesLeft ? (touchesRight ? "mid" : "end") : touchesRight ? "start" : "only";
    }
  }

  // An empty segment waits where it would start, between its drawn neighbours.
  let left = 0;
  for (const [i, span] of spans.entries()) {
    if (!span.drawn) {
      const next = spans.find((other, j) => j > i && other.drawn);
      span.x0 = clamp(span.x0, left, next?.x0 ?? 1);
      span.x1 = span.x0;
    }
    left = span.x1;
  }

  const keys = semanticKeys(
    prefix,
    segments.map(({ id }) => id),
  );
  return segments.map((segment, i) => {
    const { x0, x1, edge } = spans[i]!;
    return { ...segment, key: keys[i]!, x0, x1, edge };
  });
}

// ---------- legend and keyboard ----------

/**
 * The hidden set after a click on a legend item. `"toggle"` hides or shows it. `"solo"` shows it alone, or shows everything
 * when it already is alone. Ids that are not on the legend keep their state, and the set passed in is never changed.
 */
export function toggleLegendSeries(
  allIds: readonly string[],
  hidden: ReadonlySet<string>,
  targetId: string,
  mode: "toggle" | "solo",
): Set<string> {
  const next = new Set(hidden);
  if (!allIds.includes(targetId)) return next;
  if (mode === "toggle") {
    if (!next.delete(targetId)) next.add(targetId);
    return next;
  }
  const alone = allIds.every((id) => hidden.has(id) !== (id === targetId));
  for (const id of allIds) {
    if (alone || id === targetId) next.delete(id);
    else next.add(id);
  }
  return next;
}

/** What a key does to a scrubber: go to an index, let go of it, or nothing (null: leave the key to the page). */
export type ScrubResult = { readonly action: "move"; readonly index: number } | { readonly action: "clear" } | null;

/**
 * Left and Right move one step, PageUp and PageDown `pageStep` (default 7), Home and End to the ends, and Escape lets go.
 * With nothing active a key that moves forward enters at the first item and one that moves back at the last. A move held at
 * an end is still a move, so the caller stops the page from scrolling. Null for every other key, Tab among them, for
 * Escape with nothing active, and for an empty chart.
 */
export function scrubIndex(key: string, current: number | null, count: number, pageStep = 7): ScrubResult {
  const last = Math.floor(amount(count)) - 1;
  if (last < 0) return null;
  const at = current === null || Number.isNaN(current) ? null : clamp(Math.trunc(current), 0, last);
  const page = Math.max(1, Math.floor(amount(pageStep)));
  const by = (step: number): ScrubResult => ({
    action: "move",
    index: at === null ? (step > 0 ? 0 : last) : clamp(at + step, 0, last),
  });
  switch (key) {
    case "ArrowLeft":
      return by(-1);
    case "ArrowRight":
      return by(1);
    case "PageUp":
      return by(-page);
    case "PageDown":
      return by(page);
    case "Home":
      return { action: "move", index: 0 };
    case "End":
      return { action: "move", index: last };
    case "Escape":
      return at === null ? null : { action: "clear" };
    default:
      return null;
  }
}
