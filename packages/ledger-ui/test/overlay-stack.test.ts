// @vitest-environment happy-dom
// Bug family 1: one stack for every overlay (order, containment, Escape, focus return, scroll lock), driven by random
// traces against a plain reference model. Bug family 2: clipping, the opening gesture's grace, and placement.
// The modules are read directly: the controls entry exports them once the React half uses them.
import { positionPopup } from "@n-uf/placement/popup";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createOverlayCoordinator,
  createOverlayStack,
  type OverlayCloseReason,
  type OverlayCoordinator,
  type OverlayRegistration,
  overlayScrimZIndex,
  overlaySurfaceZIndex,
  overlayTooltipZIndex,
} from "../src/controls/overlay-stack.ts";
import {
  isRectClipped,
  type OutsidePointerInput,
  type PopupAlign,
  type PopupRect,
  type PopupSide,
  placePopupRect,
  shouldIgnoreOutsidePointer,
  VIEWPORT_MARGIN,
} from "../src/controls/popup-model.ts";

const EXIT_MS = 180;

/** The number a browser would make of the z-index expressions, with both tokens at their defaults. */
function zOf(css: string): number {
  const slot = /^calc\(var\(--lu-z-popup, 200\) \+ (\d+)\)$/.exec(css);
  if (slot) return 200 + Number(slot[1]);
  const tip = /^calc\(max\(var\(--lu-z-tooltip, 300\), var\(--lu-z-popup, 200\) \+ (\d+)\)\)$/.exec(css);
  if (tip) return Math.max(300, 200 + Number(tip[1]));
  throw new Error(`not a z-index of the stack: ${css}`);
}

