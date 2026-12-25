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
      overflow: maybe(fc.record({ share: figure, tone: fc.constantFrom("warn", "danger"), pattern })),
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
        { id: "b", label: "B", value: "5", swatchKind: "stripe" as const, color: "var(--cat-0)" },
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
        expect(html).not.toMatch(/clip-?path/i);
      }),
      { numRuns: 80 },
    );
  });

  it("gives every pattern an id of its own that url() can name", () => {
    const many = fc.array(fc.oneof(...Object.values(elements)), { minLength: 2, maxLength: 5 });
    fc.assert(
      fc.property(many, (list) => {
        const html = renderToString(h("div", null, ...list));
        const ids = [...html.matchAll(/<pattern id="([^"]*)"/g)].map((m) => m[1]!);
        for (const own of ids) expect(own).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(new Set(ids).size).toBe(ids.length);
        for (const [, used] of html.matchAll(/url\(#([^)]*)\)/g)) expect(ids).toContain(used);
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

// ---------- family 4 ----------

describe("identity while figures change", () => {
  const rects = (from: ParentNode): Element[] => all(".lu-meter-fills > .lu-seg-vp", from);

  it("keeps every fill's element through value, tone and empty changes, cut by a nested viewport", () => {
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
    expect(before).toHaveLength(2);
    for (const vp of before) expect(vp.tagName.toLowerCase()).toBe("svg");
    for (const [used, projected, danger] of [
      [0.6, 0.9, true],
      [0, 0, false],
      [1, 1, true],
    ] as const) {
      render(at(used, projected, danger));
      expect(rects(container)).toEqual(before);
    }
    expect(css).toMatch(
      /\.lu-seg-vp \{[^}]*overflow: hidden;[^}]*\bx var\(--lu-dur-med\)[^}]*\bwidth var\(--lu-dur-med\)/,
    );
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
    const shapes = rects(container).map((vp) => one("rect", vp));
    expect(rects(container).map((vp) => vp.getAttribute("data-edge"))).toEqual(["start", "mid", "end"]);
    expect(shapes.map((shape) => shape.getAttribute("rx"))).toEqual(["4", "0", "4"]);
    // Twice as wide as its viewport, so the other end of the pill is cut off.
    expect(shapes.map((shape) => [shape.getAttribute("x"), shape.getAttribute("width")])).toEqual([
      ["0", "200%"],
      ["0", "100%"],
      ["-100%", "200%"],
    ]);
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
          const spans = all(".lu-seg-vp").map((vp) => ({ x: attr(vp, "x"), end: attr(vp, "x") + attr(vp, "width") }));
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
      const vp = one("svg:has(> .lu-meter-past)");
      return { start: attr(vp, "x"), width: attr(vp, "width") };
    };
    expect(past(0.25).start).toBeCloseTo(66.6667, 3);
    expect(past(0.25).width).toBeCloseTo(16.6667, 3);
    expect(past(9).width).toBeCloseTo(33.3333, 3);
    // Three visible pixels after the gap, however little it is.
    expect((past(1e-6).width / 100) * 300).toBeCloseTo(5, 1);
    expect(attr(one(".lu-meter-gap"), "x")).toBeCloseTo(66.6667, 3);
    expect(one(".lu-meter-cap > .lu-seg-vp").getAttribute("data-edge")).toBe("start");
    expect(past(0).width).toBe(0);
    expect(all(".lu-meter-gap")).toHaveLength(0);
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
      expect(width).toBeCloseTo(attr(all(".lu-spark-bar")[0]!, "width"), 2);
    }
    for (const bar of all(".lu-spark-bar")) expect(attr(bar, "y") + attr(bar, "height")).toBeLessThanOrEqual(28 + 1e-9);
    render(chart(2, 0));
    expect(all(".lu-spark-tick")).toHaveLength(0);
  });

  it("stacks segments from the baseline, and draws nothing for nothing", () => {
    pageWidth = 120;
    render(<SparkBars aria-label="Days" buckets={days} />);
    const bars = all(".lu-spark-bar");
    expect(bars.map((bar) => attr(bar, "height"))).toEqual([16, 0, 32, 4]);
    // The top part is painted first and runs on under the next, so only its upper corners are round.
    const [over, inside] = all("rect", bars[2]!);
    expect([attr(over!, "y"), attr(over!, "height"), attr(over!, "rx")]).toEqual([0, 8 + 1.5, 1.5]);
    expect([attr(inside!, "y"), attr(inside!, "height"), attr(inside!, "rx")]).toEqual([8, 24, 0]);
    expect(all(".lu-spark-divider")).toHaveLength(1);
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
