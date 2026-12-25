// @vitest-environment happy-dom
import fc from "fast-check";
import { act, type ReactElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ariaOf,
  canFocus,
  cx,
  cycleTab,
  dataPropsOf,
  focusablesIn,
  isAnchorClipped,
  mirrorScopeAttributes,
  reducedMotion,
  stateAttributes,
  tabbablesIn,
} from "../src/internal/dom.ts";
import { type PresenceState, usePresence } from "../src/internal/presence.ts";

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mount(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return document.body.appendChild(root);
}
const ids = (items: readonly Element[]) => items.map((el) => el.id);
const byId = (id: string) => document.getElementById(id)!;

function tab(root: HTMLElement | null, shiftKey = false): { handled: boolean; prevented: boolean } {
  const preventDefault = vi.fn();
  const handled = cycleTab({ key: "Tab", shiftKey, preventDefault }, root);
  return { handled, prevented: preventDefault.mock.calls.length > 0 };
}

describe("props", () => {
  it("joins classes, picks the ARIA names and marks state by presence", () => {
    expect(cx("a", false, undefined, "", "b")).toBe("a b");
    expect(ariaOf({ "aria-label": "Close", ...({ id: "x" } as object) })).toEqual({ "aria-label": "Close" });
    expect(stateAttributes({ dirty: true })).toEqual({ "data-dirty": "", "data-size": "md" });
    expect(stateAttributes({ disabled: true, invalid: true, size: "sm" })).toEqual({
      "data-disabled": "",
      "data-invalid": "",
      "data-size": "sm",
    });
  });

  it("picks an app's own data-* props and nothing else", () => {
    const props = Object.assign(Object.create({ "data-inherited": "no" }) as object, {
      "data-testid": "x",
      "data-n": 0,
      "data-off": false,
      dataset: 1,
      id: "y",
    });
    expect(dataPropsOf(props)).toEqual({ "data-testid": "x", "data-n": 0, "data-off": false });
    expect(dataPropsOf({})).toEqual({});
  });
});

describe("canFocus", () => {
  it("rules out only what stops focus(), and leaves the kinds of element to the browser", () => {
    const root = mount(`
      <iframe id="frame"></iframe><video id="video" controls></video><button id="button"></button>
      <div id="minus" tabindex="-1"></div><details><summary id="summary"></summary></details>
      <button id="disabled" disabled></button><input id="hidden-input" type="hidden" />
      <div inert><iframe id="inert"></iframe></div>
      <iframe id="undrawn" style="display: none"></iframe>
      <div style="visibility: hidden"><button id="invisible"></button></div>
      <fieldset disabled><input id="in-fieldset" /></fieldset>
      <details><button id="in-closed"></button></details>
      <div data-lu-focus-exempt><button id="exempt"></button></div>`);
    const able = [...root.querySelectorAll("[id]")].filter(canFocus);
    expect(ids(able)).toEqual(["frame", "video", "button", "minus", "summary"]);
    const button = byId("button");
    button.remove();
    expect(canFocus(button)).toBe(false);
  });
});

// ---------- bug family 3: the tabbable set and the focus trap ----------

type RadioGroup = { kind: "radios"; size: number; checked: number | null };
type Block = { kind: keyof typeof SINGLE } | RadioGroup;

