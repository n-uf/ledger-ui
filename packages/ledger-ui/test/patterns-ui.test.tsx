// @vitest-environment happy-dom
// ./patterns: bug families 1 (no inline style, valid pattern ids), 4 (elements that stay while figures change), 5 (states
// that move nothing) and 6 (hit bands, keyboard, nothing to focus inside an image). Imported by file until the subpath is
// in the manifest. What a browser has to lay out or paint is checked in Chromium by scripts/qa.mjs.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TooltipBreakdown } from "@n-uf/ledger-ui/controls";
import fc from "fast-check";
import { act, createElement as h, type ReactElement, StrictMode, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as patterns from "../src/patterns/index.ts";
import {
  type FillPattern,
  KpiCard,
  KpiGrid,
  MeterGroup,
  MeterRow,
  type PatternTone,
  SeriesLegend,
  SeriesSwatch,
  type SparkBarBucket,
  SparkBars,
  StackedBar,
  type UseChartScrubResult,
  useChartScrub,
  useElementWidth,
  ZonedMeter,
} from "../src/patterns/index.ts";
import { svgIdBase } from "../src/patterns/svg.ts";

// ---------- a page with sizes ----------

let container: HTMLElement;
let root: Root | undefined;
/** The width every element reports, px. */
let pageWidth = 0;
const observers = new Set<FakeResizeObserver>();

class FakeResizeObserver {
  readonly seen = new Set<Element>();
  readonly run: (entries: { target: Element; contentRect: { width: number } }[]) => void;
  constructor(run: FakeResizeObserver["run"]) {
    this.run = run;
    observers.add(this);
  }
  observe(el: Element): void {
    this.seen.add(el);
  }
  disconnect(): void {
    observers.delete(this);
  }
}

function resizeTo(width: number): void {
  pageWidth = width;
  act(() => {
    for (const observer of [...observers]) {
      observer.run([...observer.seen].map((target) => ({ target, contentRect: { width } })));
    }
  });
}

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  pageWidth = 0;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => pageWidth);
  container = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  observers.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function render(element: ReactElement): void {
  act(() => {
    root ??= createRoot(container);
    root.render(element);
  });
}

const all = (selector: string, from: ParentNode = container): Element[] => [...from.querySelectorAll(selector)];
const one = (selector: string, from: ParentNode = container): Element => {
  const el = from.querySelector(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};
const attr = (el: Element, name: string): number => Number.parseFloat(el.getAttribute(name) ?? "NaN");
/** The rect of the `<clipPath>` that cuts an element. */
const clipOf = (el: Element): Element => {
  const id = /^url\(#([A-Za-z0-9_-]+)\)$/.exec(el.getAttribute("clip-path") ?? "")?.[1];
  return one(`[id="${id}"] > rect`);
};
/** What is seen of a stretch of a bar, in percent of the chart: its clip, which the painted shape has to cover. */
const spanOf = (el: Element): { x: number; width: number; end: number } => {
  const clip = clipOf(el);
  const [x, width] = [attr(clip, "x"), attr(clip, "width")];
  expect(attr(el, "x")).toBeLessThanOrEqual(x + 1e-3);
  expect(attr(el, "x") + attr(el, "width")).toBeGreaterThanOrEqual(x + width - 1e-3);
  return { x, width, end: x + width };
};

function key(el: Element, name: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init });
  act(() => {
    el.dispatchEvent(event);
  });
  return event;
}
function pointer(el: Element, clientX: number): void {
  act(() => {
    el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX, clientY: 1, pointerType: "mouse" }));
  });
}
function click(el: Element, init: MouseEventInit = {}): void {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
  });
}
const css = readFileSync(join(import.meta.dirname, "../src/styles/patterns.css"), "utf8");

// ---------- arbitrary props ----------

const tone = fc.constantFrom<PatternTone>("accent", "ok", "warn", "danger", "neutral", "ink", "muted");
const pattern = fc.constantFrom<FillPattern>("solid", "hatch", "stripe");
const color = fc.constantFrom("var(--cat-0)", "var(--cat-1)", "#123456");
const id = fc.oneof(fc.constantFrom("a", "b", "a b", "a:b", "ü", '"x"'), fc.string({ maxLength: 6 }));
const figure = fc.oneof(
  fc.double({ min: -5, max: 1e6, noNaN: true }),
  fc.constantFrom(0, Number.NaN, Number.POSITIVE_INFINITY),
);
const shareOf = fc.oneof(fc.double({ min: -0.2, max: 1.4, noNaN: true }), fc.constantFrom(0, 1, Number.NaN));
const maybe = <T,>(of: fc.Arbitrary<T>): fc.Arbitrary<T | undefined> => fc.option(of, { nil: undefined });
const paint = { tone: maybe(tone), color: maybe(color), stripeColor: maybe(color), pattern: maybe(pattern) };
const px = fc.integer({ min: 0, max: 12 });

const bucket: fc.Arbitrary<SparkBarBucket> = fc.record({
  id,
  value: maybe(figure),
  segments: maybe(fc.array(fc.record({ id, value: figure, ...paint }), { maxLength: 4 })),
  ticks: maybe(fc.array(fc.record({ id, tone: maybe(tone), color: maybe(color) }), { maxLength: 3 })),
  dividerBefore: fc.boolean(),
  muted: fc.boolean(),
  ariaValueText: maybe(fc.constant("words")),
});

const meterRow = (x1: number, key: number): ReactElement => (
  <MeterRow
    key={key}
    label="Row"
    meter={<ZonedMeter aria-label="Row" segments={[{ id: "used", x1, pattern: "hatch" }]} />}
    figure="$5"
    action={<button type="button">Raise</button>}
  />
);

const meterGroup = (shares: number[]): ReactElement => <MeterGroup>{shares.map(meterRow)}</MeterGroup>;

