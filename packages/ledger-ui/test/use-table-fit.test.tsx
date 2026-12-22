// @vitest-environment happy-dom
// Bug family 2, the DOM half: what useTableFit measures, when, and that it leaves the table as it found it. happy-dom has
// no layout, so this file gives it one: a header cell is as wide as its column's content while the table is being
// measured, and a table that kept a least width or a dropped column would report a wrong number.
import {
  measureGridColLeast,
  type UseTableFitOptions,
  type UseTableFitResult,
  useTableFit,
} from "@n-uf/ledger-ui/blocks";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Col = "name" | "spend" | "change" | "tag";
const NEEDS = { spend: 80, change: 60, tag: 100 };

let content: Record<string, number>;
let room: number;
let laidOut: boolean;
/** The table's state at each measurement. */
let passes: { className: string; minWidth: string; transition: string }[];
let resized: (() => void)[];
let fonts: EventTarget & { ready: Promise<unknown> };
let container: HTMLElement;
let root: Root | undefined;
let fit: UseTableFitResult<Col>;
/** An element's inline `transition` with its priority. */
const inlineTransition = (el: HTMLElement): string =>
  `${el.style.getPropertyValue("transition")} !${el.style.getPropertyPriority("transition")}`;

const LONGHANDS = ["property", "duration", "timing-function", "delay", "behavior"].map((name) => `transition-${name}`);
/** Inline transitions an app might have set longhand by longhand, as `setProperty` takes them. */
const OWN_TRANSITIONS: [string, string, string][][] = [
  [["transition-duration", "150ms", ""]],
  [["transition-delay", "40ms", "important"]],
  [
    ["transition-property", "opacity", ""],
    ["transition-duration", "1s", "important"],
  ],
  [
    ["transition", "opacity 2s", ""],
    ["transition-behavior", "allow-discrete", ""],
  ],
  [],
];
/** An element's inline `transition` and each of its longhands, with priorities. */
const inlineLonghands = (el: HTMLElement): string[] =>
  ["transition", ...LONGHANDS].map(
    (name) => `${name}: ${el.style.getPropertyValue(name)} !${el.style.getPropertyPriority(name)}`,
  );
/** Puts `declarations` on each element, in place of any inline transition it had. */
function giveTransitions(elements: HTMLElement[], declarations: [string, string, string][]): void {
  for (const el of elements) {
    for (const name of ["transition", ...LONGHANDS]) el.style.removeProperty(name);
    for (const declaration of declarations) el.style.setProperty(...declaration);
  }
}
/** happy-dom keeps a shorthand and its longhands apart; in a browser a write to `transition` replaces all five. */
function writeTransitionAsABrowserDoes(): void {
  const proto = Object.getPrototypeOf(document.createElement("div").style) as CSSStyleDeclaration;
  const { setProperty, removeProperty } = proto;
  const drop = (style: CSSStyleDeclaration): void => {
    for (const name of LONGHANDS) removeProperty.call(style, name);
  };
  vi.spyOn(proto, "setProperty").mockImplementation(function (this: CSSStyleDeclaration, name, value, priority) {
    if (name === "transition") drop(this);
    setProperty.call(this, name, value, priority);
  });
  vi.spyOn(proto, "removeProperty").mockImplementation(function (this: CSSStyleDeclaration, name) {
    if (name === "transition") drop(this);
    return removeProperty.call(this, name);
  });
}

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  content = { ...NEEDS };
  room = 1000;
  laidOut = true;
  passes = [];
  resized = [];
  container = document.body.appendChild(document.createElement("div"));
  fonts = Object.assign(new EventTarget(), { ready: Promise.resolve() });
  Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe() {
        resized.push(this.callback);
      }
      disconnect() {
        resized = resized.filter((callback) => callback !== this.callback);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => (laidOut ? room : 0));
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(
    () => (laidOut ? [new DOMRect(0, 0, 1, 1)] : []) as unknown as DOMRectList,
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const table = this.closest("table");
    if (!laidOut || !table) return new DOMRect(0, 0, 0, 0);
    if (this === table) {
      passes.push({ className: table.className, minWidth: table.style.minWidth, transition: inlineTransition(table) });
      return new DOMRect(0, 0, 400, 100);
    }
    const col = this.getAttribute("data-lu-col") ?? /\b\w+-h-(\w+)/.exec(this.className)?.[1] ?? "";
    // Stretched by the table's own least width, or gone, unless this really is a clean measurement.
    const clean = table.classList.contains("lu-tbl-fit-measure") && table.style.minWidth === "0px";
    if (!clean) return new DOMRect(0, 0, 999, 20);
    return new DOMRect(0, 0, (content[col] ?? 0) - 0.4, 20);
  });
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("data-look");
});