/** One element each: its markup, and whether Tab stops at the element with the id. */
const SINGLE = {
  link: [(id: string) => `<a id="${id}" href="#x">x</a>`, true],
  button: [(id: string) => `<button id="${id}">x</button>`, true],
  textarea: [(id: string) => `<textarea id="${id}"></textarea>`, true],
  select: [(id: string) => `<select id="${id}"><option>x</option></select>`, true],
  tabindex: [(id: string) => `<div id="${id}" tabindex="0">x</div>`, true],
  editable: [(id: string) => `<div id="${id}" contenteditable="true">x</div>`, true],
  summary: [(id: string) => `<details><summary id="${id}">x</summary><button>closed</button></details>`, true],
  openDetails: [(id: string) => `<details open><p>x</p><button id="${id}">x</button></details>`, true],
  legend: [(id: string) => `<fieldset disabled><legend><button id="${id}">x</button></legend><input></fieldset>`, true],
  bareAnchor: [(id: string) => `<a id="${id}">x</a>`, false],
  hiddenInput: [(id: string) => `<input id="${id}" type="hidden" tabindex="0">`, false],
  disabled: [(id: string) => `<button id="${id}" disabled tabindex="0">x</button>`, false],
  fieldset: [(id: string) => `<fieldset disabled><input id="${id}"></fieldset>`, false],
  negative: [(id: string) => `<button id="${id}" tabindex="-1">x</button>`, false],
  inert: [(id: string) => `<div inert><button id="${id}">x</button></div>`, false],
  invisible: [(id: string) => `<div style="visibility: hidden"><button id="${id}">x</button></div>`, false],
  undrawn: [(id: string) => `<div style="display: none"><button id="${id}">x</button></div>`, false],
  closedDetails: [(id: string) => `<details><button id="${id}">x</button></details>`, false],
  exempt: [(id: string) => `<textarea id="${id}" data-lu-focus-exempt></textarea>`, false],
  uneditable: [(id: string) => `<div id="${id}" contenteditable="false">x</div>`, false],
} as const satisfies Record<string, readonly [(id: string) => string, boolean]>;

const singles = Object.keys(SINGLE) as (keyof typeof SINGLE)[];
const radiosArb: fc.Arbitrary<RadioGroup> = fc.integer({ min: 1, max: 4 }).chain((size) =>
  fc.record({
    kind: fc.constant("radios" as const),
    size: fc.constant(size),
    checked: fc.option(fc.integer({ min: 0, max: size - 1 })),
  }),
);
const blockArb: fc.Arbitrary<Block> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constantFrom(...singles) }) },
  { weight: 1, arbitrary: radiosArb },
);

/** The markup, and the stops by the rule in words: one per tabbable element, and a radio group's checked one or all. */
function build(blocks: readonly Block[]): { html: string; stops: string[]; groupOf: Map<string, number> } {
  const stops: string[] = [];
  const groupOf = new Map<string, number>();
  const html = blocks.map((block, i) => {
    if (block.kind !== "radios") {
      const [markup, stop] = SINGLE[block.kind];
      if (stop) stops.push(`b${i}`);
      return markup(`b${i}`);
    }
    return Array.from({ length: block.size }, (_, r) => {
      const id = `b${i}r${r}`;
      groupOf.set(id, i);
      if (block.checked === null || block.checked === r) stops.push(id);
      return `<input type="radio" name="g${i}" id="${id}"${block.checked === r ? " checked" : ""}>`;
    }).join("");
  });
  return { html: html.join(""), stops, groupOf };
}