/** Every component of the entry, with any props. */
const elements: Readonly<Record<string, fc.Arbitrary<ReactElement>>> = {
  StackedBar: fc
    .record({
      segments: fc.array(fc.record({ id, value: figure, ...paint }), { maxLength: 6 }),
      total: maybe(figure),
      size: fc.constantFrom("xs", "sm", "md"),
      gapPx: px,
      minSegmentPx: px,
      tooltip: maybe(fc.constant("whole")),
    })
    .map((props) => h(StackedBar, { "aria-label": "Mix", ...props })),
  ZonedMeter: fc
    .record({
      segments: fc.array(fc.record({ id, x0: maybe(shareOf), x1: shareOf, ...paint }), { maxLength: 5 }),
      zones: fc.array(
        fc.record({ id, widthShare: shareOf, tone: fc.constantFrom("neutral", "warn", "danger", "tint") }),
        {
          maxLength: 4,
        },
      ),
      marks: fc.array(
        fc.record({
          id,
          at: shareOf,
          kind: fc.constantFrom("threshold", "divider", "elapsed", "ghost"),
          tone: fc.constantFrom("neutral", "danger"),
        }),
        { maxLength: 5 },
      ),
      capShare: maybe(shareOf),
      overflow: maybe(fc.record({ share: figure, tone: maybe(tone), color: maybe(color), pattern })),
      overflowGapPx: maybe(fc.oneof(px, fc.constantFrom(-1, Number.NaN, Number.POSITIVE_INFINITY))),
      heightPx: maybe(fc.oneof(px, fc.constantFrom(-1, Number.NaN, Number.POSITIVE_INFINITY))),
      minFillPx: px,
      stale: fc.boolean(),
    })
    .map((props) => h(ZonedMeter, { "aria-label": "Used", ...props })),
  MeterGroup: fc.array(shareOf, { maxLength: 3 }).map(meterGroup),
  MeterRow: fc.constant(<MeterRow label="Row" meter={null} />),
  KpiGrid: fc.constant(<KpiGrid>{null}</KpiGrid>),
  KpiCard: fc
    .record({ meta: maybe(fc.string()), children: maybe(fc.string()) })
    .map((props) => h(KpiCard, { label: "Spent", value: "$1", visual: <StackedBar segments={[]} />, ...props })),
  SparkBars: fc
    .record({
      buckets: fc.array(bucket, { maxLength: 12 }),
      max: maybe(figure),
      height: fc.integer({ min: 0, max: 80 }),
      gapPx: px,
      barRadius: px,
      minBarPx: px,
      zeroBarPx: maybe(fc.oneof(px, fc.constantFrom(-1, Number.NaN, Number.POSITIVE_INFINITY))),
      minSegmentPx: px,
      tickBandPx: px,
      renderTooltip: maybe(fc.constant(() => "tip")),
    })
    .map((props) => h(SparkBars, { "aria-label": "Days", ...props })),
  SeriesSwatch: fc
    .record({
      kind: fc.constantFrom("rect", "hatch", "stripe", "line", "dashed"),
      tone: maybe(tone),
      color: maybe(color),
      stripeColor: maybe(color),
      muted: fc.boolean(),
    })
    .map((props) => h(SeriesSwatch, props)),
  SeriesLegend: fc
    .record({
      items: fc.constant([
        { id: "a", label: "A", swatchKind: "hatch" as const },
        { id: "b", label: "B", value: "5", swatchKind: "stripe" as const, color: "var(--cat-0)", tooltip: "Five" },
      ]),
      hidden: fc.subarray(["a", "b"]).map((ids) => new Set(ids)),
      dense: fc.boolean(),
      onHiddenChange: maybe(fc.constant(() => {})),
    })
    .map((props) => h(SeriesLegend, { "aria-label": "Series", ...props })),
};

const INLINE_STYLE = /\sstyle=|<\s*style\b/i;

// ---------- family 1 ----------

