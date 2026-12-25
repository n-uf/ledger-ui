// @vitest-environment happy-dom
// Bug family 4: reading a table's widths moves nothing. happy-dom has no layout, so this file gives it one, with the
// three things that made such a reading visible: a narrower table cuts its scrollers' positions short, a size that may
// transition is still its old one right after a change, and `scroll-behavior: smooth` animates an assigned position.
import {
  type ColWidths,
  type GridColMetricSpec,
  type GridColMetrics,
  ResizeGrip,
  type UseGridColMetricsOptions,
  type UseHeadWidthsOptions,
  useGridColMetrics,
  useHeadWidths,
} from "@n-uf/ledger-ui/blocks";
import fc from "fast-check";
import { act, type CSSProperties, type ReactElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

let container: HTMLElement;
let root: Root | undefined;
let laidOut: boolean;
let resized: Set<() => void>;
let fonts: EventTarget & { ready: Promise<unknown> };
let consoleError: MockInstance;

/** The width of any element under the layout of the current test. */
let widthOf: (el: Element) => number;
/** Lays the page out, as any reading of a size or a scroll position does. */
let layout: () => void;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  laidOut = true;
  resized = new Set();
  widthOf = () => 0;
  layout = () => {};
  container = document.body.appendChild(document.createElement("div"));
  fonts = Object.assign(new EventTarget(), { ready: Promise.resolve() });
  Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe() {
        resized.add(this.callback);
      }
      disconnect() {
        resized.delete(this.callback);
      }
    },
  );
  const seen = (el: Element): boolean => laidOut && el.isConnected;
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
    return (seen(this) ? [new DOMRect(0, 0, 1, 1)] : []) as unknown as DOMRectList;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    layout();
    return new DOMRect(0, 0, seen(this) ? widthOf(this) : 0, 20);
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    layout();
    return seen(this) ? Math.round(widthOf(this)) : 0;
  });
});
afterEach(() => {
  unmount();
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-look");
  // React reports a dependency list that changes its length here.
  expect(consoleError.mock.calls).toEqual([]);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function unmount(): void {
  act(() => root?.unmount());
  root = undefined;
}
async function render(element: ReactElement): Promise<void> {
  await act(async () => {
    root ??= createRoot(container);
    root.render(element);
  });
}
const resize = (): Promise<void> =>
  act(async () => {
    for (const callback of [...resized]) callback();
  });
const fire = (name: string): Promise<void> => act(async () => void window.dispatchEvent(new Event(name)));
const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;

// ---------- useHeadWidths ----------

/** The room and each `<col>`'s declared width, laid out as `table-layout: fixed; width: 100%` does. */
let room: number;
function fixedLayout(): void {
  widthOf = (el) => {
    const cols = [...document.querySelectorAll<HTMLElement>("col")].map((col) => Number.parseFloat(col.style.width));
    const sum = cols.reduce((a, b) => a + b, 0);
    if (el.tagName !== "TH") return Math.max(room, sum);
    // A table wider than its columns shares out the rest in proportion.
    return cols[[...el.parentElement!.children].indexOf(el)]! * Math.max(1, room / sum);
  };
}

let widths: ColWidths;
interface HeadProps {
  cols: readonly number[];
  options?: UseHeadWidthsOptions;
  shown?: boolean;
  tableKey?: string;
  onPreview?: (width: number) => void;
  onCommit?: (width: number) => void;
}
function Head({ cols, options, shown = true, tableKey, onPreview, onCommit }: HeadProps): ReactElement | null {
  const headRef = useRef<HTMLTableRowElement>(null);
  const roomRef = useRef<HTMLTableElement>(null);
  widths = useHeadWidths(
    headRef,
    roomRef,
    cols.map((_, i) => `c${i}`),
    options,
  );
  if (!shown) return null;
  return (
    <table key={tableKey} ref={roomRef}>
      <colgroup>
        {cols.map((width, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a column is its place
          <col key={i} style={{ width }} />
        ))}
      </colgroup>
      <thead>
        <tr ref={headRef}>
          {cols.map((width, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a column is its place
            <th key={i}>
              <ResizeGrip
                col={`c${i}`}
                label={`c${i}`}
                currentWidth={widths[`c${i}`] ?? width}
                minWidth={10}
                maxWidth={9000}
                onPreview={onPreview ?? (() => {})}
                onCommit={onCommit ?? (() => {})}
                onCancel={() => {}}
                onReset={() => {}}
              />
            </th>
          ))}
        </tr>
      </thead>
    </table>
  );
}

describe("useHeadWidths", () => {
  it("a grip starts from the drawn width, so it never jumps where the columns add up to less than the table", async () => {
    fixedLayout();
    await fc.assert(
      fc
        .asyncProperty(
          fc.array(fc.integer({ min: 40, max: 300 }), { minLength: 1, maxLength: 12 }),
          fc.integer({ min: 1, max: 900 }),
          fc.integer({ min: 2, max: 30 }),
          async (cols, spare, move) => {
            const sum = cols.reduce((a, b) => a + b, 0);
            room = sum + spare;
            const previews: number[] = [];
            const commits: number[] = [];
            await render(<Head cols={cols} onPreview={(w) => previews.push(w)} onCommit={(w) => commits.push(w)} />);
            for (const [i, th] of [...document.querySelectorAll("th")].entries()) {
              const drawn = Math.round((cols[i]! * room) / sum);
              expect(widths[`c${i}`]).toBe(drawn);
              const grip = th.querySelector(".lu-grip")!;
              expect(grip.getAttribute("aria-valuenow")).toBe(String(drawn));
              const pointer = (type: string, clientX: number): void =>
                act(() => void grip.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX })));
              // A press that does not move changes nothing...
              pointer("pointerdown", 500);
              pointer("pointermove", 500);
              pointer("pointerup", 500);
              expect([previews, commits]).toEqual([[], []]);
              // ...and one that does asks for exactly as much more as the pointer went.
              pointer("pointerdown", 500);
              pointer("pointermove", 500 + move);
              pointer("pointerup", 500 + move);
              expect([previews.splice(0), commits.splice(0)]).toEqual([[drawn + move], [drawn + move]]);
            }
          },
        )
        .afterEach(unmount),
      { numRuns: 40 },
    );
  });

  it("reads again after a render, a new room, look, font, or any of the events, and stops on unmount", async () => {
    fixedLayout();
    room = 400;
    const options = { remeasureEvent: ["app-again", "app-more"] };
    await render(
      <div data-ledger-scope="">
        <Head cols={[100, 100]} options={options} />
      </div>,
    );
    expect(widths).toEqual({ c0: 200, c1: 200 });
    const causes: [string, () => Promise<void>][] = [
      ["room", resize],
      ["app-again", () => fire("app-again")],
      ["app-more", () => fire("app-more")],
      ["loadingdone", () => act(async () => void fonts.dispatchEvent(new Event("loadingdone")))],
      ["look", () => act(async () => document.documentElement.setAttribute("data-look", "s2-ink"))],
      ["scope", () => act(async () => $("[data-ledger-scope]").setAttribute("data-look-profile", "expressive"))],
    ];
    for (const [name, cause] of causes) {
      room += 100;
      await cause();
      expect(widths, name).toEqual({ c0: room / 2, c1: room / 2 });
    }
    // The same numbers are the same object: nothing below renders for them.
    const same = widths;
    await fire("app-again");
    expect(widths).toBe(same);
    await render(
      <div data-ledger-scope="">
        <Head cols={[300, 100]} options={options} />
      </div>,
    );
    expect(widths).toEqual({ c0: 750, c1: 250 });
    unmount();
    expect(resized.size).toBe(0);
  });

  it("keeps the widths of a table that is hidden or gone, and leaves out a single column that is not drawn", async () => {
    fixedLayout();
    room = 400;
    await render(<Head cols={[100, 100]} options={{ remeasureEvent: "again" }} />);
    laidOut = false;
    await fire("again");
    await resize();
    expect(widths).toEqual({ c0: 200, c1: 200 });
    laidOut = true;
    room = 600;
    await resize();
    expect(widths).toEqual({ c0: 300, c1: 300 });
    await render(<Head cols={[100, 100]} shown={false} />);
    expect(widths).toEqual({ c0: 300, c1: 300 });
    await render(<Head cols={[100, 0]} />);
    expect(widths).toEqual({ c0: 600 });
  });

  it("watches a table that mounts later, or in place of another", async () => {
    fixedLayout();
    room = 400;
    await render(<Head cols={[100, 100]} shown={false} />);
    expect([widths, resized.size]).toEqual([{}, 0]);
    for (const tableKey of ["a", "b"]) {
      await render(<Head cols={[100, 100]} tableKey={tableKey} />);
      expect(resized.size).toBe(1);
      room += 200;
      await resize();
      expect(widths).toEqual({ c0: room / 2, c1: room / 2 });
    }
  });
});