describe("tabbablesIn and cycleTab", () => {
  it("lists exactly the Tab stops, in document order", () => {
    fc.assert(
      fc.property(fc.array(blockArb, { maxLength: 8 }), (blocks) => {
        document.body.innerHTML = "";
        const { html, stops } = build(blocks);
        expect(ids(tabbablesIn(mount(html)))).toEqual(stops);
      }),
      { numRuns: 150 },
    );
  });

  it("wraps from the effective ends, never in between, so focus never leaves the root", () => {
    const withEnd = fc.tuple(fc.array(blockArb, { maxLength: 6 }), fc.option(radiosArb)).map(([blocks, radios]) =>
      // A trailing radio group is the case that let Tab out of a dialog.
      radios ? [...blocks, radios] : blocks,
    );
    fc.assert(
      fc.property(withEnd, (blocks) => {
        document.body.innerHTML = "";
        const { html, stops, groupOf } = build(blocks);
        fc.pre(stops.length > 0);
        const root = mount(html);
        const outsideGroup = (from: string, rest: string[]) =>
          rest.filter((id) => !groupOf.has(id) || groupOf.get(id) !== groupOf.get(from));
        stops.forEach((from, i) => {
          byId(from).focus();
          const last = outsideGroup(from, stops.slice(i + 1)).length === 0;
          expect(tab(root)).toEqual({ handled: last, prevented: last });
          expect(document.activeElement?.id).toBe(last ? stops[0] : from);

          byId(from).focus();
          const first = outsideGroup(from, stops.slice(0, i)).length === 0;
          expect(tab(root, true)).toEqual({ handled: first, prevented: first });
          expect(document.activeElement?.id).toBe(first ? stops.at(-1) : from);
        });
      }),
      { numRuns: 100 },
    );
  });

  it("wraps from a trailing group's checked first radio, and from an unchecked one that has focus", () => {
    const root = mount(
      '<button id="ok">x</button>' +
        '<input type="radio" name="r" id="r0" checked><input type="radio" name="r" id="r1"><input type="radio" name="r" id="r2">',
    );
    expect(ids(focusablesIn(root))).toEqual(["ok", "r0", "r1", "r2"]);
    expect(ids(tabbablesIn(root))).toEqual(["ok", "r0"]);
    for (const from of ["r0", "r1"]) {
      byId(from).focus();
      expect(tab(root).handled, from).toBe(true);
      expect(document.activeElement?.id, from).toBe("ok");
    }
    expect(tab(root, true).handled).toBe(true);
    expect(document.activeElement?.id).toBe("r0");
  });

  it("keeps radios apart that share a name in two forms, or have none", () => {
    const root = mount(
      '<form><input type="radio" name="r" id="a" checked></form><form><input type="radio" name="r" id="b"></form>' +
        '<input type="radio" id="c" checked><input type="radio" id="d">',
    );
    expect(ids(tabbablesIn(root))).toEqual(["a", "b", "c", "d"]);
  });

  it("collapses a group only onto a checked radio Tab can reach", () => {
    const root = mount(
      '<input type="radio" name="r" id="a" checked disabled><input type="radio" name="r" id="b"><input type="radio" name="r" id="c">',
    );
    expect(ids(tabbablesIn(root))).toEqual(["b", "c"]);
  });

  it("brings focus in from outside, but leaves it on an exempt element", () => {
    const root = mount('<button id="first">x</button><button id="last">x</button>');
    const outside = mount('<button id="out">x</button><textarea id="copy" data-lu-focus-exempt></textarea>');
    byId("out").focus();
    expect(tab(root).handled).toBe(true);
    expect(document.activeElement?.id).toBe("first");
    byId("out").focus();
    tab(root, true);
    expect(document.activeElement?.id).toBe("last");
    byId("copy").focus();
    expect(tab(root)).toEqual({ handled: false, prevented: false });
    expect(outside.contains(document.activeElement)).toBe(true);
  });

  it("starts from the dialog itself, holds Tab when nothing in it takes focus, and ignores other keys", () => {
    const root = mount('<button id="first">x</button><button id="last">x</button>');
    root.tabIndex = -1;
    root.focus();
    expect(tab(root).handled).toBe(false);
    expect(tab(root, true).handled).toBe(true);
    expect(document.activeElement?.id).toBe("last");
    for (const button of root.querySelectorAll("button")) button.disabled = true;
    root.focus();
    expect(tab(root)).toEqual({ handled: true, prevented: true });
    expect(document.activeElement).toBe(root);
    expect(cycleTab({ key: "Enter", shiftKey: false, preventDefault: vi.fn() }, root)).toBe(false);
    expect(tab(null).handled).toBe(false);
  });
});

// ---------- bug family 2: is the anchor still in sight ----------

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
interface Ancestor extends Box {
  readonly position: "static" | "relative" | "absolute" | "fixed";
  readonly overflowX: "visible" | "hidden" | "clip";
  readonly overflowY: "visible" | "hidden" | "clip";
  readonly transform: boolean;
}

const VIEW = { width: 40, height: 30 };