describe("markup for a strict content security policy", () => {
  it("covers every component the entry exports", () => {
    const components = Object.keys(patterns).filter((name) => /^[A-Z]/.test(name));
    expect(Object.keys(elements).sort()).toEqual(components.sort());
  });

  it.each(Object.keys(elements))("%s: no style attribute or element, and no broken number", (name) => {
    fc.assert(
      fc.property(elements[name]!, (element) => {
        const html = renderToString(element);
        expect(html).not.toMatch(INLINE_STYLE);
        expect(html).not.toMatch(/="[^"]*(NaN|Infinity|undefined)[^"]*"/);
        expect(html).not.toMatch(/ (?:width|height|rx)="-/);
        // Chromium cannot animate the width of a nested <svg>. A mark's has one that never changes, and moves by its x.
        const page = document.createElement("div");
        page.innerHTML = html;
        expect(all(".lu-chart svg:not(.lu-mark)", page)).toHaveLength(0);
        for (const mark of all(".lu-chart svg", page)) expect(mark.getAttribute("width")).toBe("1");
      }),
      { numRuns: 80 },
    );
  });

  it("gives every pattern and clip an id of its own that url() can name", () => {
    const many = fc.array(fc.oneof(...Object.values(elements)), { minLength: 2, maxLength: 5 });
    fc.assert(
      fc.property(many, (list) => {
        const html = renderToString(h("div", null, ...list));
        const named = [...html.matchAll(/<(pattern|clipPath) id="([^"]*)"/g)];
        const ids = named.map((m) => m[2]!);
        for (const own of ids) expect(own).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(new Set(ids).size).toBe(ids.length);
        for (const [, attribute, used] of html.matchAll(/ ([a-z-]+)="url\(#([^)]*)\)"/g)) {
          const target = named.find((m) => m[2] === used);
          expect(target?.[1], used).toBe(attribute === "clip-path" ? "clipPath" : "pattern");
        }
        // Each inside a <defs>, where nothing is drawn.
        const drawn = html.replace(/<defs>.*?<\/defs>/gs, "");
        expect(drawn).not.toMatch(/<pattern|<clipPath/);
        expect(html.match(/<pattern /g)?.length ?? 0).toBe(html.match(/patternUnits="userSpaceOnUse"/g)?.length ?? 0);
      }),
      { numRuns: 80 },
    );
    expect(svgIdBase(":r1:")).toBe("lu-r1");
    expect(svgIdBase("«r1»")).toBe("lu-r1");
  });

  it("draws hatches and stripes in 6×6 tiles, and one tile for fills that look the same", () => {
    const html = renderToString(
      <StackedBar
        segments={[
          { id: "a", value: 1, pattern: "hatch", tone: "ok" },
          { id: "b", value: 1, pattern: "hatch", tone: "ok" },
          { id: "c", value: 1, pattern: "stripe", color: "var(--one)", stripeColor: "var(--two)" },
          { id: "d", value: 1, color: "var(--three)" },
        ]}
      />,
    );
    expect(html.match(/<pattern /g)).toHaveLength(2);
    expect(html.match(/<pattern [^>]*width="6" height="6" patternUnits="userSpaceOnUse"/g)).toHaveLength(2);
    for (const one of ["--one", "--two", "--three"]) expect(html).toContain(`fill="var(${one})"`);
  });

  it("writes no style on the page either, tooltips aside", () => {
    pageWidth = 200;
    render(
      <>
        <StackedBar segments={[{ id: "a", value: 1 }]} />
        <SparkBars aria-label="Days" buckets={[{ id: "a", value: 1 }]} renderTooltip={() => "tip"} />
        <KpiCard label="Spent" value="$1">
          More
        </KpiCard>
      </>,
    );
    resizeTo(300);
    expect(container.innerHTML).not.toMatch(INLINE_STYLE);
  });
});

// ---------- the app's own hooks ----------

describe("data-* and ref", () => {
  const hook = { "data-testid": "own", "data-app-row": 7 };
  /** Every component with the app's attributes, and one of the kit's own that the app must not replace. */
  const hooked: Readonly<Record<string, readonly [ReactElement, string, string | null]>> = {
    ZonedMeter: [<ZonedMeter key="k" segments={[]} {...hook} data-stale="app" />, "data-stale", null],
    MeterGroup: [
      <MeterGroup key="k" {...hook}>
        x
      </MeterGroup>,
      "",
      null,
    ],
    MeterRow: [<MeterRow key="k" label="Row" meter={null} {...hook} />, "", null],
    StackedBar: [<StackedBar key="k" segments={[]} {...hook} data-size="app" />, "data-size", "sm"],
    SparkBars: [<SparkBars key="k" buckets={[]} {...hook} />, "", null],
    KpiGrid: [
      <KpiGrid key="k" {...hook}>
        x
      </KpiGrid>,
      "",
      null,
    ],
    KpiCard: [<KpiCard key="k" label="Spent" value="$1" {...hook} />, "", null],
    SeriesLegend: [<SeriesLegend key="k" items={[]} dense {...hook} data-dense="app" />, "data-dense", ""],
    SeriesSwatch: [<SeriesSwatch key="k" {...hook} data-kind="app" />, "data-kind", "rect"],
  };

  it("covers every component the entry exports", () => {
    expect(Object.keys(hooked).sort()).toEqual(Object.keys(elements).sort());
  });

  it.each(Object.keys(hooked))("%s puts data-* on its own element, under the kit's", (name) => {
    const [element, own, value] = hooked[name]!;
    render(element);
    const el = one('[data-testid="own"]');
    expect(el).toBe(container.firstElementChild);
    expect(el.getAttribute("data-app-row")).toBe("7");
    if (own) expect(el.getAttribute(own)).toBe(value);
  });

  it("gives the group, the row and the grid a ref", () => {
    const refs = [vi.fn(), vi.fn(), vi.fn()] as const;
    render(
      <KpiGrid ref={refs[0]}>
        <MeterGroup ref={refs[1]}>
          <MeterRow ref={refs[2]} label="Row" meter={null} />
        </MeterGroup>
      </KpiGrid>,
    );
    for (const [i, selector] of [".lu-kpis", ".lu-meters", ".lu-meter-row"].entries()) {
      expect(refs[i]).toHaveBeenCalledWith(one(selector));
    }
  });
});

// ---------- family 4 ----------

describe("identity while figures change", () => {
  const rects = (from: ParentNode): Element[] => all(".lu-meter-fills > .lu-seg-vp", from);

  it("keeps every fill's element and its clip through value, tone, edge and empty changes", () => {
    pageWidth = 400;
    const at = (used: number, projected: number, danger: boolean): ReactElement => (
      <ZonedMeter
        aria-label="Used"
        segments={[
          { id: "used", x1: used, tone: danger ? "danger" : "ok" },
          { id: "projected", x1: projected, pattern: "hatch" },
        ]}
      />
    );
    render(at(0.2, 0.5, false));
    const before = rects(container);
    const clips = before.map(clipOf);
    expect(before).toHaveLength(2);
    for (const shape of [...before, ...clips]) expect(shape.tagName.toLowerCase()).toBe("rect");
    for (const [used, projected, danger, edges] of [
      [0.6, 0.9, true, ["start", "end"]],
      [0, 0, false, ["mid", "mid"]],
      // One fill alone, where there were two: the long rect of a round start is cut while it shrinks.
      [1, 1, true, ["only", "mid"]],
    ] as const) {
      render(at(used, projected, danger));
      for (const [i, el] of rects(container).entries()) {
        expect(el).toBe(before[i]);
        expect(clipOf(el)).toBe(clips[i]);
      }
      expect(before.map((el) => el.getAttribute("data-edge"))).toEqual(edges);
      expect(before.map((el) => spanOf(el).width)[0]).toBeCloseTo(used * 100, 0);
    }
  });

  it("moves both the shapes and their clips by CSS, x and width", () => {
    for (const name of ["lu-seg-vp", "lu-seg-clip"]) {
      const rule = new RegExp(`\\n  \\.${name} \\{[^}]*\\bx var\\(--lu-dur-med\\)[^}]*\\bwidth var\\(--lu-dur-med\\)`);
      expect(css, name).toMatch(rule);
    }
    // A stretch is a .lu-fill as well: the last of two rules as specific has the say over `transition`.
    expect(css.indexOf("\n  .lu-seg-vp {")).toBeGreaterThan(css.indexOf("\n  .lu-fill {"));
  });

  it("rounds only the ends of a run of touching fills", () => {
    pageWidth = 400;
    render(
      <ZonedMeter
        aria-label="Used"
        segments={[
          { id: "a", x1: 0.2 },
          { id: "b", x0: 0.2 + 1e-7, x1: 0.4 },
          { id: "c", x1: 0.6 },
        ]}
      />,
    );
    const shapes = rects(container);
    expect(shapes.map((shape) => shape.getAttribute("data-edge"))).toEqual(["start", "mid", "end"]);
    expect(shapes.map((shape) => shape.getAttribute("rx"))).toEqual(["4", "0", "4"]);
    // Half a pixel of 400 goes on under the next. A round end is on a rect a whole chart longer, and the clip cuts that off.
    expect(shapes.map((shape) => [shape.getAttribute("x"), shape.getAttribute("width")])).toEqual([
      ["0%", "120.125%"],
      ["20%", "20.125%"],
      ["-60%", "120%"],
    ]);
    const spans = shapes.map(spanOf);
    expect(spans.map(({ x }) => x)).toEqual([0, 20, 40]);
    expect(spans.map(({ width }) => width)).toEqual([20.125, 20.125, 20]);
  });

  it("widens a small fill to minFillPx of the measured track, never less for more", () => {
    const widthAt = (x1: number, trackPx: number): number => {
      pageWidth = trackPx;
      act(() => root?.unmount());
      root = undefined;
      render(<ZonedMeter aria-label="Used" segments={[{ id: "used", x1 }]} />);
      return (attr(rects(container)[0]!, "width") / 100) * trackPx;
    };
    fc.assert(
      fc.property(
        fc.integer({ min: 80, max: 1200 }),
        fc.double({ min: 1e-6, max: 1, noNaN: true }),
        fc.double({ min: 1e-6, max: 1, noNaN: true }),
        (trackPx, a, b) => {
          const [less, more] = [widthAt(Math.min(a, b), trackPx), widthAt(Math.max(a, b), trackPx)];
          expect(less).toBeGreaterThanOrEqual(3 - 0.01);
          expect(more).toBeGreaterThanOrEqual(less - 0.01);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("StackedBar: positive segments fill the bar in proportion, gaps and least widths inside it", () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(fc.double({ min: 1, max: 1e6, noNaN: true }), fc.constantFrom(0, -5, Number.NaN)), {
          minLength: 1,
          maxLength: 6,
        }),
        fc.integer({ min: 40, max: 900 }),
        px,
        fc.integer({ min: 0, max: 4 }),
        (values, width, gapPx, minSegmentPx) => {
          pageWidth = width;
          render(
            <StackedBar
              key={`${width}`}
              segments={values.map((value, i) => ({ id: `${i}`, value }))}
              gapPx={gapPx}
              minSegmentPx={minSegmentPx}
            />,
          );
          const spans = all(".lu-seg-vp").map(spanOf);
          const drawn = spans.filter((_, i) => Number.isFinite(values[i]) && values[i]! > 0);
          expect(spans).toHaveLength(values.length);
          for (const [i, span] of spans.entries()) {
            if (!drawn.includes(span)) expect(span.end - span.x, `${values[i]}`).toBeLessThan(1e-3);
          }
          if (drawn.length === 0) return;
          expect(drawn[0]!.x).toBe(0);
          expect(drawn.at(-1)!.end).toBeCloseTo(100, 2);
          for (const [i, span] of drawn.slice(1).entries()) {
            const gap = span.x - drawn[i]!.end;
            if (gapPx === 0) expect(gap).toBeLessThanOrEqual(1e-3);
            else expect(gap).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 80 },
    );
  });

  it("leaves a quiet track when the total is more than the segments, and never less than them", () => {
    pageWidth = 100;
    const width = (total: number): number => {
      render(<StackedBar segments={[{ id: "a", value: 25 }]} total={total} />);
      return attr(one(".lu-seg-vp"), "width");
    };
    expect(width(100)).toBe(25);
    expect(width(10)).toBe(100);
  });
});

// ---------- the meter's marks and overflow ----------

describe("ZonedMeter", () => {
  it("draws each mark as a 1px line on a 3px cut-out of the ground, above every fill", () => {
    render(
      <ZonedMeter
        aria-label="Used"
        segments={[{ id: "used", x1: 0.9 }]}
        marks={[
          { id: "now", at: 0.5, kind: "elapsed" },
          { id: "80", at: 0.8 },
          { id: "zone", at: 0.6, kind: "divider", tone: "danger" },
          { id: "other", at: 0.7, kind: "ghost" },
          { id: "out", at: 1.2 },
          { id: "bad", at: Number.NaN, kind: "elapsed" },
        ]}
      />,
    );
    const marks = all(".lu-mark");
    // The time is on top of the thresholds, whatever order they came in.
    expect(marks.map((mark) => mark.getAttribute("data-kind"))).toEqual(["ghost", "divider", "threshold", "elapsed"]);
    for (const mark of marks) {
      expect([...mark.children].map((line) => [line.getAttribute("class"), line.getAttribute("stroke-width")])).toEqual(
        [
          ["lu-mark-halo", "3"],
          ["lu-mark-ink", "1"],
        ],
      );
      expect(one(".lu-meter-cap").compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(css).toMatch(/\.lu-mark-halo \{\s*stroke: var\(--lu-chart-bg, var\(--panel\)\);/);
    expect(css).toMatch(/\.lu-mark-ink \{\s*stroke: var\(--ink2\);/);
    expect(css).toMatch(/\[data-tone="danger"\] > \.lu-mark-ink \{\s*stroke: var\(--red\);/);
  });

  it("draws overflow past a square cap, after a gap, inside the room that is left", () => {
    pageWidth = 300;
    const past = (share: number): { start: number; width: number } => {
      render(
        <ZonedMeter
          aria-label="Used"
          capShare={2 / 3}
          overflow={{ share, tone: "warn" }}
          segments={[{ id: "used", x1: 1 }]}
        />,
      );
      const { x, width } = spanOf(one(".lu-meter-past"));
      return { start: x, width };
    };
    expect(past(0.25).start).toBeCloseTo(66.6667, 3);
    expect(past(0.25).width).toBeCloseTo(16.6667, 3);
    expect(past(9).width).toBeCloseTo(33.3333, 3);
    // Three visible pixels after the gap, however little it is.
    expect((past(1e-6).width / 100) * 300).toBeCloseTo(5, 1);
    expect(attr(one(".lu-meter-gap"), "x")).toBeCloseTo(66.6667, 3);
    expect(one(".lu-meter-cap > .lu-seg-vp").getAttribute("data-edge")).toBe("start");
    // The cap's end has an edge of its own, for forced colors.
    expect(attr(one(".lu-meter-cap-edge"), "x")).toBeCloseTo(66.6667, 3);
    expect(past(0).width).toBe(0);
    expect(all(".lu-meter-gap")).toHaveLength(0);
  });

  it("lays the track, zones and fills out on the whole width, so a new capShare moves them with their transitions", () => {
    pageWidth = 400;
    const at = (capShare?: number): ReactElement => (
      <ZonedMeter
        aria-label="Used"
        capShare={capShare}
        zones={[
          { id: "calm", widthShare: 0.5 },
          { id: "near", widthShare: 0.5, tone: "warn" },
        ]}
        segments={[{ id: "used", x1: 0.5 }]}
        marks={[{ id: "other", at: 0.5, kind: "ghost" }]}
      />
    );
    render(at());
    const shapes = all(".lu-meter-cap .lu-seg-vp");
    const widths = (): number[] => shapes.map((shape) => spanOf(shape).width);
    expect(widths()).toEqual([100, 50, 50, 50]);
    expect(all(".lu-meter-cap-edge")).toHaveLength(0);
    render(at(0.8));
    expect(all(".lu-meter-cap .lu-seg-vp")).toEqual(shapes);
    expect(widths()).toEqual([80, 40, 40, 40]);
    // The outline of a ghost is cut at its reading.
    const span = one(".lu-mark-span");
    expect(attr(clipOf(span), "width")).toBe(40);
    expect(all(".lu-mark-ink", span).map((line) => [line.getAttribute("x2"), attr(line, "y1")])).toEqual([
      ["100%", 0.5],
      ["100%", 7.5],
    ]);
    // Not a number is not a cap of nothing.
    render(at(Number.NaN));
    expect(widths()).toEqual([100, 50, 50, 50]);
  });

  it("draws a cap of nothing as no track, and what goes over it from the left", () => {
    pageWidth = 200;
    const at = (overflow?: { share: number }): ReactElement => (
      <ZonedMeter
        aria-label="Used"
        capShare={0}
        overflow={overflow}
        zones={[{ id: "calm", widthShare: 1 }]}
        segments={[{ id: "used", x1: 1 }]}
        marks={[
          { id: "today", at: 0.5, kind: "elapsed" },
          { id: "other", at: 0.5, kind: "ghost" },
        ]}
      />
    );
    for (const [overflow, width] of [
      [undefined, 0],
      [{ share: 0 }, 0],
      [{ share: Number.NaN }, 0],
      [{ share: 0.4 }, 40],
      [{ share: 1e-6 }, 1.5],
      [{ share: 7 }, 100],
      [{ share: Number.POSITIVE_INFINITY }, 100],
    ] as const) {
      render(at(overflow));
      expect(one(".lu-chart").outerHTML).not.toMatch(/NaN|Infinity/);
      expect(renderToString(at(overflow))).not.toMatch(/NaN|Infinity/);
      expect(all(".lu-track, .lu-zone, .lu-meter-gap, .lu-meter-cap-edge")).toHaveLength(0);
      const shapes = all(".lu-seg-vp");
      expect(shapes).toHaveLength(1);
      expect([shapes[0]!.getAttribute("data-edge"), spanOf(shapes[0]!)]).toEqual(["only", { x: 0, width, end: width }]);
    }
  });

  it("takes a height, which its caps and marks follow, and 8px without one", () => {
    const at = (heightPx?: number): Element => {
      render(
        <ZonedMeter
          aria-label="Used"
          heightPx={heightPx}
          segments={[{ id: "used", x1: 0.5 }]}
          marks={[
            { id: "today", at: 0.5, kind: "elapsed" },
            { id: "other", at: 0.7, kind: "ghost" },
          ]}
        />,
      );
      return one(".lu-chart");
    };
    for (const [asked, height] of [
      [undefined, 8],
      [6, 6],
      [0, 8],
      [-4, 8],
      [Number.NaN, 8],
      [Number.POSITIVE_INFINITY, 8],
    ] as const) {
      const chart = at(asked);
      expect(attr(chart, "height"), `${asked}`).toBe(height);
      expect(attr(one(".lu-track"), "rx")).toBe(height / 2);
      const today = one('[data-kind="elapsed"] > .lu-mark-ink');
      expect([attr(today, "y1"), attr(today, "y2")]).toEqual([-3, height + 3]);
      expect(all(".lu-mark-span > line").map((line) => attr(line, "y1"))).toEqual([0.5, height - 0.5]);
    }
    // The element is as high as the drawing.
    expect(/\n {2}\.lu-meter \{([^}]*)\}/.exec(css)?.[1]).not.toMatch(/height/);
  });

  it("draws overflow in any tone or color, a danger hatch without one", () => {
    const fill = (overflow: Record<string, unknown>): (string | null)[] => {
      render(
        <ZonedMeter aria-label="Used" capShare={0.5} overflow={{ share: 0.2, ...overflow }} segments={[]} marks={[]} />,
      );
      const past = one(".lu-meter-past");
      const id = /^url\(#(.+)\)$/.exec(past.getAttribute("fill") ?? "")?.[1];
      const painted = id ? one(`[id="${id}"] > rect`) : past;
      return [id ? "hatch" : "solid", painted.getAttribute("data-tone"), painted.getAttribute("fill")];
    };
    expect(fill({})).toEqual(["hatch", "danger", null]);
    expect(fill({ tone: "neutral", pattern: "solid" })).toEqual(["solid", "neutral", null]);
    expect(fill({ tone: "accent" })).toEqual(["hatch", "accent", null]);
    expect(fill({ color: "var(--cat-3)" })).toEqual(["hatch", null, "var(--cat-3)"]);
    expect(fill({ color: "#123456", pattern: "solid", tone: "ok" })).toEqual(["solid", null, "#123456"]);
  });

  it("keeps overflowGapPx from the stylesheet's own gap", () => {
    pageWidth = 100;
    const gap = (overflowGapPx?: number): [number, boolean, number] => {
      render(
        <ZonedMeter
          aria-label="Used"
          capShare={0.5}
          overflow={{ share: 1e-6 }}
          overflowGapPx={overflowGapPx}
          segments={[]}
        />,
      );
      const el = one(".lu-meter-gap");
      return [attr(el, "width"), el.hasAttribute("data-custom-gap"), spanOf(one(".lu-meter-past")).width];
    };
    expect(gap()).toEqual([2, false, 5]);
    expect(gap(6)).toEqual([6, true, 9]);
    expect(gap(0)).toEqual([0, true, 3]);
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) expect(gap(bad)).toEqual([2, false, 5]);
    // Never past the end of the chart.
    expect(gap(80)).toEqual([50, true, 50]);
    expect(css).toMatch(/\.lu-meter-gap:not\(\[data-custom-gap\]\) \{\s*width: var\(--lu-meter-gap, 2px\);/);
    expect(/\n {2}\.lu-meter-gap \{([^}]*)\}/.exec(css)?.[1]).not.toMatch(/width/);
  });

  it("clamps the default overflow gap and marks data-custom-gap when runway * width < 2", () => {
    pageWidth = 100;
    render(<ZonedMeter aria-label="Used" capShare={0.99} overflow={{ share: 0.05 }} segments={[]} />);
    const el = one(".lu-meter-gap");
    expect(el.hasAttribute("data-custom-gap")).toBe(true);
    expect(attr(el, "width")).toBeCloseTo(1, 5);
  });

  it("puts a mark's class on its line", () => {
    render(<ZonedMeter aria-label="Used" segments={[]} marks={[{ id: "a", at: 0.5, className: "app-now" }]} />);
    expect(one(".app-now").getAttribute("class")).toBe("lu-mark app-now");
  });

  it("says stale with paint alone", () => {
    const meter = (stale: boolean): ReactElement => (
      <ZonedMeter aria-label="Used" stale={stale} segments={[{ id: "used", x1: 0.4 }]} />
    );
    render(meter(false));
    const fresh = one("svg").outerHTML;
    render(meter(true));
    expect(one(".lu-meter").hasAttribute("data-stale")).toBe(true);
    expect(one("svg").outerHTML).toBe(fresh);
  });

  it("sanitizes negative and NaN minFillPx without NaN or negative SVG dimensions", () => {
    pageWidth = 200;
    for (const minFillPx of [-10, -0.5, Number.NaN]) {
      const element = (
        <ZonedMeter
          aria-label="Used"
          capShare={0.8}
          overflow={{ share: 0.001, tone: "warn" }}
          minFillPx={minFillPx}
          segments={[
            { id: "a", x1: 0.001 },
            { id: "b", x0: 0.2, x1: 0.5 },
          ]}
        />
      );
      render(element);
      for (const html of [renderToString(element), one("svg").outerHTML]) {
        expect(html).not.toMatch(/="[^"]*(NaN|Infinity)[^"]*"/);
        expect(html).not.toMatch(/ (?:width|height|rx)="-/);
      }
    }
  });

  it("is one image, with a row's action beside it", () => {
    fc.assert(
      fc.property(elements.MeterGroup!, (element) => {
        render(element);
        for (const image of all('[role="img"]')) {
          expect(all("button, a, input, [tabindex]", image)).toHaveLength(0);
          expect(image.closest("button")).toBeNull();
        }
        expect(all(".lu-meter-end > button")).toHaveLength(all(".lu-meter-row").length);
      }),
      { numRuns: 10 },
    );
  });
});

// ---------- family 5 ----------

describe("SeriesLegend", () => {
  const items = [
    { id: "a", label: "Alpha" },
    { id: "b", label: "Beta", swatchKind: "hatch" as const },
    { id: "c", label: "Gamma", swatchKind: "dashed" as const },
  ];

  it("hides and shows on a click, and shows one alone with Alt or Meta", () => {
    const change = vi.fn<(next: Set<string>) => void>();
    const show = (hidden: string[]): Element[] => {
      change.mockClear();
      render(<SeriesLegend items={items} hidden={new Set(hidden)} onHiddenChange={change} />);
      return all("button");
    };
    click(show([])[1]!);
    expect(change).toHaveBeenLastCalledWith(new Set(["b"]));
    click(show(["b"])[1]!);
    expect(change).toHaveBeenLastCalledWith(new Set());
    for (const init of [{ altKey: true }, { metaKey: true }]) {
      click(show([])[0]!, init);
      expect(change).toHaveBeenLastCalledWith(new Set(["b", "c"]));
      click(show(["b", "c"])[0]!, init);
      expect(change).toHaveBeenLastCalledWith(new Set());
    }
    expect(show(["b"]).map((button) => button.getAttribute("aria-pressed"))).toEqual(["true", "false", "true"]);
  });

  it("is only text without onHiddenChange", () => {
    render(<SeriesLegend items={items} aria-label="Series" />);
    expect(all("button, [tabindex], [aria-pressed]")).toHaveLength(0);
    expect(one('[role="group"]').getAttribute("aria-label")).toBe("Series");
    expect(container.textContent).toBe("AlphaBetaGamma");
  });

  it("changes only paint when a series is hidden", () => {
    const legend = (hidden: string[]): ReactElement => (
      <SeriesLegend items={items} hidden={new Set(hidden)} onHiddenChange={() => {}} />
    );
    const bare = (): string => container.innerHTML.replace(/ (data-hidden|data-muted|aria-pressed)="[^"]*"/g, "");
    render(legend([]));
    const before = bare();
    render(legend(["a", "b", "c"]));
    expect(bare()).toBe(before);
    // And no rule for those attributes sets anything that has a size.
    const quiet = [...css.matchAll(/([^{};]*\[data-(?:hidden|muted|stale|active|scroll-more)\][^{};]*)\{([^{}]*)\}/g)];
    expect(quiet.length).toBeGreaterThan(5);
    for (const [, selector, body] of quiet) {
      expect(body, selector).not.toMatch(
        /(^|[\s;])(font|width|height|padding|margin|border|gap|letter-spacing)[\w-]*:/,
      );
    }
  });

  it("puts data-* and a tooltip on an item's own element, keeping DOM node and focus across tooltip toggles", () => {
    const legend = (tooltip: string | null | undefined): ReactElement => (
      <SeriesLegend
        items={[{ id: "a", label: "Alpha", "data-testid": "alpha", "data-hidden": "app", tooltip }, items[1]!]}
        onHiddenChange={() => {}}
      />
    );
    render(legend(undefined));
    const button = one('[data-testid="alpha"]') as HTMLButtonElement;
    expect(button.tagName).toBe("BUTTON");
    // The kit's own attribute says what the kit means.
    expect(button.hasAttribute("data-hidden")).toBe(false);
    expect([...one(".lu-legend").children].map((el) => el.tagName)).toEqual(["BUTTON", "BUTTON"]);
    button.focus();
    expect(document.activeElement).toBe(button);
    const tip = (): string | undefined =>
      document.querySelector('[role="tooltip"]:not([data-state="closing"])')?.textContent ?? undefined;
    const hover = (type: "pointerover" | "pointerout"): void => {
      act(() => {
        button.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pointerType: "mouse", relatedTarget: document.body }),
        );
        vi.advanceTimersByTime(2000);
      });
    };
    hover("pointerover");
    expect(tip()).toBeUndefined();
    hover("pointerout");

    render(legend("Details"));
    expect(one('[data-testid="alpha"]')).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(tip()).toBeUndefined();
    hover("pointerover");
    expect(tip()).toBe("Details");
    expect(button.getAttribute("aria-describedby")).toBeTruthy();
    hover("pointerout");
    expect(tip()).toBeUndefined();

    render(legend(undefined));
    expect(one('[data-testid="alpha"]')).toBe(button);
    expect(document.activeElement).toBe(button);
    hover("pointerover");
    expect(tip()).toBeUndefined();
    hover("pointerout");

    render(legend(null));
    expect(one('[data-testid="alpha"]')).toBe(button);
    expect(document.activeElement).toBe(button);
    hover("pointerover");
    expect(tip()).toBeUndefined();
  });

  it("has a swatch that fits a tooltip's breakdown", () => {
    render(<TooltipBreakdown rows={[{ label: "Alpha", value: "5", swatch: <SeriesSwatch kind="stripe" /> }]} />);
    const swatch = one(".lu-tip-mark > .lu-swatch");
    expect([swatch.getAttribute("width"), swatch.getAttribute("height")]).toEqual(["10", "10"]);
  });
});

describe("KpiCard", () => {
  const sizes = { scrollHeight: 0, clientHeight: 0, scrollTop: 0 };
  beforeEach(() => {
    Object.assign(sizes, { scrollHeight: 0, clientHeight: 0, scrollTop: 0 });
    // happy-dom keeps the client sizes on HTMLElement and the scroll sizes on Element.
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => sizes.clientHeight);
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(() => sizes.scrollHeight);
    vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(() => sizes.scrollTop);
  });
  const card = (detailLabel?: string): ReactElement => (
    <KpiCard label="Spent" meta="USD" value="$12" visual="bar" detailLabel={detailLabel}>
      Details
    </KpiCard>
  );
  const read = (next: Partial<typeof sizes>): Element => {
    Object.assign(sizes, next);
    resizeTo(100);
    return one(".lu-kpi-detail");
  };

  it("fades and takes focus only with more than 1.5px to scroll to, so a zoomed page never sticks", () => {
    render(card("Spent details"));
    for (const [over, scrolls] of [
      [0, false],
      [1.1, false],
      [1.5, false],
      [1.6, true],
      [40, true],
    ] as const) {
      const detail = read({ clientHeight: 100, scrollHeight: 100 + over, scrollTop: 0 });
      expect(detail.hasAttribute("data-scroll-more"), `${over}`).toBe(scrolls);
      expect(detail.getAttribute("tabindex"), `${over}`).toBe(scrolls ? "0" : null);
      expect(detail.getAttribute("aria-label"), `${over}`).toBe(scrolls ? "Spent details" : null);
    }
  });

  it("drops the fade at the end and stays reachable, and does neither while collapsed", () => {
    render(card());
    const detail = read({ clientHeight: 100, scrollHeight: 140 });
    expect(detail.hasAttribute("data-scroll-more")).toBe(true);
    // Named by its card without a label of its own.
    expect(document.getElementById(detail.getAttribute("aria-labelledby")!)?.textContent).toBe("Spent");
    sizes.scrollTop = 38.9;
    act(() => {
      detail.dispatchEvent(new Event("scroll"));
    });
    expect(detail.hasAttribute("data-scroll-more")).toBe(false);
    expect(detail.getAttribute("tabindex")).toBe("0");
    read({ clientHeight: 0, scrollTop: 0 });
    expect(detail.hasAttribute("data-scroll-more")).toBe(false);
    expect(detail.hasAttribute("tabindex")).toBe(false);
  });

  it("has no scroll area without details", () => {
    render(<KpiCard label="Spent" value="$12" />);
    expect(all(".lu-kpi-detail")).toHaveLength(0);
  });
});

// ---------- family 6 ----------

describe("SparkBars", () => {
  const days: readonly SparkBarBucket[] = [
    { id: "1", value: 4, ariaValueText: "Day 1: 4" },
    { id: "2", value: 0, ariaValueText: "Day 2: none" },
    {
      id: "3",
      segments: [
        { id: "in", value: 6 },
        { id: "over", value: 2, tone: "danger" },
      ],
      ariaValueText: "Day 3: 8",
    },
    { id: "4", value: 1, dividerBefore: true, ariaValueText: "Day 4: 1" },
  ];
  const tips = (): string[] =>
    all('[role="tooltip"]:not([data-state="closing"])', document).map((el) => el.textContent ?? "");
  const said = (): string => {
    act(() => {
      vi.advanceTimersByTime(40);
    });
    return document.querySelector("[data-lu-announcer]")?.textContent ?? "";
  };

  it("keeps the bars where they are when ticks come, in a band of its own", () => {
    pageWidth = 120;
    const chart = (ticks: number, tickBandPx = 3): ReactElement => (
      <SparkBars
        aria-label="Days"
        height={32}
        tickBandPx={tickBandPx}
        buckets={days.map((day) => ({ ...day, ticks: Array.from({ length: ticks }, (_, i) => ({ id: `${i}` })) }))}
      />
    );
    const bars = (): string =>
      all(".lu-spark-bar")
        .map((bar) => bar.outerHTML)
        .join("");
    render(chart(0));
    const before = bars();
    for (const count of [1, 2, 3]) {
      render(chart(count));
      expect(bars()).toBe(before);
      const ticks = all(".lu-spark-tick");
      expect(ticks).toHaveLength(count * days.length);
      for (const tick of ticks) expect([attr(tick, "y"), attr(tick, "height")]).toEqual([29, 3]);
      // Side by side, as wide as the bar together.
      const width = ticks.slice(0, count).reduce((sum, tick) => sum + attr(tick, "width"), 0);
      expect(width).toBeCloseTo(attr(one(".lu-spark-bar > .lu-fill"), "width"), 2);
    }
    // Every bar is cut at the baseline, 28px down: its top part runs on past it.
    for (const bar of all(".lu-spark-bar")) {
      expect(["x", "y", "width", "height"].map((name) => clipOf(bar).getAttribute(name))).toEqual([
        "0",
        "0",
        "100%",
        "28",
      ]);
    }
    expect(all("clipPath")).toHaveLength(1);
    render(chart(2, 0));
    expect(all(".lu-spark-tick")).toHaveLength(0);
  });

  it("stacks segments from the baseline, and draws nothing for nothing", () => {
    pageWidth = 120;
    render(<SparkBars aria-label="Days" buckets={days} />);
    const bars = all(".lu-spark-bar");
    const heights = bars.map((bar) => 32 - Math.min(...all("rect", bar).map((rect) => attr(rect, "y"))));
    expect(heights).toEqual([16, 0, 32, 4]);
    expect(attr(one("rect", bars[1]!), "height")).toBe(0);
    // The top part is painted first and runs on under the next, so only its upper corners are round.
    const [over, inside] = all("rect", bars[2]!);
    expect([attr(over!, "y"), attr(over!, "height"), attr(over!, "rx")]).toEqual([0, 8 + 1.5, 1.5]);
    expect([attr(inside!, "y"), attr(inside!, "height"), attr(inside!, "rx")]).toEqual([8, 24, 0]);
    expect(all(".lu-spark-divider")).toHaveLength(1);
  });

  it("draws zeroBarPx for a value of exactly 0, not for one that is missing or for segments", () => {
    pageWidth = 120;
    const mixed: readonly SparkBarBucket[] = [
      { id: "zero", value: 0 },
      { id: "missing" },
      { id: "parts", value: 0, segments: [{ id: "a", value: 0 }] },
      { id: "bad", value: Number.NaN },
      { id: "some", value: 5 },
    ];
    const ticks = (zeroBarPx?: number): number[][] => {
      render(<SparkBars aria-label="Days" height={32} zeroBarPx={zeroBarPx} buckets={mixed} />);
      return all(".lu-spark-zero").map((el) => {
        const bar = el.parentElement!;
        expect(bar).toBe(all(".lu-spark-bar")[0]);
        expect(el.getAttribute("data-tone")).toBe("muted");
        expect(el.getAttribute("width")).toBe(one("rect", bar).getAttribute("width"));
        return [attr(el, "y"), attr(el, "height")];
      });
    };
    for (const none of [undefined, 0, -2, Number.NaN]) expect(ticks(none)).toEqual([]);
    expect(ticks(1)).toEqual([[31, 1]]);
    // Never higher than the plot.
    expect(ticks(90)).toEqual([[0, 32]]);
  });

  it("answers the pointer everywhere across the plot, over an empty day too", () => {
    pageWidth = 120;
    const active = vi.fn();
    render(
      <SparkBars
        aria-label="Days"
        buckets={days}
        renderTooltip={(day) => day.ariaValueText}
        onActiveIndexChange={active}
      />,
    );
    const surface = one(".lu-spark");
    const seen: number[] = [];
    for (let x = 0; x <= 120; x++) {
      pointer(surface, x);
      expect(tips(), `x ${x}`).toHaveLength(1);
      seen.push(days.findIndex((day) => day.ariaValueText === tips()[0]));
    }
    expect(seen).toEqual([...seen].sort());
    expect(new Set(seen)).toEqual(new Set([0, 1, 2, 3]));
    expect(active.mock.calls.map(([index]) => index)).toEqual([0, 1, 2, 3]);
    act(() => {
      surface.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
    });
    expect(tips()).toEqual([]);
    expect(active).toHaveBeenLastCalledWith(null);
  });

  it("goes by keyboard, says each step, and leaves Tab and shortcuts to the page", () => {
    pageWidth = 120;
    render(<SparkBars aria-label="Days" buckets={days} renderTooltip={(day) => day.ariaValueText} />);
    const surface = one(".lu-spark") as HTMLElement;
    expect([surface.tabIndex, surface.getAttribute("role")]).toEqual([0, "application"]);
    act(() => surface.focus());
    expect(tips()).toEqual([]);
    for (const [name, index] of [
      ["ArrowRight", 0],
      ["ArrowRight", 1],
      ["PageDown", 3],
      ["PageDown", 3],
      ["Home", 0],
      ["ArrowLeft", 0],
      ["End", 3],
    ] as const) {
      expect(key(surface, name).defaultPrevented, name).toBe(true);
      expect(tips()).toEqual([days[index]!.ariaValueText]);
      expect(said()).toBe(days[index]!.ariaValueText);
    }
    expect(key(surface, "Tab").defaultPrevented).toBe(false);
    expect(key(surface, "ArrowLeft", { altKey: true }).defaultPrevented).toBe(false);
    expect(tips()).toEqual(["Day 4: 1"]);
    expect(key(surface, "Escape").defaultPrevented).toBe(true);
    expect(tips()).toEqual([]);
    expect(said()).toBe("");
    // Nothing to let go of: Escape is the page's again.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(key(surface, "Escape").defaultPrevented).toBe(false);
    key(surface, "End");
    act(() => surface.blur());
    expect(tips()).toEqual([]);
  });

  it("sanitizes negative and NaN barRadius without NaN or negative SVG attributes", () => {
    pageWidth = 120;
    for (const barRadius of [-4, -1.5, Number.NaN]) {
      const element = <SparkBars aria-label="Days" buckets={days} barRadius={barRadius} />;
      render(element);
      for (const html of [renderToString(element), one("svg").outerHTML]) {
        expect(html).not.toMatch(/="[^"]*(NaN|Infinity)[^"]*"/);
        expect(html).not.toMatch(/ (?:width|height|rx)="-/);
      }
    }
  });

  it("is a plain image with nothing to focus when it has nothing to show", () => {
    render(<SparkBars aria-label="Days" buckets={days} />);
    expect(one('[role="img"]').hasAttribute("tabindex")).toBe(false);
    render(<SparkBars aria-label="Days" buckets={[]} renderTooltip={() => "tip"} />);
    expect(one(".lu-spark").hasAttribute("tabindex")).toBe(false);
  });
});

describe("StackedBar", () => {
  it("shows the tooltip of the segment under the pointer, none over the empty track, and is no Tab stop", () => {
    pageWidth = 100;
    render(
      <StackedBar
        total={100}
        segments={[
          { id: "a", value: 30, ariaValueText: "A 30" },
          { id: "none", value: 0 },
          { id: "b", value: 30, ariaValueText: "B 30" },
        ]}
        renderTooltip={(segment, index) => `${segment.id} ${index}`}
      />,
    );
    const bar = one(".lu-bar");
    const tip = (): string | undefined =>
      document.querySelector('[role="tooltip"]:not([data-state="closing"])')?.textContent ?? undefined;
    pointer(bar, 10);
    expect(tip()).toBe("a 0");
    pointer(bar, 45);
    expect(tip()).toBe("b 2");
    pointer(bar, 80);
    expect(tip()).toBeUndefined();
    expect(bar.getAttribute("aria-label")).toBe("A 30, B 30");
    expect(all("[tabindex]")).toHaveLength(0);
  });

  it("keeps its name and describes itself with the segments' words", () => {
    render(<StackedBar aria-label="Mix" segments={[{ id: "a", value: 1, ariaValueText: "A 100%" }]} />);
    const bar = one('[role="img"]');
    expect([bar.getAttribute("aria-label"), bar.getAttribute("aria-description")]).toEqual(["Mix", "A 100%"]);
  });
});

// ---------- hooks ----------

let width = 0;
function Probe({ fallback }: { fallback?: number }): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  width = useElementWidth(ref, fallback);
  return <div ref={ref} />;
}

describe("useElementWidth", () => {
  it("is the fallback on a server and until there is a size", () => {
    renderToString(<Probe />);
    expect(width).toBe(640);
    render(<Probe fallback={300} />);
    expect(width).toBe(300);
  });

  it("follows the element, and keeps the last width while it is hidden", () => {
    pageWidth = 200;
    render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );
    expect(width).toBe(200);
    for (const [next, expected] of [
      [320.7, 320],
      [0, 320],
      [0.4, 320],
      [90, 90],
    ] as const) {
      resizeTo(next);
      expect(width).toBe(expected);
    }
    act(() => root?.unmount());
    root = undefined;
    expect(observers.size).toBe(0);
  });
});

let scrub: UseChartScrubResult;
function Chart({ count, announceStep }: { count: number; announceStep?: boolean }): ReactElement {
  scrub = useChartScrub({
    count,
    getLocalRect: (i) => ({ x: i * 10, y: 0, width: 10, height: 20 }),
    getAnnouncement: announceStep ? (i) => `Step ${i}` : undefined,
  });
  return <div ref={scrub.surfaceRef} id="surface" {...scrub.surfaceProps} />;
}

describe("useChartScrub", () => {
  let box: DOMRect;
  beforeEach(() => {
    box = new DOMRect(100, 50, 200, 40);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => box);
    // Laid out at 100×20, shown at twice the size.
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
  });

  it("finds the index and anchors it in the viewport, on a scaled surface too, and follows a scroll", () => {
    render(<Chart count={10} />);
    expect([scrub.activeIndex, scrub.anchorRect]).toEqual([null, null]);
    pointer(one("#surface"), 100 + 2 * 35);
    expect(scrub.activeIndex).toBe(3);
    expect(scrub.anchorRect).toEqual({ x: 160, y: 50, width: 20, height: 40 });
    box = new DOMRect(100, 10, 200, 40);
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    expect(scrub.anchorRect?.y).toBe(10);
    // Past the last rect: the nearest one.
    pointer(one("#surface"), 100 + 2 * 500);
    expect(scrub.activeIndex).toBe(9);
    act(() => scrub.clear());
    expect([scrub.activeIndex, scrub.anchorRect]).toEqual([null, null]);
  });

  it("lets go of an index the data no longer has", () => {
    const region = (): string => document.querySelector("[data-lu-announcer]")?.textContent ?? "";
    render(<Chart count={10} announceStep />);
    key(one("#surface"), "End");
    act(() => {
      vi.advanceTimersByTime(40);
    });
    expect(scrub.activeIndex).toBe(9);
    expect(region()).toBe("Step 9");

    // Shrinking drops the stale index, clears the live-region announcement, and does not resurrect on restore.
    render(<Chart count={4} announceStep />);
    act(() => {
      vi.advanceTimersByTime(40);
    });
    expect(scrub.activeIndex).toBeNull();
    expect(region()).toBe("");
    render(<Chart count={10} announceStep />);
    expect(scrub.activeIndex).toBeNull();

    // Pointer scrub at the end, shrink, leave, then restore stays cleared.
    pointer(one("#surface"), 100 + 2 * 95);
    expect(scrub.activeIndex).toBe(9);
    render(<Chart count={4} announceStep />);
    expect(scrub.activeIndex).toBeNull();
    act(() => {
      one("#surface").dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
    });
    render(<Chart count={10} announceStep />);
    expect(scrub.activeIndex).toBeNull();

    render(<Chart count={0} />);
    expect(scrub.surfaceProps.tabIndex).toBeUndefined();
  });

  it("keeps what the keyboard made active when the pointer only leaves", () => {
    render(<Chart count={10} />);
    key(one("#surface"), "Home");
    act(() => {
      one("#surface").dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
    });
    expect(scrub.activeIndex).toBe(0);
  });

  it("says a step by keyboard only", () => {
    render(<Chart count={10} announceStep />);
    const region = (): string => document.querySelector("[data-lu-announcer]")?.textContent ?? "";
    pointer(one("#surface"), 130);
    act(() => {
      vi.advanceTimersByTime(40);
    });
    expect(region()).toBe("");
    key(one("#surface"), "ArrowRight");
    act(() => {
      vi.advanceTimersByTime(40);
    });
    expect(region()).toBe("Step 2");
  });
});

// ---------- the stylesheet ----------

describe("patterns.css", () => {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");

  it("opens with the seven layers and keeps every rule in ledger.patterns", () => {
    expect(css.split("\n")[0]).toBe(
      "@layer ledger.tokens, ledger.profiles, ledger.surfaces, ledger.controls, ledger.chrome, ledger.blocks, ledger.patterns;",
    );
    expect(bare.match(/^@.*$/gm)?.slice(1)).toEqual(["@layer ledger.patterns {"]);
    expect(bare.match(/^\S.*$/gm)).toHaveLength(3);
  });

  it("moves only by the motion tokens, with no !important and no classes but .lu-*", () => {
    expect(bare).not.toMatch(/\b\d*\.?\d+m?s\b/);
    expect(bare).not.toContain("!important");
    for (const [, name] of bare.matchAll(/(?:^|[^\w-])\.(-?[a-z][\w-]*)/gm)) expect(name).toMatch(/^lu-/);
  });

  it("stops every transition for reduced motion, and has a rule for forced colors", () => {
    const [plain, reduced, forced] = bare.split(/@media \((?:prefers-reduced-motion: reduce|forced-colors: active)\)/);
    const moving = [...plain!.matchAll(/([^{};]+)\{[^{}]*transition:/g)].flatMap((m) =>
      m[1]!.split(",").map((selector) => selector.trim()),
    );
    expect(moving.length).toBeGreaterThan(8);
    for (const selector of moving) expect(reduced, selector).toContain(selector);
    expect(forced).toMatch(/\.lu-kpi-detail\[data-scroll-more\] \{\s*mask-image: none;/);
    expect(forced).toMatch(/\.lu-chart,\s*\.lu-swatch \{\s*forced-color-adjust: none;/);
    expect(forced).toMatch(/\.lu-mark-halo \{\s*stroke: Canvas;/);
    // The end of the cap has an edge there and nowhere else, and only a hidden series has a line through its name.
    expect(plain).toMatch(/\.lu-meter-cap-edge \{\s*fill: transparent;/);
    expect(forced).toMatch(/\.lu-meter-cap-edge \{\s*fill: CanvasText;/);
    expect(forced).toMatch(
      /\.lu-legend-item:not\(\[data-hidden\]\) \.lu-legend-label \{\s*text-decoration-line: none;/,
    );
  });

  it("asks for no width of its own, leaves a footer's share bar its width, and gives a figure its own line", () => {
    expect(bare).toMatch(/\.lu-bar,\s*\.lu-meter,\s*\.lu-spark \{\s*contain: inline-size;/);
    expect(/\n {2}\.lu-bar \{([^}]*)\}/.exec(bare)?.[1]).not.toMatch(/width/);
    expect(bare).toMatch(/\.lu-bar:where\(:not\(\.lu-basis-bar\)\) \{\s*width: 100%;/);
    expect(bare).toMatch(/\.lu-meter-label,\s*\.lu-meter-figure \{\s*line-height: 1;/);
    expect(/\.lu-meter-label,\s*\.lu-meter-figure \{([^}]*)\}/.exec(bare)?.[1]).not.toMatch(/flex/);
  });

  it("gives each bar the height its round caps are drawn for", () => {
    for (const [size, height] of [
      ["xs", 5],
      ["sm", 8],
      ["md", 10],
    ] as const) {
      const html = renderToString(<StackedBar size={size} segments={[]} />);
      expect(html).toContain(`rx="${height / 2}"`);
      const rule =
        size === "sm"
          ? /\.lu-bar \{[^}]*height: (\d+)px/
          : new RegExp(`\\[data-size="${size}"\\] \\{\\s*height: (\\d+)px`);
      expect(rule.exec(bare)?.[1]).toBe(`${height}`);
    }
  });
});