function Table(props: Partial<UseTableFitOptions<Col>> & { byClass?: boolean }): ReactElement {
  const { byClass, ...options } = props;
  fit = useTableFit<Col>({
    order: ["change", "tag"],
    neverDrop: ["spend"],
    nameCol: "name",
    nameFloor: 100,
    ...options,
  });
  const cols: Col[] = ["name", "spend", "change", "tag"];
  return (
    <div ref={fit.wrapRef}>
      <table ref={fit.tableRef} className={`${fit.cls} app-table`} style={fit.style}>
        <thead>
          <tr>
            {cols.map((col) =>
              byClass ? (
                <th key={col} className={fit.colClass(col, `s2-h-${col}`)} />
              ) : (
                <th key={col} data-lu-col={col} className={fit.colClass(col)} />
              ),
            )}
          </tr>
        </thead>
      </table>
    </div>
  );
}

async function render(element: ReactElement): Promise<void> {
  await act(async () => {
    root ??= createRoot(container);
    root.render(element);
  });
}
async function resize(width: number): Promise<void> {
  room = width;
  await act(async () => {
    for (const callback of [...resized]) callback();
  });
}
const table = (): HTMLTableElement => document.querySelector("table")!;
const classes = (): string[] => table().className.split(" ");

describe("useTableFit", () => {
  it("measures clean, rounds up, and puts the table back", async () => {
    await render(<Table />);
    expect(fit.naturalNeeds).toEqual(NEEDS);
    expect(fit.widths).toEqual({ ...NEEDS, name: 760 });
    expect(classes()).toEqual(["lu-tbl", "app-table"]);
    expect(table().style.minWidth).toBe("340px");
    expect(passes.length).toBeGreaterThan(0);
    for (const pass of passes) {
      expect(pass.minWidth).toBe("0px");
      expect(pass.className).toContain("lu-tbl-fit-measure");
      expect(pass.className).not.toMatch(/unfit|unmeasured|-x-/);
    }
  });

  it("measures with no transition on the table, and gives back the one it had", async () => {
    await render(<Table remeasureEvent="again" />);
    const again = async (): Promise<void> => act(async () => void window.dispatchEvent(new Event("again")));
    const during = (): void => {
      expect(passes.length).toBeGreaterThan(0);
      for (const pass of passes) expect(pass.transition).toMatch(/^none\b.* !important$/);
      passes = [];
    };
    during();
    expect(table().style.getPropertyValue("transition")).toBe("");

    for (const priority of ["", "important"]) {
      table().style.setProperty("transition", "opacity 2s", priority);
      const before = inlineTransition(table());
      await again();
      during();
      expect(inlineTransition(table())).toBe(before);
    }

    // Also when a column cannot be measured.
    const before = inlineTransition(table());
    content.spend = 0;
    await again();
    during();
    expect(inlineTransition(table())).toBe(before);
  });

  it("gives back the transition longhands the table had", async () => {
    writeTransitionAsABrowserDoes();
    await render(<Table remeasureEvent="again" />);
    for (const declarations of OWN_TRANSITIONS) {
      giveTransitions([table()], declarations);
      const before = inlineLonghands(table());
      passes = [];
      await act(async () => void window.dispatchEvent(new Event("again")));
      expect(passes.length).toBeGreaterThan(0);
      for (const pass of passes) expect(pass.transition).toBe("none !important");
      expect(inlineLonghands(table())).toEqual(before);
    }
  });

  it("flushes the restored least width before the table's transition comes back", async () => {
    await render(<Table remeasureEvent="again" />);
    const flushes: string[] = [];
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      if (this.tagName === "TABLE") flushes.push(`${this.style.minWidth}|${this.className}|${inlineTransition(this)}`);
      return 0;
    });
    table().style.setProperty("transition", "min-width 200ms");
    // Also when a column cannot be measured.
    for (const spend of [NEEDS.spend, 0]) {
      content.spend = spend;
      flushes.length = 0;
      await act(async () => void window.dispatchEvent(new Event("again")));
      expect(flushes).toEqual(["340px|lu-tbl app-table|none !important"]);
      expect(inlineTransition(table())).toBe("min-width 200ms !");
    }
  });

  it("drops columns as the room shrinks, in both sets of classes, and brings them back", async () => {
    await render(<Table classPrefix="s2" />);
    await resize(339);
    expect(classes()).toEqual(["lu-tbl", "lu-x-tag", "s2-x-tag", "app-table"]);
    expect([...fit.shown].sort()).toEqual(["change", "name", "spend"]);
    expect(fit.hidden).toEqual(["tag"]);
    expect(fit.colClass("tag", "cell")).toBe("cell lu-tbl-col-hidden");
    expect(fit.colClass("change", "cell")).toBe("cell");
    expect(fit.colClass("change")).toBe("");
    await resize(170);
    expect(classes()).toEqual(expect.arrayContaining(["lu-x-change", "s2-x-change", "lu-tbl-unfit", "lu-x-tag"]));
    expect(classes()).not.toContain("lu-tbl-unmeasured");
    expect(fit).toMatchObject({ unfit: true, minWidthPx: 180 });
    await resize(340);
    expect(fit).toMatchObject({ unfit: false, hidden: [] });
  });

  // Apps style `<prefix>-unfit` as `table-layout: auto; col { width: auto !important }`. On a measured table that scrolls
  // sideways that would drop every width, so the class is only for the time before the first measurement.
  it("the app's unfit class is on before the first measurement and never after it, even when the table scrolls", async () => {
    laidOut = false;
    await render(<Table classPrefix="s2" />);
    expect(fit.unfit).toBe(true);
    expect(classes()).toEqual(expect.arrayContaining(["s2-unfit", "lu-tbl-unfit", "lu-tbl-unmeasured"]));
    laidOut = true;
    await resize(100);
    expect(fit.unfit).toBe(true);
    expect(classes()).toContain("lu-tbl-unfit");
    expect(classes()).not.toContain("s2-unfit");
    expect(classes()).not.toContain("lu-tbl-unmeasured");
    // A wide enough column does the same in a roomy table, and measuring again does not bring the class back.
    await resize(1000);
    await render(<Table classPrefix="s2" userWidths={{ spend: 900 }} activeResizeCol="spend" measureKey="again" />);
    expect(fit.unfit).toBe(true);
    expect(classes()).not.toContain("s2-unfit");
  });

  it("a new measurement while it does not fit still finds the true widths", async () => {
    await render(<Table measureKey={1} />);
    await resize(100);
    expect(fit.unfit).toBe(true);
    content.spend = 70;
    await render(<Table measureKey={2} />);
    expect(fit.naturalNeeds.spend).toBe(70);
    expect(passes.at(-1)?.minWidth).toBe("0px");
    expect(classes()).toContain("lu-tbl-unfit");
  });

  it("only a new width or a new choice does not measure again; the listed causes do", async () => {
    await render(<Table remeasureEvent={["app-again", "app-more"]} measureKey="a" />);
    const count = () => passes.length;
    let seen = count();
    const expectPasses = (more: boolean, why: string): void => {
      expect(count() > seen, why).toBe(more);
      seen = count();
    };
    await resize(500);
    expectPasses(false, "resize");
    await render(<Table remeasureEvent={["app-again", "app-more"]} measureKey="a" userWidths={{ spend: 200 }} />);
    expectPasses(false, "user width");
    await render(<Table remeasureEvent={["app-again", "app-more"]} measureKey="b" />);
    expectPasses(true, "measureKey");
    for (const name of ["app-again", "app-more"]) {
      await act(async () => void window.dispatchEvent(new Event(name)));
      expectPasses(true, name);
    }
    for (const name of ["loadingdone", "loadingerror"]) {
      await act(async () => void fonts.dispatchEvent(new Event(name)));
      expectPasses(true, name);
    }
    await act(async () => document.documentElement.setAttribute("data-look", "s2-ink"));
    expectPasses(true, "look");
    await act(async () => document.documentElement.setAttribute("data-other", "x"));
    expectPasses(false, "another attribute");
    act(() => root?.unmount());
    root = undefined;
    expect(resized).toEqual([]);
    seen = count();
    window.dispatchEvent(new Event("app-again"));
    fonts.dispatchEvent(new Event("loadingdone"));
    expectPasses(false, "after unmount");
  });

  it("follows the look of the scope it sits in", async () => {
    await render(
      <div data-ledger-scope="" data-look="s2-paper">
        <Table />
      </div>,
    );
    const before = passes.length;
    await act(async () =>
      document.querySelector("[data-ledger-scope]")!.setAttribute("data-look-profile", "expressive"),
    );
    expect(passes.length).toBeGreaterThan(before);
  });

  it("a table that is not laid out keeps the widths it had", async () => {
    await render(<Table remeasureEvent="again" />);
    laidOut = false;
    await act(async () => void window.dispatchEvent(new Event("again")));
    await resize(0);
    expect(fit.naturalNeeds).toEqual(NEEDS);
    // Laid out, but a column measures nothing: a hidden ancestor on its way in.
    laidOut = true;
    room = 1000;
    content.spend = 0;
    await act(async () => void window.dispatchEvent(new Event("again")));
    expect(fit.naturalNeeds).toEqual(NEEDS);
    content.spend = 90;
    await act(async () => void window.dispatchEvent(new Event("again")));
    expect(fit.naturalNeeds.spend).toBe(90);
  });

  // Hidden, the content grows, and the only thing the reveal brings is a new width.
  it("a measurement missed while hidden is made up for on reveal, whatever asked for it", async () => {
    const again = async (): Promise<void> => act(async () => void window.dispatchEvent(new Event("again")));
    const causes: [string, () => Promise<void>][] = [
      ["measureKey", () => render(<Table key="measureKey" remeasureEvent="again" measureKey={2} />)],
      ["remeasureEvent", again],
    ];
    for (const [name, ask] of causes) {
      content = { ...NEEDS };
      room = 400;
      await render(<Table key={name} remeasureEvent="again" measureKey={1} />);
      expect(fit, name).toMatchObject({ hidden: [], naturalNeeds: NEEDS });

      laidOut = false;
      await resize(0);
      content.change = 170;
      await ask();
      expect(fit.naturalNeeds, name).toEqual(NEEDS);
      // On its way in: there is room, but a column still measures nothing. The request stays open.
      laidOut = true;
      content.spend = 0;
      await resize(400);
      expect(fit.naturalNeeds, name).toEqual(NEEDS);
      content.spend = NEEDS.spend;
      await resize(399);
      expect(fit, name).toMatchObject({ hidden: ["tag"], naturalNeeds: { ...NEEDS, change: 170 } });
      await resize(340);
      expect(fit.hidden, name).toEqual(["change", "tag"]);

      // Made up for once: the next width only chooses again.
      const seen = passes.length;
      await resize(1000);
      expect(passes.length, name).toBe(seen);
      expect(fit.hidden, name).toEqual([]);
    }
  });

  it("first shown while hidden, it measures once it has room", async () => {
    laidOut = false;
    await render(<Table />);
    expect(classes()).toEqual(expect.arrayContaining(["lu-tbl-unfit", "lu-tbl-unmeasured"]));
    expect([...fit.shown]).toEqual(["name", "spend", "change", "tag"]);
    laidOut = true;
    await resize(1000);
    expect(fit).toMatchObject({ unfit: false, naturalNeeds: NEEDS });
  });

  it("holds its columns during a drag and chooses again after it", async () => {
    await render(<Table />);
    await resize(400);
    expect(fit.hidden).toEqual([]);
    await render(<Table userWidths={{ spend: 300 }} activeResizeCol="spend" />);
    expect(fit).toMatchObject({ hidden: [], unfit: true, minWidthPx: 560 });
    await render(<Table userWidths={{ spend: 200 }} activeResizeCol="spend" />);
    expect(fit.hidden).toEqual([]);
    await render(<Table userWidths={{ spend: 200 }} />);
    expect(fit).toMatchObject({ hidden: ["tag"], unfit: false });
  });

  it("cuts a free-text column to its cap, for the choice and for the grip's least width", async () => {
    await render(<Table cap={{ tag: 70 }} />);
    expect(fit.naturalNeeds.tag).toBe(70);
    expect(fit.widths.tag).toBe(70);
  });

  it("finds headers by the app's own class too", async () => {
    await render(<Table classPrefix="s2" byClass />);
    expect(fit.naturalNeeds).toEqual(NEEDS);
  });

  it("renders on a server with every column", () => {
    const html = renderToString(<Table classPrefix="gr" />);
    expect(html).toContain("lu-tbl lu-tbl-unfit gr-unfit lu-tbl-unmeasured");
    expect(html).not.toContain("lu-tbl-col-hidden");
  });
});