function layOut(el: Element, box: Box): void {
  el.getBoundingClientRect = () => new DOMRect(box.x, box.y, box.width, box.height);
  for (const [name, value] of Object.entries({
    offsetWidth: box.width,
    offsetHeight: box.height,
    clientWidth: box.width,
    clientHeight: box.height,
    clientLeft: 0,
    clientTop: 0,
  }))
    Object.defineProperty(el, name, { configurable: true, value });
}

function viewport(width: number, height: number): void {
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: width });
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: height });
}

/** Nests the ancestors, outermost first, with an anchor inside the last one. */
function nest(ancestors: readonly Partial<Ancestor>[], anchorPosition = "static"): HTMLElement {
  let parent: HTMLElement = document.body;
  for (const a of ancestors) {
    const el = document.createElement("div");
    el.style.position = a.position ?? "static";
    el.style.setProperty("overflow-x", a.overflowX ?? "visible");
    el.style.setProperty("overflow-y", a.overflowY ?? "visible");
    if (a.transform) el.style.transform = "translateX(0px)";
    layOut(el, { x: a.x ?? 0, y: a.y ?? 0, width: a.width ?? 0, height: a.height ?? 0 });
    parent = parent.appendChild(el);
  }
  const anchor = document.createElement("button");
  anchor.style.position = anchorPosition;
  return parent.appendChild(anchor);
}