// ---------- useGridColMetrics ----------

interface GridCol {
  declared: number;
  natural: number;
  /** The width the user set. */
  custom?: number | undefined;
}
let gridCols: readonly GridCol[];
/** How often the content was measured, one count per cell read. */
let probes: number;
let measureClass: string;

/** Two scrollers around the table and one inside it, each showing less than the table is large. */
const VIEWS: Record<string, number> = { outer: 30, inner: 20, body: 10 };
const positions = new Map<string, { left: number; top: number }>();

/** The columns as they are on screen; null before the first layout. */
let drawn: number[] | null;

function gridLayout(): void {
  drawn = null;
  let height = 0;
  probes = 0;
  measureClass = "lu-tbl-measuring";
  positions.clear();
  const wanted = (table: HTMLElement): [number[], number] => {
    if (table.classList.contains(measureClass)) return [gridCols.map((col) => col.natural), 60];
    const custom = (i: number): number => Number.parseFloat(table.style.getPropertyValue(`--c${i}`));
    return [gridCols.map((col, i) => custom(i) || col.declared), 900];
  };
  layout = () => {
    const table = document.querySelector<HTMLElement>(".grid");
    if (!table) {
      drawn = null;
      return;
    }
    const parts = [table, ...table.querySelectorAll<HTMLElement>(".row, .row > *")];
    // What has a transition begins to move and is still where it was.
    const held = parts.every((el) => el.style.getPropertyValue("transition").startsWith("none"));
    if (held || !drawn || drawn.length !== gridCols.length) [drawn, height] = wanted(table);
    const width = drawn.reduce((a, b) => a + b, 0);
    for (const [name, at] of positions) {
      at.left = Math.min(at.left, Math.max(0, width - VIEWS[name]!));
      at.top = Math.min(at.top, Math.max(0, height - VIEWS[name]!));
    }
  };
  widthOf = (el) => {
    const i = el.getAttribute("data-c");
    if (i === null) return drawn?.reduce((a, b) => a + b, 0) ?? 0;
    if (el.closest(".grid")!.classList.contains(measureClass)) probes++;
    return drawn?.[Number(i)] ?? 0;
  };
}
/** The next layout shows the widths that are asked for, as when every running transition has ended. */
function settle(): void {
  drawn = null;
}