describe("measureGridColLeast", () => {
  function grid(widths: { declared: number; natural: number[] }): HTMLElement {
    const el = container.appendChild(document.createElement("div"));
    el.innerHTML = widths.natural.map(() => '<div class="row"><i></i><b></b></div>').join("");
    el.style.setProperty("--c1", "320px");
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      const row = this.parentElement!;
      const index = [...el.children].indexOf(row);
      const measuring = el.classList.contains("lu-tbl-measuring") && row.classList.contains("lu-tbl-measuring-row");
      // The user's own width must not be what is read.
      if (el.style.getPropertyValue("--c1")) return new DOMRect(0, 0, 320, 10);
      return new DOMRect(0, 0, measuring ? widths.natural[index]! : widths.declared, 10);
    });
    return el;
  }
  const measure = (el: HTMLElement | null, col = 1) => measureGridColLeast(el, col, "--c1", ".row", 48);

  it("is the widest content or the declared width, whichever is less, and changes nothing", () => {
    const el = grid({ declared: 150, natural: [60, 91.2, 70] });
    const html = el.outerHTML;
    expect(measure(el)).toBe(92);
    expect(el.style.getPropertyValue("--c1")).toBe("320px");
    expect(el.querySelector(".lu-tbl-measuring-row")).toBeNull();
    expect(el.classList.contains("lu-tbl-measuring")).toBe(false);
    expect(el.outerHTML.replace(' class=""', "")).toBe(html);
    expect(measure(grid({ declared: 80, natural: [200] }))).toBe(80);
    expect(measure(grid({ declared: 0, natural: [2000] }))).toBe(600);
  });

  it("leaves the classes that were there before it", () => {
    const el = grid({ declared: 150, natural: [60, 91.2, 70] });
    el.classList.add("lu-tbl-measuring");
    el.children[1]!.classList.add("lu-tbl-measuring-row");
    const classes = () => [el, ...el.children].map((node) => node.className);
    const before = ["lu-tbl-measuring", "row", "row lu-tbl-measuring-row", "row"];
    expect(classes()).toEqual(before);
    expect(measure(el)).toBe(92);
    expect(classes()).toEqual(before);
    // Also when the reading itself fails.
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(() => {
      throw new Error("no layout");
    });
    expect(() => measure(el)).toThrow("no layout");
    expect(classes()).toEqual(before);
  });

  it("reads with no transition on the container, its rows or the column's cells, and gives back what they had", () => {
    const el = grid({ declared: 150, natural: [60, 91.2, 70] });
    const rows = [...el.children] as HTMLElement[];
    const still = [el, ...rows, ...rows.map((row) => row.children[1] as HTMLElement)];
    const state = () => still.map(inlineTransition);
    const read = vi.mocked(Element.prototype.getBoundingClientRect).getMockImplementation()!;
    const seen: string[][] = [];
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      seen.push(state());
      return read.call(this);
    });
    const during = (): void => {
      // The declared width and each row's cell.
      expect(seen).toHaveLength(4);
      for (const transition of seen.flat()) expect(transition).toMatch(/^none\b.* !important$/);
      seen.length = 0;
    };
    expect(measure(el)).toBe(92);
    during();
    for (const node of still) expect(node.style.getPropertyValue("transition")).toBe("");

    el.style.setProperty("transition", "opacity 2s");
    rows[0]!.style.setProperty("transition", "color 1s", "important");
    (rows[1]!.children[1] as HTMLElement).style.setProperty("transition", "width 3s");
    const before = state();
    expect(measure(el)).toBe(92);
    during();
    expect(state()).toEqual(before);

    // Also when the reading itself fails.
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(() => {
      for (const transition of state()) expect(transition).toMatch(/^none\b.* !important$/);
      throw new Error("no layout");
    });
    expect(() => measure(el)).toThrow("no layout");
    expect(state()).toEqual(before);
    expect(el.style.getPropertyValue("--c1")).toBe("320px");
  });

  it("gives back transition longhands, also after a failed reading, when a row is a cell too", () => {
    writeTransitionAsABrowserDoes();
    const el = container.appendChild(document.createElement("div"));
    // The inner row is also the outer row's cell, so it is listed twice.
    el.innerHTML = '<div class="row"><i></i><b class="row"><i></i><b></b></b></div>';
    const outer = el.firstElementChild as HTMLElement;
    const inner = outer.children[1] as HTMLElement;
    const still = [el, outer, inner, inner.children[1] as HTMLElement];
    const rect = vi.mocked(Element.prototype.getBoundingClientRect);
    for (const declarations of OWN_TRANSITIONS) {
      giveTransitions(still, declarations);
      const before = still.map(inlineLonghands);
      const during: string[] = [];
      rect.mockImplementation(() => {
        during.push(...still.map(inlineTransition));
        return new DOMRect(0, 0, 100, 10);
      });
      expect(measure(el)).toBe(100);
      expect(during.length).toBeGreaterThan(0);
      for (const transition of during) expect(transition).toBe("none !important");
      expect(still.map(inlineLonghands)).toEqual(before);

      rect.mockImplementation(() => {
        throw new Error("no layout");
      });
      expect(() => measure(el)).toThrow("no layout");
      expect(still.map(inlineLonghands)).toEqual(before);
    }
  });

  it("falls back when there is nothing to measure", () => {
    expect(measure(null)).toBe(48);
    expect(measure(grid({ declared: 100, natural: [100] }), 5)).toBe(48);
    expect(measure(grid({ declared: 0, natural: [0, 0] }))).toBe(48);
    expect(measure(container.appendChild(document.createElement("div")))).toBe(48);
  });
});