describe("isAnchorClipped", () => {
  beforeEach(() => viewport(VIEW.width, VIEW.height));
  afterEach(() => {
    const html = document.documentElement as unknown as Record<string, unknown>;
    delete html.clientWidth;
    delete html.clientHeight;
  });

  const coord = fc.integer({ min: -10, max: 45 });
  const extent = fc.integer({ min: 0, max: 30 });
  const box = { x: coord, y: coord, width: extent, height: extent };
  const position = fc.constantFrom("static", "relative", "absolute", "fixed");
  const overflow = fc.constantFrom("visible", "visible", "hidden", "clip");
  const ancestorArb: fc.Arbitrary<Ancestor> = fc
    .record({ ...box, position, overflowX: overflow, overflowY: overflow, transform: fc.boolean() })
    .map((a) => ({ ...a, transform: a.transform && a.x % 3 === 0 }) as Ancestor);

  /** The reference: walk containing blocks by index, then look for one whole pixel of the anchor that no box cuts. */
  function seen(anchor: Box, anchorPosition: string, ancestors: readonly Ancestor[]): boolean {
    const containing = (pos: string, below: number): number => {
      let i = below - 1;
      if (pos === "fixed") while (i >= 0 && !ancestors[i]!.transform) i--;
      if (pos === "absolute") while (i >= 0 && !ancestors[i]!.transform && ancestors[i]!.position === "static") i--;
      return i;
    };
    const chain: Ancestor[] = [];
    for (let i = containing(anchorPosition, ancestors.length); i >= 0; i = containing(ancestors[i]!.position, i)) {
      chain.push(ancestors[i]!);
    }
    const within = (at: number, from: number, size: number) => at >= from && at + 1 <= from + size;
    for (let x = Math.max(0, anchor.x); x < Math.min(VIEW.width, anchor.x + anchor.width); x++) {
      for (let y = Math.max(0, anchor.y); y < Math.min(VIEW.height, anchor.y + anchor.height); y++) {
        if (
          chain.every(
            (c) =>
              (c.overflowX === "visible" || within(x, c.x, c.width)) &&
              (c.overflowY === "visible" || within(y, c.y, c.height)),
          )
        )
          return true;
      }
    }
    return false;
  }

  it("agrees with a pixel-by-pixel reference over random containing-block chains", () => {
    const answers = new Set<boolean>();
    fc.assert(
      fc.property(fc.record(box), position, fc.array(ancestorArb, { maxLength: 4 }), (anchor, pos, ancestors) => {
        document.body.innerHTML = "";
        const clipped = isAnchorClipped(anchor, nest(ancestors, pos));
        answers.add(clipped);
        expect(clipped).toBe(!seen(anchor, pos, ancestors));
      }),
      { numRuns: 500 },
    );
    expect(answers.size).toBe(2);
  });

  const anchor = { x: 10, y: 10, width: 10, height: 10 };
  const away = { x: 0, y: 0, width: 5, height: 5, overflowX: "hidden", overflowY: "hidden" } as const;

  it("does not cut a fixed or absolute anchor by a scroller outside its containing block", () => {
    expect(isAnchorClipped(anchor, nest([away]))).toBe(true);
    expect(isAnchorClipped(anchor, nest([away], "fixed"))).toBe(false);
    expect(isAnchorClipped(anchor, nest([away], "absolute"))).toBe(false);
    expect(isAnchorClipped(anchor, nest([{ ...away, position: "relative" }], "absolute"))).toBe(true);
    expect(isAnchorClipped(anchor, nest([{ ...away, position: "relative" }], "fixed"))).toBe(false);
    expect(isAnchorClipped(anchor, nest([{ ...away, transform: true }], "fixed"))).toBe(true);
  });

  it("counts each axis on its own, and a sliver of 1px as in sight", () => {
    const row = { x: 0, y: 0, width: 30, height: 5, overflowX: "clip" } as const;
    expect(isAnchorClipped(anchor, nest([row]))).toBe(false);
    expect(isAnchorClipped(anchor, nest([{ ...row, overflowY: "clip" }]))).toBe(true);
    expect(isAnchorClipped(anchor, nest([{ ...row, width: 11 }]))).toBe(false);
    expect(isAnchorClipped(anchor, nest([{ ...row, width: 10.5 }]))).toBe(true);
  });

  it("cuts at the padding box, at the scale the box is drawn", () => {
    const el = nest([{ x: 0, y: 0, width: 24, height: 24, overflowX: "hidden", overflowY: "hidden" }]);
    const parent = el.parentElement!;
    // Laid out 12 wide with a 6px border on the left, drawn twice as large: its content starts at 12.
    for (const [name, value] of Object.entries({ offsetWidth: 12, clientLeft: 6, clientWidth: 6 })) {
      Object.defineProperty(parent, name, { configurable: true, value });
    }
    expect(isAnchorClipped({ ...anchor, x: 2 }, el)).toBe(true);
    expect(isAnchorClipped({ ...anchor, x: 4 }, el)).toBe(false);
  });

  it("is true for an anchor that left the page, false without a laid-out viewport, and takes a bare rectangle", () => {
    const gone = document.createElement("button");
    expect(isAnchorClipped(anchor, gone)).toBe(true);
    expect(isAnchorClipped(anchor, null)).toBe(false);
    expect(isAnchorClipped({ ...anchor, y: VIEW.height }, null)).toBe(true);
    viewport(0, 0);
    expect(isAnchorClipped({ x: 0, y: 0, width: 0, height: 0 }, nest([away]))).toBe(false);
    expect(isAnchorClipped(anchor, gone)).toBe(true);
  });
});

// ---------- scope and motion ----------

describe("mirrorScopeAttributes", () => {
  it("copies the anchor's scope onto a layer elsewhere and takes it back when it no longer applies", () => {
    const scope = mount('<button id="anchor">x</button><div id="within"></div>');
    scope.setAttribute("data-ledger-scope", "");
    scope.setAttribute("data-look", "s2-ink");
    scope.setAttribute("data-theme", "dark");
    const layer = mount("");
    layer.setAttribute("data-look-profile", "expressive");
    mirrorScopeAttributes(byId("anchor"), layer);
    expect(layer.getAttributeNames().sort()).toEqual(["data-ledger-scope", "data-look", "data-theme"]);
    expect(layer.getAttribute("data-look")).toBe("s2-ink");

    mirrorScopeAttributes(byId("anchor"), byId("within"));
    expect(byId("within").getAttributeNames()).toEqual(["id"]);
    mirrorScopeAttributes(null, layer);
    expect(layer.getAttributeNames()).toEqual([]);
    expect(() => mirrorScopeAttributes(scope, null)).not.toThrow();
  });
});