/** Gives the element with this id a scroll position that behaves as a browser's does. */
function scrollable(name: string, smooth: boolean): void {
  const el = document.getElementById(name)!;
  const at = { left: 0, top: 0 };
  positions.set(name, at);
  const axis = (key: "left" | "top"): PropertyDescriptor => ({
    configurable: true,
    get: () => {
      layout();
      return at[key];
    },
    set: (value: number) => {
      if (!smooth) at[key] = value;
      layout();
    },
  });
  Object.defineProperty(el, "scrollLeft", axis("left"));
  Object.defineProperty(el, "scrollTop", axis("top"));
  el.scrollTo = ((to: ScrollToOptions) => {
    if (smooth && to.behavior !== "instant") return;
    at.left = to.left ?? at.left;
    at.top = to.top ?? at.top;
    layout();
  }) as typeof el.scrollTo;
}

let metrics: GridColMetrics;
interface GridProps {
  deps?: readonly unknown[];
  options?: UseGridColMetricsOptions;
  specs?: readonly GridColMetricSpec[];
  shown?: boolean;
  tableKey?: string;
}
function Grid({ deps, options, specs, shown = true, tableKey }: GridProps): ReactElement {
  const tableRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const cols = specs ?? gridCols.map((_, i) => ({ key: `c${i}`, cssVar: `--c${i}` }));
  metrics = useGridColMetrics(tableRef, headRef, cols, ".row", deps, options);
  const style = Object.fromEntries(gridCols.flatMap((col, i) => (col.custom ? [[`--c${i}`, `${col.custom}px`]] : [])));
  // biome-ignore lint/suspicious/noArrayIndexKey: a column is its place
  const cells = gridCols.map((_, i) => <span key={i} data-c={i} />);
  return (
    <div data-ledger-scope="" id="outer">
      <div id="inner">
        {shown ? (
          <div key={tableKey} className="grid" ref={tableRef} style={style as CSSProperties}>
            <div className="row" ref={headRef}>
              {cells}
            </div>
            <div id="body">
              <div className="row" style={{ transitionDuration: "150ms" }}>
                {cells}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
const leastOf = (col: GridCol): number => Math.min(col.natural, 600, col.declared);
const each = (value: (col: GridCol) => number): ColWidths =>
  Object.fromEntries(gridCols.map((col, i) => [`c${i}`, value(col)]));

describe("useGridColMetrics", () => {
  const size = fc.integer({ min: 40, max: 700 });
  const column = fc.record({ declared: size, natural: size, custom: fc.option(size, { nil: undefined }) });

  it("moves no scroll position and leaves no style behind, whatever the columns, positions and dependencies", async () => {
    await fc.assert(
      fc
        .asyncProperty(
          fc.array(column, { minLength: 1, maxLength: 12 }),
          fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 6, maxLength: 6 }),
          fc.constantFrom(0, 1),
          fc.boolean(),
          fc.array(fc.array(fc.integer({ min: 0, max: 2 }), { maxLength: 5 }), { minLength: 1, maxLength: 4 }),
          async (cols, parts, end, smooth, depsList) => {
            gridCols = cols;
            gridLayout();
            await render(<Grid deps={["first"]} options={{ remeasureEvent: "again" }} />);
            const names = Object.keys(VIEWS);
            for (const name of names) scrollable(name, smooth);
            const total = cols.reduce((sum, col) => sum + (col.custom ?? col.declared), 0);
            for (const [i, name] of names.entries()) {
              // `end`: scrolled as far as it goes, where any narrower layout cuts the position short.
              const part = (n: number): number => (end ? 1 : parts[n]!);
              const at = positions.get(name)!;
              at.left = part(i) * (total - VIEWS[name]!);
              at.top = part(i + 3) * (900 - VIEWS[name]!);
            }
            const state = () => [structuredClone([...positions]), container.innerHTML];
            const before = state();
            const again = async (cause: () => Promise<void>, why: string): Promise<void> => {
              const seen = probes;
              await cause();
              expect(probes, why).toBeGreaterThan(seen);
              expect(state(), why).toEqual(before);
              expect(metrics).toEqual({ current: each((col) => col.custom ?? col.declared), least: each(leastOf) });
            };
            await again(() => fire("again"), "event");
            const scope = $("[data-ledger-scope]");
            await again(async () => {
              await act(async () => scope.setAttribute("data-theme", "dim"));
              scope.removeAttribute("data-theme");
              await act(async () => {});
            }, "scope");
            for (const [i, deps] of depsList.entries()) {
              await again(() => render(<Grid deps={[i, ...deps]} options={{ remeasureEvent: "again" }} />), "deps");
            }
          },
        )
        .afterEach(unmount),
      { numRuns: 60 },
    );
  });

  it("measures for new content and the listed causes, not for a render, an equal list or a dragged width", async () => {
    gridCols = [{ declared: 200, natural: 90 }];
    gridLayout();
    const options = { remeasureEvent: ["app-again", "app-more"] };
    await render(<Grid deps={[1, "a"]} options={options} />);
    let seen = probes;
    const expectProbes = (more: boolean, why: string): void => {
      expect(probes > seen, why).toBe(more);
      seen = probes;
    };
    expectProbes(false, "start");
    const { least } = metrics;
    await render(<Grid deps={[1, "a"]} options={{ remeasureEvent: [...options.remeasureEvent] }} />);
    expectProbes(false, "equal list");
    gridCols = [{ declared: 200, natural: 90, custom: 240 }];
    settle();
    await render(<Grid deps={[1, "a"]} options={options} />);
    expectProbes(false, "dragged width");
    expect(metrics.least).toBe(least);
    await resize();
    expectProbes(true, "the table grew with it");

    const lists: unknown[][] = [[1, "b"], [1], [], [Number.NaN]];
    for (const deps of lists) {
      await render(<Grid deps={deps} options={options} />);
      expectProbes(true, `deps ${deps}`);
    }
    await render(<Grid deps={[Number.NaN]} options={options} />);
    expectProbes(false, "NaN is NaN");
    await render(<Grid deps={[Number.NaN]} options={{ ...options, measureKey: 2 }} />);
    expectProbes(true, "measureKey");
    await render(<Grid deps={[Number.NaN]} options={{ ...options, measureKey: 2 }} specs={[{ key: "c0" }]} />);
    expect(metrics.least).toEqual({});
    await render(<Grid deps={[Number.NaN]} options={{ ...options, measureKey: 2 }} />);
    expect(metrics.least).toEqual({ c0: 90 });
    seen = probes;

    for (const name of ["app-again", "app-more"]) {
      await fire(name);
      expectProbes(true, name);
    }
    for (const name of ["loadingdone", "loadingerror"]) {
      await act(async () => void fonts.dispatchEvent(new Event(name)));
      expectProbes(true, name);
    }
    await act(async () => document.documentElement.setAttribute("data-look", "s2-ink"));
    expectProbes(true, "look");
    await resize();
    expectProbes(false, "the same room");
    gridCols = [{ declared: 300, natural: 95, custom: 260 }];
    settle();
    $(".grid").style.setProperty("--c0", "260px");
    await resize();
    expectProbes(true, "a new room");
    expect(metrics).toEqual({ current: { c0: 260 }, least: { c0: 95 } });

    unmount();
    expect(resized.size).toBe(0);
    window.dispatchEvent(new Event("app-again"));
    expectProbes(false, "after unmount");
  });

  it("a hidden or detached table keeps its numbers, and is measured once it is back", async () => {
    gridCols = [
      { declared: 200, natural: 90 },
      { declared: 150, natural: 400 },
    ];
    gridLayout();
    const options = { remeasureEvent: "again" };
    await render(<Grid deps={[1]} options={options} />);
    const kept = metrics;
    expect(kept).toEqual({ current: { c0: 200, c1: 150 }, least: { c0: 90, c1: 150 } });

    laidOut = false;
    gridCols = [
      { declared: 200, natural: 120 },
      { declared: 150, natural: 400 },
    ];
    settle();
    const seen = probes;
    const html = container.innerHTML;
    await fire("again");
    await resize();
    await render(<Grid deps={[2]} options={options} />);
    expect(metrics).toBe(kept);
    expect([probes, container.innerHTML]).toEqual([seen, html]);
    laidOut = true;
    await resize();
    expect(metrics.least).toEqual({ c0: 120, c1: 150 });

    // Hidden and shown again before the observer could tell: the next render makes up for it.
    laidOut = false;
    gridCols = [
      { declared: 200, natural: 130 },
      { declared: 150, natural: 400 },
    ];
    settle();
    await render(<Grid deps={[3]} options={options} />);
    laidOut = true;
    await render(<Grid deps={[3]} options={options} />);
    expect(metrics.least).toEqual({ c0: 130, c1: 150 });

    const last = metrics;
    await render(<Grid deps={[4]} options={options} shown={false} />);
    expect(metrics).toBe(last);
    // Another table in its place, with nothing else changed.
    gridCols = [
      { declared: 200, natural: 140 },
      { declared: 150, natural: 400 },
    ];
    await render(<Grid deps={[4]} options={options} tableKey="next" />);
    expect(metrics.least).toEqual({ c0: 140, c1: 150 });
    gridCols = [
      { declared: 200, natural: 110 },
      { declared: 150, natural: 400 },
    ];
    settle();
    await render(<Grid deps={[4]} options={options} tableKey="after" />);
    expect(metrics.least).toEqual({ c0: 110, c1: 150 });
    expect(resized.size).toBe(1);
  });

  it("falls back to 40 or the column's own least, and measures with the app's class", async () => {
    gridCols = [
      { declared: 0, natural: 0 },
      { declared: 0, natural: 0 },
      { declared: 300, natural: 80 },
    ];
    gridLayout();
    measureClass = "app-measuring";
    const specs = [
      { key: "c0", cssVar: "--c0" },
      { key: "c1", cssVar: "--c1", minWidth: 64 },
      { key: "c2", cssVar: "--c2" },
    ];
    await render(<Grid specs={specs} options={{ measureClass: "app-measuring" }} />);
    expect(metrics).toEqual({ current: { c2: 300 }, least: { c0: 40, c1: 64, c2: 80 } });
    expect($(".grid").className).toBe("grid");
  });

  it("renders on a server, with nothing measured", () => {
    gridCols = [{ declared: 200, natural: 90 }];
    expect(renderToString(<Grid />)).toContain("grid");
    expect(metrics).toEqual({ current: {}, least: {} });
  });

  it("falls back to assigning scrollLeft and scrollTop when el.scrollTo is unavailable", async () => {
    gridCols = [{ declared: 400, natural: 80 }];
    gridLayout();
    await render(<Grid deps={["first"]} options={{ remeasureEvent: "again" }} />);
    scrollable("outer", false);
    const outer = document.getElementById("outer")!;
    Object.defineProperty(outer, "scrollTo", { configurable: true, value: undefined });
    const at = positions.get("outer")!;
    at.left = 370;
    at.top = 870;
    await fire("again");
    expect(metrics).toEqual({ current: { c0: 400 }, least: { c0: 80 } });
    expect(positions.get("outer")).toEqual({ left: 370, top: 870 });
  });
});