function pressEscape(target: EventTarget = document.activeElement ?? document.body, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

function button(parent: Element = document.body): HTMLButtonElement {
  return parent.appendChild(document.createElement("button"));
}

function layer(id: string, attribute = "data-lu-overlay"): HTMLElement {
  const el = document.createElement("div");
  el.setAttribute(attribute, id);
  document.body.append(el);
  return el;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

/** Where focus is, by name: "opener", "input", "in:<id>" for an overlay's own button, or null for nowhere. */
type Spot = string | null;

interface ModelLayer {
  readonly id: string;
  parent: string | null;
  busy: boolean;
  readonly modal: boolean;
  readonly escapable: boolean;
  readonly declines: boolean;
  readonly anchor: string;
  readonly before: Spot;
  closing: null | { left: number } | { declined: { from: Spot; to: Spot } | null };
}

/** What should be true, in the plainest form: the overlays bottom to top, a tooltip, and where focus is. */
class Model {
  layers: ModelLayer[] = [];
  tooltip = false;
  focus: Spot = "opener";
  count = 0;

  within(root: string, id: string | null): boolean {
    for (let at = id; at !== null; at = this.layers.find((l) => l.id === at)?.parent ?? null) {
      if (at === root) return true;
    }
    return false;
  }

  close(target: ModelLayer, reason: OverlayCloseReason, asked: boolean): void {
    const from = this.focus;
    const to = reason === "outside" ? null : this.returnSpot(target, reason);
    if (to !== null) this.focus = to;
    target.closing = asked && target.declines ? { declined: to === null ? null : { from, to } } : { left: EXIT_MS };
  }

  /** A press on `spot` closes what doesn't hold it, and settles focus there: no declined close moves it later. */
  press(spot: string): void {
    const hit = spot.startsWith("in:") ? spot.slice(3) : null;
    for (const l of this.layers) {
      if (l.closing && "declined" in l.closing) l.closing.declined = null;
      if (!l.closing && !l.busy && !this.within(l.id, hit)) this.close(l, "outside", true);
    }
    this.focus = spot;
  }

  returnSpot(target: ModelLayer, reason: OverlayCloseReason): Spot {
    const lost = this.focus === null && (reason === "escape" || target.modal);
    const inside = (spot: Spot) => spot?.startsWith("in:") === true && this.within(target.id, spot.slice(3));
    const exists = (spot: Spot) => !spot?.startsWith("in:") || this.layers.some((l) => `in:${l.id}` === spot);
    if (!lost && !inside(this.focus)) return null;
    const above = this.layers.slice(this.layers.indexOf(target) + 1);
    if (above.some((l) => l.closing === null && !this.within(target.id, l.id))) return null;
    return [target.before, target.anchor].find((spot) => spot !== null && exists(spot) && !inside(spot)) ?? null;
  }

  advance(ms: number): void {
    for (const l of this.layers) {
      if (!l.closing || !("declined" in l.closing)) continue;
      const undo = l.closing.declined;
      l.closing = null;
      if (undo && this.focus === undo.to) this.focus = undo.from;
    }
    for (const l of [...this.layers]) {
      if (!l.closing || !("left" in l.closing)) continue;
      l.closing.left -= ms;
      if (l.closing.left > 0) continue;
      this.layers = this.layers.filter((other) => other !== l);
      for (const child of this.layers) if (child.parent === l.id) child.parent = l.parent;
      if (this.focus === `in:${l.id}`) this.focus = null;
    }
  }
}

/** Overlays as an app would own them: a close takes 180 ms to leave, and an owner may decline. */
class Page {
  readonly stack: OverlayCoordinator = createOverlayCoordinator();
  readonly opener = button();
  readonly input = document.body.appendChild(document.createElement("input"));
  readonly owners = new Map<string, { el: HTMLElement; button: HTMLButtonElement; close: () => void }>();
  readonly closes: string[] = [];
  tooltip = false;
  heardByPage = 0;
  private readonly onPageKey = () => {
    this.heardByPage++;
  };
  private readonly dropTooltip: () => void;

  constructor() {
    this.opener.focus();
    window.addEventListener("keydown", this.onPageKey);
    this.dropTooltip = this.stack.setTooltipDismisser(() => {
      const shown = this.tooltip;
      this.tooltip = false;
      return shown;
    });
  }

  /** Puts the element in the page, and returns what registers it. */
  mount(l: ModelLayer): () => void {
    const el = layer(l.id, l.modal ? "data-lu-overlay" : "data-lu-popup");
    const own = button(el);
    const anchor = this.at(l.anchor)!;
    let open = true;
    let leave = () => {};
    const close = () => {
      open = false;
      setTimeout(() => {
        leave();
        el.remove();
        this.owners.delete(l.id);
      }, EXIT_MS);
    };
    this.owners.set(l.id, { el, button: own, close });
    return () => {
      leave = this.stack.register({
        id: l.id,
        anchor: () => anchor,
        busy: l.busy,
        modal: l.modal,
        closeOnEscape: l.escapable,
        isOpen: () => open,
        onClose: () => {
          this.closes.push(l.id);
          if (!l.declines) close();
        },
      });
    };
  }

  at(spot: Spot): HTMLElement | null {
    if (spot === "opener") return this.opener;
    if (spot === "input") return this.input;
    return spot === null ? null : (this.owners.get(spot.slice(3))?.button ?? null);
  }

  /** What the popup engine does with a press: every open overlay that doesn't hold the target closes. */
  press(target: HTMLElement): void {
    target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    for (const node of this.stack.nodes()) {
      if (node.state === "open" && !this.stack.containsTarget(node.id, target)) {
        this.stack.requestClose(node.id, "outside");
      }
    }
    target.focus();
  }

  leave(): void {
    for (const owner of [...this.owners.values()]) owner.close();
    vi.advanceTimersByTime(EXIT_MS);
    this.dropTooltip();
    const heard = this.heardByPage;
    expect(pressEscape(document.body).defaultPrevented).toBe(false);
    expect(this.heardByPage).toBe(heard + 1);
    expect(document.body.style.overflow).toBe("");
    window.removeEventListener("keydown", this.onPageKey);
    document.body.innerHTML = "";
  }
}

function check(model: Model, page: Page): void {
  const nodes = page.stack.nodes();
  expect(nodes.map((n) => [n.id, n.parentId, n.state, n.busy])).toEqual(
    model.layers.map((l) => [l.id, l.parent, l.closing ? "closing" : "open", l.busy]),
  );
  let below = 200;
  for (const node of nodes) {
    expect(zOf(overlayScrimZIndex(node.seq))).toBeGreaterThan(below);
    expect(zOf(overlaySurfaceZIndex(node.seq))).toBeGreaterThan(zOf(overlayScrimZIndex(node.seq)));
    below = zOf(overlaySurfaceZIndex(node.seq));
    if (node.parentId !== null) expect(node.seq).toBeGreaterThan(page.stack.seqOf(node.parentId)!);
  }
  expect(zOf(overlayTooltipZIndex(page.stack.topSeq()))).toBeGreaterThanOrEqual(Math.max(300, below + 1));
  for (const root of model.layers) {
    for (const l of model.layers) {
      expect(page.stack.containsTarget(root.id, page.at(`in:${l.id}`))).toBe(model.within(root.id, l.id));
    }
    expect(page.stack.containsTarget(root.id, page.input)).toBe(false);
  }
  expect(document.body.style.overflow).toBe(model.layers.some((l) => l.modal) ? "hidden" : "");
  expect(document.activeElement).toBe(page.at(model.focus) ?? document.body);
}

type Step = fc.Command<Model, Page>;

function step(name: string, applies: (model: Model) => boolean, body: (model: Model, page: Page) => void): Step {
  return {
    check: (model) => applies(model),
    run: (model, page) => {
      body(model, page);
      check(model, page);
    },
    toString: () => name,
  };
}

const some = (model: Model) => model.layers.length > 0;
const pick = (model: Model, n: number) => model.layers[n % model.layers.length]!;

interface OpenChoice {
  readonly from: number | null;
  readonly modal: boolean;
  readonly busy: boolean;
  readonly escapable: boolean;
  readonly declines: boolean;
  readonly takesFocus: boolean;
}

function newLayer(model: Model, choice: OpenChoice, parent: string | null): ModelLayer {
  const { modal, busy, escapable, declines } = choice;
  const anchor = parent === null ? "opener" : `in:${parent}`;
  return {
    id: `o${model.count++}`,
    parent,
    busy,
    modal,
    escapable,
    declines,
    anchor,
    before: model.focus,
    closing: null,
  };
}

const openChoice: fc.Arbitrary<OpenChoice> = fc.record({
  from: fc.option(fc.nat(9), { freq: 3 }),
  modal: fc.boolean(),
  busy: fc.integer({ min: 0, max: 3 }).map((n) => n === 0),
  escapable: fc.integer({ min: 0, max: 5 }).map((n) => n > 0),
  declines: fc.integer({ min: 0, max: 4 }).map((n) => n === 0),
  takesFocus: fc.boolean(),
});

const steps = [
  openChoice.map((choice) =>
    step(
      `open(${JSON.stringify(choice)})`,
      () => true,
      (model, page) => {
        const parent = choice.from === null || !some(model) ? null : pick(model, choice.from).id;
        const l = newLayer(model, choice, parent);
        page.mount(l)();
        model.layers.push(l);
        if (choice.takesFocus) {
          model.focus = `in:${l.id}`;
          page.at(model.focus)?.focus();
        }
      },
    ),
  ),
  // React runs a child's effects first: the popup inside a new modal registers before the modal does.
  openChoice.map((choice) =>
    step(
      `openWithChild(${JSON.stringify(choice)})`,
      () => true,
      (model, page) => {
        const outer = newLayer(model, choice, null);
        const inner = newLayer(model, { ...choice, modal: false }, outer.id);
        const registerOuter = page.mount(outer);
        page.mount(inner)();
        registerOuter();
        model.layers.push(outer, inner);
      },
    ),
  ),
  fc.tuple(fc.nat(9), fc.boolean()).map(([n, busy]) =>
    step(`setBusy(${n}, ${busy})`, some, (model, page) => {
      const target = pick(model, n);
      target.busy = busy;
      page.stack.update(target.id, { busy });
    }),
  ),
  fc.constant(
    step(
      "showTooltip",
      () => true,
      (model, page) => {
        model.tooltip = true;
        page.tooltip = true;
      },
    ),
  ),
  fc.constant(
    step(
      "escape",
      () => true,
      (model, page) => {
        const heard = page.heardByPage;
        const closed = page.closes.length;
        const top = model.layers.at(-1);
        const closes = !model.tooltip && top && !top.closing && !top.busy && top.escapable;
        const passes = !model.tooltip && (!top || (!top.closing && !top.busy && !top.escapable));
        const event = pressEscape();
        expect(event.defaultPrevented).toBe(!passes);
        expect(page.heardByPage - heard).toBe(passes ? 1 : 0);
        expect(page.closes.slice(closed)).toEqual(closes ? [top.id] : []);
        if (model.tooltip) model.tooltip = false;
        else if (closes) model.close(top, "escape", true);
        expect(page.tooltip).toBe(false);
      },
    ),
  ),
  fc.nat(9).map((n) =>
    step(`pressInside(${n})`, some, (model, page) => {
      const hit = `in:${pick(model, n).id}`;
      page.press(page.at(hit)!);
      model.press(hit);
    }),
  ),
  // Rule (c): the press lands on another field, everything closes and leaves, and the field keeps the focus.
  fc.boolean().map((settle) =>
    step(
      `pressOutside(${settle})`,
      () => true,
      (model, page) => {
        page.press(page.input);
        model.press("input");
        if (!settle) return;
        check(model, page);
        vi.advanceTimersByTime(200);
        model.advance(200);
        expect(document.activeElement).toBe(page.input);
      },
    ),
  ),
  // The owner closes it without being asked, wherever it stands and even while busy.
  fc.nat(9).map((n) =>
    step(`ownerCloses(${n})`, some, (model, page) => {
      const target = pick(model, n);
      const wasOpen = !target.closing;
      if (wasOpen) {
        page.owners.get(target.id)!.close();
        model.close(target, "programmatic", false);
      }
      expect(page.stack.markClosing(target.id)).toBe(wasOpen);
    }),
  ),
  fc.constantFrom(0, 1, 60, 179, 180, 400).map((ms) =>
    step(
      `advance(${ms})`,
      () => true,
      (model, page) => {
        vi.advanceTimersByTime(ms);
        model.advance(ms);
        expect(page.stack.nodes()).toHaveLength(model.layers.length);
      },
    ),
  ),
];

describe("overlay stack", () => {
  it("keeps order, containment, single-layer Escape, focus and the scroll lock over any trace", () => {
    fc.assert(
      fc.property(fc.commands(steps, { maxCommands: 40, size: "max" }), (commands) => {
        const page = new Page();
        try {
          fc.modelRun(() => ({ model: new Model(), real: page }), commands);
        } finally {
          page.leave();
        }
      }),
      { numRuns: 300 },
    );
  });

  it("the pure model holds a forest whose slots follow containment, whatever is added, adopted or removed", () => {
    const op = fc.record({ kind: fc.constantFrom("add", "remove", "adopt"), a: fc.nat(7), b: fc.nat(8) });
    fc.assert(
      fc.property(fc.array(op, { maxLength: 40 }), (ops) => {
        const stack = createOverlayStack();
        for (const { kind, a, b } of ops) {
          if (kind === "add") stack.add(`n${a}`, b === 8 ? null : `n${b}`);
          else if (kind === "remove") stack.remove(`n${a}`);
          else stack.adopt(`n${a}`, `n${b}`);
          const nodes = stack.nodes();
          expect(new Set(nodes.map((n) => n.seq)).size).toBe(nodes.length);
          expect(stack.topSeq()).toBe(nodes.at(-1)?.seq ?? 0);
          for (const node of nodes) {
            if (node.parentId === null) continue;
            expect(stack.get(node.parentId)!.seq).toBeLessThan(node.seq);
            expect(stack.isInSubtree(node.parentId, node.id)).toBe(true);
            expect(stack.isInSubtree(node.id, node.parentId)).toBe(false);
          }
          const top = nodes.at(-1);
          expect(stack.resolveEscape()).toEqual(top ? { action: "close", id: top.id } : { action: "none" });
        }
      }),
    );
  });

  it("starts at the slots above --lu-z-popup, and starts over once empty", () => {
    const stack = createOverlayStack();
    expect(zOf(overlayTooltipZIndex(stack.topSeq()))).toBe(300);
    const drawer = stack.add("drawer", null);
    const list = stack.add("list", "drawer");
    expect([drawer.seq, list.seq].map((seq) => zOf(overlaySurfaceZIndex(seq)))).toEqual([203, 205]);
    expect([drawer.seq, list.seq].map((seq) => zOf(overlayScrimZIndex(seq)))).toEqual([202, 204]);
    expect(zOf(overlayTooltipZIndex(80))).toBe(362);
    stack.remove("drawer");
    stack.remove("list");
    expect(stack.add("next", null).seq).toBe(1);
  });

  it("leaves a flag alone when its new value is undefined", () => {
    const stack = createOverlayStack();
    stack.add("a", null, { busy: true, closeOnEscape: undefined });
    expect(stack.get("a")).toMatchObject({ busy: true, modal: false, closeOnEscape: true });
    expect(stack.patch("a", { busy: undefined, closeOnEscape: undefined })).toBe(false);
    expect(stack.patch("a", { busy: false })).toBe(true);
    expect(stack.get("a")?.busy).toBe(false);
  });
});

describe("overlay coordinator", () => {
  let stack: OverlayCoordinator;
  let leaves: (() => void)[];
  beforeEach(() => {
    stack = createOverlayCoordinator();
    leaves = [];
  });
  afterEach(() => {
    for (const leave of leaves) leave();
  });

  /** Registers an overlay that closes when asked, unless told otherwise. */
  function open(id: string, more: Partial<OverlayRegistration> = {}): { reasons: OverlayCloseReason[] } {
    const reasons: OverlayCloseReason[] = [];
    let shown = true;
    leaves.push(
      stack.register({
        id,
        isOpen: () => shown,
        onClose: (reason) => {
          reasons.push(reason);
          shown = false;
        },
        ...more,
      }),
    );
    return { reasons };
  }

  it("an Escape it takes reaches no other listener, on the document or past it", () => {
    const heard = vi.fn();
    layer("a");
    const { reasons } = open("a");
    document.addEventListener("keydown", heard, true);
    window.addEventListener("keydown", heard);
    pressEscape();
    // Closing now: the second press is swallowed too, and asks nobody.
    expect(pressEscape().defaultPrevented).toBe(true);
    expect(heard).not.toHaveBeenCalled();
    expect(reasons).toEqual(["escape"]);
    document.removeEventListener("keydown", heard, true);
    window.removeEventListener("keydown", heard);
  });

  it("leaves other keys and an input method's Escape alone", () => {
    const { reasons } = open("a");
    const composing = pressEscape(document.body, { isComposing: true });
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    document.body.dispatchEvent(enter);
    expect([composing.defaultPrevented, enter.defaultPrevented]).toEqual([false, false]);
    expect(reasons).toEqual([]);
  });

  it("busy stops Escape and a press outside, and not the owner's own close", () => {
    const { reasons } = open("a", { busy: true });
    expect(pressEscape().defaultPrevented).toBe(true);
    expect(stack.requestClose("a", "outside")).toBe(false);
    expect(reasons).toEqual([]);
    expect(stack.requestClose("a")).toBe(true);
    expect(stack.requestClose("a")).toBe(false);
    expect(reasons).toEqual(["programmatic"]);
    expect(stack.requestClose("gone")).toBe(false);
  });

  it("returns focus before the close call ends: to focusReturn, else what had it, else the anchor", () => {
    const [chosen, previous, anchor] = [button(), button(), button()];
    const inside = button(layer("a"));
    const closeFrom = (more: Partial<OverlayRegistration>, before: HTMLElement | null): Element | null => {
      (document.activeElement as HTMLElement | null)?.blur();
      before?.focus();
      open("a", { anchor: () => anchor, ...more });
      inside.focus();
      stack.requestClose("a");
      return document.activeElement;
    };
    expect(closeFrom({ focusReturn: () => chosen }, previous)).toBe(chosen);
    expect(closeFrom({}, previous)).toBe(previous);
    expect(closeFrom({ focusReturn: () => null }, null)).toBe(anchor);
    // An autofocus had moved focus inside before registration.
    expect(closeFrom({}, inside)).toBe(anchor);
    expect(closeFrom({ restoreFocus: false }, previous)).toBe(inside);
    previous.focus();
    open("a", { focusReturn: () => chosen });
    inside.focus();
    chosen.remove();
    stack.requestClose("a");
    expect(document.activeElement).toBe(previous);
  });

  it("gives lost focus a place after Escape and after a modal, and leaves an idle page alone otherwise", () => {
    const anchor = button();
    const closed = (modal: boolean, close: () => void): Element | null => {
      open("a", { modal, anchor: () => anchor });
      (document.activeElement as HTMLElement | null)?.blur();
      close();
      return document.activeElement;
    };
    expect(closed(false, () => pressEscape(document.body))).toBe(anchor);
    expect(closed(true, () => stack.requestClose("a"))).toBe(anchor);
    expect(closed(false, () => stack.requestClose("a"))).toBe(document.body);
    expect(closed(true, () => stack.requestClose("a", "outside"))).toBe(document.body);
    // Declined: it was nowhere, and is nowhere again.
    open("a", { anchor: () => anchor, isOpen: () => true, onClose: () => {} });
    pressEscape(document.body);
    expect(document.activeElement).toBe(anchor);
    vi.advanceTimersByTime(0);
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus to an owner that moves it, or opens something else, in answer to the close", () => {
    const opener = button();
    const row = button();
    const inside = button(layer("popover"));
    opener.focus();
    open("popover", { onClose: () => row.focus() });
    inside.focus();
    pressEscape();
    expect(document.activeElement).toBe(row);

    opener.focus();
    open("popover", {
      onClose: () => {
        layer("dialog");
        open("dialog");
      },
    });
    inside.focus();
    pressEscape();
    expect(document.activeElement).toBe(inside);
    expect(stack.nodes().map((n) => [n.id, n.state])).toEqual([
      ["popover", "closing"],
      ["dialog", "open"],
    ]);
  });

  it("an owner that throws, or declines, has an open overlay again a task later", () => {
    const opener = button();
    const inside = button(layer("a"));
    opener.focus();
    open("a", {
      isOpen: () => true,
      onClose: () => {
        throw new Error("no");
      },
    });
    inside.focus();
    expect(() => stack.requestClose("a")).toThrow("no");
    vi.advanceTimersByTime(0);
    expect(stack.nodes()[0]?.state).toBe("open");
    open("a", { isOpen: () => true, onClose: () => {} });
    opener.focus();
    open("a", { isOpen: () => true, onClose: () => {} });
    inside.focus();
    stack.requestClose("a");
    expect(document.activeElement).toBe(opener);
    vi.advanceTimersByTime(0);
    expect(stack.nodes()[0]?.state).toBe("open");
    expect(document.activeElement).toBe(inside);
  });

  it("a press before the owner declines settles focus, even on the element it was just given back to", () => {
    const opener = button();
    const inside = button(layer("a"));
    opener.focus();
    open("a", { isOpen: () => true, onClose: () => {} });
    inside.focus();
    pressEscape();
    expect(document.activeElement).toBe(opener);
    opener.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    vi.advanceTimersByTime(0);
    expect(stack.nodes()[0]?.state).toBe("open");
    expect(document.activeElement).toBe(opener);
  });

  it("opened again while closing, it starts afresh, and the first registration's end changes nothing", () => {
    open("a", { modal: true });
    open("b");
    stack.requestClose("a");
    open("a", { modal: true });
    leaves[0]!();
    vi.advanceTimersByTime(0);
    expect(stack.nodes().map((n) => [n.id, n.state])).toEqual([
      ["b", "open"],
      ["a", "open"],
    ]);
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("an open popup inside a drawer that becomes an overlay rises above it, and subscribers hear of it", () => {
    const drawer = document.body.appendChild(document.createElement("aside"));
    const trigger = button(drawer);
    open("list", { anchor: () => trigger });
    const heard: (number | null)[] = [];
    const stop = stack.subscribe(() => heard.push(stack.seqOf("list")));
    drawer.setAttribute("data-lu-overlay", "drawer");
    open("drawer");
    expect(stack.nodes().map((n) => [n.id, n.parentId])).toEqual([
      ["drawer", null],
      ["list", "drawer"],
    ]);
    expect(heard).toEqual([3]);
    stop();
    stack.update("list", { busy: true });
    expect(heard).toHaveLength(1);
  });

  it("finds the innermost registered overlay, past an unknown one, from an element or a text node", () => {
    const outer = layer("outer");
    const inner = outer.appendChild(document.createElement("div"));
    inner.setAttribute("data-lu-popup", "unknown");
    const text = inner.appendChild(document.createTextNode("x"));
    open("outer");
    open("child", { parentId: "outer" });
    open("stray", { parentId: "unknown" });
    expect([inner, text, document, window, null].map((target) => stack.overlayIdOf(target))).toEqual([
      "outer",
      "outer",
      null,
      null,
      null,
    ]);
    expect(stack.isInSubtree("outer", "child")).toBe(true);
    expect(stack.isInSubtree("outer", "stray")).toBe(false);
  });

  it("locks the body once for several modals, pads it by the scrollbar, and puts its own styles back", () => {
    document.body.style.overflow = "auto";
    document.body.style.paddingRight = "5px";
    vi.spyOn(document.documentElement, "clientWidth", "get").mockImplementation(() =>
      document.body.style.overflow === "hidden" ? 1000 : 985,
    );
    const style = () => [document.body.style.overflow, document.body.style.paddingRight];
    open("popup");
    expect(style()).toEqual(["auto", "5px"]);
    open("a", { modal: true });
    open("b", { modal: true });
    expect(style()).toEqual(["hidden", "20px"]);
    leaves[1]!();
    expect(style()).toEqual(["hidden", "20px"]);
    stack.update("b", { modal: false });
    expect(style()).toEqual(["auto", "5px"]);
    document.body.removeAttribute("style");
  });

  it("does nothing with no document", () => {
    const server = createOverlayCoordinator(() => null);
    const leave = server.register({ id: "a", modal: true, isOpen: () => false, onClose: () => {} });
    expect(server.requestClose("a")).toBe(true);
    leave();
    expect(server.nodes()).toEqual([]);
  });
});

describe("isRectClipped", () => {
  const span = (min: number, max: number) => fc.integer({ min, max });
  const rect = fc.record({ x: span(-20, 40), y: span(-20, 40), width: span(0, 25), height: span(0, 25) });
  const everyX = { x: Number.NEGATIVE_INFINITY, width: Number.POSITIVE_INFINITY };
  const everyY = { y: Number.NEGATIVE_INFINITY, height: Number.POSITIVE_INFINITY };
  const clip = fc.oneof(
    rect,
    rect.map((r) => ({ ...r, ...everyX })),
    rect.map((r) => ({ ...r, ...everyY })),
  );

  it("agrees with counting the pixels left in view", () => {
    const inside = (at: number, start: number, length: number) => at >= start && (at < start + length || length > 1e9);
    fc.assert(
      fc.property(rect, fc.array(clip, { minLength: 1, maxLength: 4 }), (anchor, clips) => {
        let visible = 0;
        for (let x = anchor.x; x < anchor.x + anchor.width; x++) {
          for (let y = anchor.y; y < anchor.y + anchor.height; y++) {
            if (clips.every((c) => inside(x, c.x, c.width) && inside(y, c.y, c.height))) visible++;
          }
        }
        expect(isRectClipped(anchor, clips)).toBe(visible === 0);
      }),
      { numRuns: 500 },
    );
  });

  it("keeps a partly scrolled anchor, drops one with under a pixel left, and clips nothing with no clip", () => {
    const anchor = { x: 10, y: 10, width: 100, height: 40 };
    const pane = (height: number): PopupRect => ({ x: 0, y: 0, width: 200, height });
    expect(isRectClipped(anchor, [pane(11)])).toBe(false);
    expect(isRectClipped(anchor, [pane(10.9)])).toBe(true);
    expect(isRectClipped(anchor, [{ ...pane(5), ...everyY }])).toBe(false);
    expect(isRectClipped({ x: 0, y: 0, width: 0, height: 0 }, [])).toBe(false);
  });
});

describe("shouldIgnoreOutsidePointer", () => {
  const input = fc
    .record({
      openedAt: fc.integer({ min: 0, max: 5000 }),
      since: fc.integer({ min: 0, max: 1500 }),
      stampLead: fc.integer({ min: -5, max: 1500 }),
      openGraceMs: fc.constantFrom(0, 1, 400, 700),
      openingPointerId: fc.option(fc.integer({ min: 1, max: 3 })),
      eventPointerId: fc.option(fc.integer({ min: 1, max: 3 })),
      anchorRect: fc.record({
        x: fc.integer({ min: -50, max: 500 }),
        y: fc.integer({ min: -50, max: 500 }),
        width: fc.integer({ min: 0, max: 60 }),
        height: fc.integer({ min: 0, max: 60 }),
      }),
      dx: fc.integer({ min: -30, max: 90 }),
      dy: fc.integer({ min: -30, max: 90 }),
      slopPx: fc.option(fc.integer({ min: 0, max: 30 }), { nil: undefined }),
    })
    .map(({ since, stampLead, dx, dy, ...rest }) => ({
      ...rest,
      openedEventTimeStamp: 1000,
      eventTimeStamp: 1000 + stampLead,
      now: rest.openedAt + since,
      clientPoint: { x: rest.anchorRect.x + dx, y: rest.anchorRect.y + dy },
    }));

  /** The squared distance to the nearest whole pixel of the anchor, by looking at each. */
  function distance2(point: { x: number; y: number }, rect: PopupRect): number {
    let best = Number.POSITIVE_INFINITY;
    for (let x = rect.x; x <= rect.x + rect.width; x++) {
      for (let y = rect.y; y <= rect.y + rect.height; y++) {
        best = Math.min(best, (x - point.x) ** 2 + (y - point.y) ** 2);
      }
    }
    return best;
  }

  it("ignores the opening event always, and a later press only in the grace and within the slop of the anchor", () => {
    fc.assert(
      fc.property(input, (at) => {
        const ignored = shouldIgnoreOutsidePointer(at);
        const near = distance2(at.clientPoint, at.anchorRect) <= (at.slopPx ?? 12) ** 2;
        if (at.eventTimeStamp <= at.openedEventTimeStamp) expect(ignored).toBe(true);
        // A press farther away is meant, even at once and with the pointer that opened it: a mouse keeps one id.
        else if (!near) expect(ignored).toBe(false);
        else expect(ignored).toBe(at.now - at.openedAt < at.openGraceMs);
      }),
      { numRuns: 1000 },
    );
  });

  it("goes by the pointer's id when there is nothing to measure", () => {
    const at: OutsidePointerInput = {
      openedAt: 0,
      openedEventTimeStamp: 0,
      openingPointerId: 7,
      eventTimeStamp: 50,
      now: 50,
      eventPointerId: 7,
      openGraceMs: 700,
      clientPoint: null,
      anchorRect: { x: 0, y: 0, width: 10, height: 10 },
    };
    expect(shouldIgnoreOutsidePointer(at)).toBe(true);
    expect(shouldIgnoreOutsidePointer({ ...at, clientPoint: { x: 500, y: 0 }, anchorRect: null })).toBe(true);
    expect(shouldIgnoreOutsidePointer({ ...at, eventPointerId: 8 })).toBe(false);
    expect(shouldIgnoreOutsidePointer({ ...at, openingPointerId: null, eventPointerId: null })).toBe(false);
    expect(shouldIgnoreOutsidePointer({ ...at, now: 700 })).toBe(false);
  });
});

describe("placePopupRect: center, preferSide and offset", () => {
  const anchorRect = fc.record({
    x: fc.integer({ min: -200, max: 1600 }),
    y: fc.integer({ min: -200, max: 1200 }),
    width: fc.integer({ min: 0, max: 400 }),
    height: fc.integer({ min: 0, max: 60 }),
  });
  const size = fc.record({ width: fc.integer({ min: 1, max: 600 }), height: fc.integer({ min: 1, max: 600 }) });
  const viewport = fc.record({
    width: fc.integer({ min: 200, max: 1600 }),
    height: fc.integer({ min: 200, max: 1200 }),
  });
  const align = fc.constantFrom<PopupAlign>("left", "center", "right");
  const side = fc.constantFrom<PopupSide>("top", "bottom");
  const other = (s: PopupSide): PopupSide => (s === "top" ? "bottom" : "top");

  it("places left and right exactly as before when neither option is given", () => {
    fc.assert(
      fc.property(anchorRect, size, viewport, fc.constantFrom("left" as const, "right" as const), (a, s, vp, al) => {
        const m = VIEWPORT_MARGIN;
        const bounds = { x: m, y: m, width: Math.max(0, vp.width - 2 * m), height: Math.max(0, vp.height - 2 * m) };
        const x = al === "left" ? (-1 as const) : (1 as const);
        const before = positionPopup(a, s, bounds, {
          anchor: { x, y: 1 },
          gravity: { x: x === -1 ? 1 : -1, y: 1 },
          offset: { x: 0, y: 4 },
          flip: true,
          slide: true,
          resize: true,
        });
        const expected = { ...before.rect, side: before.flipped.y ? "top" : "bottom", align: al };
        expect(placePopupRect(a, s, vp, al)).toEqual(expected);
        expect(placePopupRect(a, s, vp, al, { preferSide: "bottom", offset: { x: 0 } })).toEqual(expected);
      }),
    );
  });

  it("takes the preferred side when it fits, else the other when that fits, at the asked gap", () => {
    const gap = fc.integer({ min: -6, max: 40 });
    fc.assert(
      fc.property(anchorRect, size, viewport, align, side, gap, fc.boolean(), (a, s, vp, al, prefer, y, plain) => {
        fc.pre(s.height + 2 * VIEWPORT_MARGIN <= vp.height && s.width + 2 * VIEWPORT_MARGIN <= vp.width);
        const placed = placePopupRect(a, s, vp, al, { preferSide: prefer, offset: plain ? y : { y } });
        const topAt = (on: PopupSide) => (on === "bottom" ? a.y + a.height + y : a.y - y - s.height);
        const fits = (on: PopupSide) =>
          topAt(on) >= VIEWPORT_MARGIN && topAt(on) + s.height <= vp.height - VIEWPORT_MARGIN;
        const taken = fits(prefer) || !fits(other(prefer)) ? prefer : other(prefer);
        expect(placed.side).toBe(taken);
        if (fits(taken)) expect(placed.y).toBe(topAt(taken));
        expect(placed.y).toBeGreaterThanOrEqual(VIEWPORT_MARGIN);
        expect(placed.y + placed.height).toBeLessThanOrEqual(vp.height - VIEWPORT_MARGIN);
        expect([placed.width, placed.height, placed.align]).toEqual([s.width, s.height, al]);
      }),
      { numRuns: 500 },
    );
  });

  it("centers on the anchor's middle, moved right by offset.x, and slides only as far as the margin asks", () => {
    fc.assert(
      fc.property(anchorRect, size, viewport, fc.integer({ min: -80, max: 80 }), (a, s, vp, x) => {
        fc.pre(s.width + 2 * VIEWPORT_MARGIN <= vp.width);
        const placed = placePopupRect(a, s, vp, "center", { offset: { x } });
        const wanted = a.x + a.width / 2 - s.width / 2 + x;
        const last = vp.width - VIEWPORT_MARGIN - s.width;
        expect(placed.x).toBeCloseTo(Math.min(Math.max(wanted, VIEWPORT_MARGIN), last), 6);
      }),
    );
  });
});