function reduceMotion(matches: boolean): void {
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches, media: query }) as MediaQueryList);
}

it("reducedMotion reads the system setting, and is false where asking throws", () => {
  reduceMotion(true);
  expect(reducedMotion()).toBe(true);
  vi.spyOn(window, "matchMedia").mockImplementation(() => {
    throw new Error("no media queries");
  });
  expect(reducedMotion()).toBe(false);
});

// ---------- usePresence ----------

/** What `Surface` got from usePresence, one entry per render. */
let states: PresenceState[] = [];

function Surface(props: { open: boolean; duration?: string; fallback?: number }): ReactElement | null {
  const ref = useRef<HTMLDivElement>(null);
  const { mounted, state } = usePresence({ open: props.open, ref, exitFallbackMs: props.fallback });
  states.push(state);
  if (!mounted) return null;
  return (
    <div ref={ref} id="surface" data-state={state} style={{ transitionDuration: props.duration ?? "0.15s" }}>
      <button type="button" id="child">
        x
      </button>
    </div>
  );
}

describe("usePresence", () => {
  let root: Root | undefined;
  let container: HTMLElement;
  const show = (element: ReactElement) => act(() => root?.render(element));
  const surface = () => document.getElementById("surface");
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  const endTransition = (el: Element, pseudoElement = "") =>
    act(() => {
      el.dispatchEvent(Object.assign(new Event("transitionend", { bubbles: true }), { pseudoElement }));
    });

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
    reduceMotion(false);
    states = [];
    container = mount("");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
  });

  it("goes opening, open, closing, and unmounts at the surface's own transitionend", () => {
    show(<Surface open={false} />);
    expect(surface()).toBeNull();
    show(<Surface open />);
    expect(surface()?.dataset.state).toBe("opening");
    advance(20);
    expect(surface()?.dataset.state).toBe("open");
    show(<Surface open={false} />);
    expect(surface()?.dataset.state).toBe("closing");
    endTransition(surface()!);
    expect(surface()).toBeNull();
    expect(states.filter((state, i) => state !== states[i - 1])).toEqual(["closing", "opening", "open", "closing"]);
  });

  it("stays mounted when a child's transition ends, or one of its own pseudo-elements'", () => {
    show(<Surface open />);
    advance(20);
    show(<Surface open={false} />);
    endTransition(byId("child"));
    endTransition(surface()!, "::after");
    expect(surface()?.dataset.state).toBe("closing");
    advance(179);
    expect(surface()).not.toBeNull();
    advance(1);
    expect(surface()).toBeNull();
  });

  it("waits as long as it is told to", () => {
    show(<Surface open fallback={400} />);
    show(<Surface open={false} fallback={400} />);
    advance(399);
    expect(surface()).not.toBeNull();
    advance(1);
    expect(surface()).toBeNull();
  });

  it("unmounts at once without a transition or with reduced motion", () => {
    show(<Surface open duration="0s, 0ms" />);
    show(<Surface open={false} duration="0s, 0ms" />);
    expect(surface()).toBeNull();
    reduceMotion(true);
    show(<Surface open />);
    show(<Surface open={false} />);
    expect(surface()).toBeNull();
  });

  it("opens again from the middle of closing, and the old timer does not close it", () => {
    show(<Surface open />);
    advance(20);
    show(<Surface open={false} />);
    advance(100);
    show(<Surface open />);
    advance(500);
    expect(surface()?.dataset.state).toBe("open");
    endTransition(surface()!);
    expect(surface()?.dataset.state).toBe("open");
  });

  it("renders an open surface on a server", () => {
    expect(renderToString(<Surface open />)).toContain('data-state="opening"');
    expect(renderToString(<Surface open={false} />)).toBe("");
  });
});
