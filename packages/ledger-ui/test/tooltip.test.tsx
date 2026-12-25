// @vitest-environment happy-dom
// The tooltip on the page: any element as a trigger with nothing added around it, hover and focus through real events,
// triggers inside triggers, popups in either order, and the exit.
import { EnvBadge } from "@n-uf/ledger-ui/chrome";
import {
  createTooltipGroup,
  hasOpenTooltipFor,
  Tooltip,
  TooltipBreakdown,
  type TooltipProps,
  tooltipAnchorOf,
  type UseTooltipResult,
  usePopup,
  useTooltip,
} from "@n-uf/ledger-ui/controls";
import fc from "fast-check";
import { act, type ReactElement, type ReactNode, StrictMode, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissActiveTooltip, registerTooltipDismisser } from "../src/controls/overlay.ts";
import { overlaySurfaceZIndex, overlayTooltipZIndex } from "../src/controls/overlay-stack.ts";

let container: HTMLElement;
let root: Root | undefined;
/** The element under the pointer. */
let over: Element | null = null;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  over = null;
  container = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  cleanup();
  container.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function cleanup(): void {
  act(() => root?.unmount());
  root = undefined;
  over = null;
}

function render(element: ReactElement): void {
  act(() => {
    root ??= createRoot(container);
    root.render(element);
  });
}

function wait(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** Moves the pointer as a browser reports it: out of the old element, over the new one, each naming the other. */
function moveTo(to: Element | null, pointerType = "mouse"): void {
  const from = over;
  over = to;
  const init = { bubbles: true, cancelable: true, pointerType };
  act(() => {
    from?.dispatchEvent(new PointerEvent("pointerout", { ...init, relatedTarget: to }));
    to?.dispatchEvent(new PointerEvent("pointerover", { ...init, relatedTarget: from }));
  });
}

function press(el: Element, pointerType = "mouse"): PointerEvent {
  const event = new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType });
  act(() => {
    el.dispatchEvent(event);
  });
  return event;
}

function click(el: Element | null): void {
  if (!el) throw new Error("nothing to click");
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function key(name: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(event);
  });
  return event;
}

function focus(el: HTMLElement | SVGElement): void {
  act(() => el.focus());
}

const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};
const tips = (): string[] =>
  [...document.querySelectorAll('[role="tooltip"]:not([data-state="closing"])')].map((el) => el.textContent ?? "");

/** A popup on usePopup with whatever it holds. */
function Pop(props: { id: string; children?: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const popup = usePopup({ open, onClose: () => setOpen(false), anchorRef, popupRef });
  return (
    <>
      <button ref={anchorRef} type="button" id={props.id} onClick={() => setOpen(!open)}>
        {props.id}
      </button>
      {popup.portal(
        <div ref={popupRef} id={`${props.id}-pop`} style={popup.style}>
          {props.children}
        </div>,
      )}
    </>
  );
}

// ---------- triggers ----------

/** What a trigger had before, which a tooltip leaves alone. */
const OWN = { id: "trigger", "aria-label": "Own name", "aria-expanded": false };

/** Each kind of trigger in the markup it needs, with a sibling after it. */
const TRIGGERS: Readonly<Record<string, (tooltip: Omit<TooltipProps, "children"> | null) => ReactElement>> = {
  button: (tip) => (
    <div>
      {wrap(
        tip,
        <button type="button" {...OWN}>
          x
        </button>,
      )}
      <i />
    </div>
  ),
  span: (tip) => (
    <p>
      {wrap(tip, <span {...OWN}>x</span>)}
      <i />
    </p>
  ),
  tr: (tip) => (
    <table>
      <tbody>
        {wrap(
          tip,
          <tr tabIndex={0} {...OWN}>
            <td>x</td>
          </tr>,
        )}
        <tr />
      </tbody>
    </table>
  ),
  td: (tip) => (
    <table>
      <tbody>
        <tr>
          {wrap(tip, <td {...OWN}>x</td>)}
          <td />
        </tr>
      </tbody>
    </table>
  ),
  g: (tip) => (
    <svg role="img" aria-label="Chart">
      {wrap(
        tip,
        <g {...OWN}>
          <rect />
        </g>,
      )}
      <rect />
    </svg>
  ),
};

function wrap(tip: Omit<TooltipProps, "children"> | null, child: ReactElement<Record<string, unknown>>): ReactElement {
  return tip ? <Tooltip {...tip}>{child}</Tooltip> : child;
}

describe("Tooltip: the trigger", () => {
  it("adds no node and no attribute to any trigger, opens after 350ms and describes it only while mounted", () => {
    for (const [name, draw] of Object.entries(TRIGGERS)) {
      render(draw(null));
      const bare = container.innerHTML;
      cleanup();
      render(draw({ content: "What it is" }));
      expect(container.innerHTML, name).toBe(bare);
      const trigger = $("#trigger");
      moveTo(trigger);
      wait(349);
      expect(tips(), name).toEqual([]);
      expect(trigger.hasAttribute("aria-describedby"), name).toBe(false);
      wait(1);
      expect(tips(), name).toEqual(["What it is"]);
      const tip = $('[role="tooltip"]');
      expect(trigger.getAttribute("aria-describedby"), name).toBe(tip.id);
      expect(container.contains(tip), name).toBe(false);
      expect(trigger.getAttribute("aria-label"), name).toBe("Own name");
      expect(trigger.getAttribute("aria-expanded"), name).toBe("false");
      moveTo(null);
      wait(120 + 300);
      expect(document.querySelector('[role="tooltip"]'), name).toBeNull();
      expect(container.innerHTML, name).toBe(bare);
      cleanup();
    }
  });

  it("merges the child's ref, handlers and description, and hands a new ref over once", () => {
    const calls: string[] = [];
    const ref = vi.fn(() => () => void calls.push("ref gone"));
    const child = (n: number): ReactElement => (
      <Tooltip content={`Text ${n}`}>
        <button
          type="button"
          id="trigger"
          ref={ref}
          aria-describedby="help"
          onPointerEnter={() => calls.push("enter")}
          onPointerLeave={() => calls.push("leave")}
          onPointerDown={() => calls.push("down")}
          onFocus={() => calls.push("focus")}
          onBlur={() => calls.push("blur")}
        >
          x
        </button>
      </Tooltip>
    );
    render(child(1));
    render(child(2));
    expect(ref).toHaveBeenCalledTimes(1);
    const trigger = $("#trigger");
    expect(ref).toHaveBeenCalledWith(trigger);
    moveTo(trigger);
    wait(350);
    expect(trigger.getAttribute("aria-describedby")).toBe(`help ${$('[role="tooltip"]').id}`);
    press(trigger);
    moveTo(null);
    focus(trigger);
    act(() => trigger.blur());
    expect(calls).toEqual(["enter", "down", "leave", "focus", "blur"]);
    wait(500);
    expect(trigger.getAttribute("aria-describedby")).toBe("help");
    cleanup();
    expect(calls.at(-1)).toBe("ref gone");
  });

  it("empty content leaves the child alone; content that empties while open closes it with the last text", () => {
    for (const content of [null, undefined, false, ""]) {
      render(
        <Tooltip content={content}>
          <button type="button" id="trigger" />
        </Tooltip>,
      );
      moveTo($("#trigger"));
      wait(1000);
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
      cleanup();
    }
    const slow = vi.spyOn(window, "getComputedStyle").mockReturnValue({ transitionDuration: "0.1s" } as never);
    const draw = (content: ReactNode): ReactElement => (
      <Tooltip content={content}>
        <button type="button" id="trigger" />
      </Tooltip>
    );
    render(draw("Now"));
    moveTo($("#trigger"));
    wait(400);
    render(draw(null));
    expect($('[role="tooltip"]').dataset.state).toBe("closing");
    expect($('[role="tooltip"]').textContent).toBe("Now");
    wait(180);
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    slow.mockRestore();
  });

  it("says once that a trigger still has a title", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const draw = (title: string, content: string, disabled = false): ReactElement => (
      <Tooltip content={content} disabled={disabled}>
        <button type="button" id="trigger" title={title} />
      </Tooltip>
    );
    render(draw("", "a"));
    // Turned off, the native title is the only tooltip there is.
    render(draw("Native", "a", true));
    render(draw("Native", ""));
    expect(warn).not.toHaveBeenCalled();
    render(draw("Native", "a"));
    render(draw("Native", "b"));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]).toEqual([expect.stringContaining("title"), $("#trigger")]);
  });

  it("opens on an EnvBadge, which passes attributes and handlers on and keeps its own tone and class", () => {
    const onPointerEnter = vi.fn();
    const badge = (
      <EnvBadge tone="preview" id="trigger" tabIndex={0} data-env="staging" onPointerEnter={onPointerEnter}>
        Staging
      </EnvBadge>
    );
    render(<Tooltip content="Sample data">{badge}</Tooltip>);
    const trigger = $("#trigger");
    expect(trigger.outerHTML).toBe(
      '<span id="trigger" tabindex="0" data-env="staging" class="lu-env-badge" data-tone="preview">Staging</span>',
    );
    moveTo(trigger);
    wait(350);
    expect(tips()).toEqual(["Sample data"]);
    expect(onPointerEnter).toHaveBeenCalledTimes(1);
    expect(trigger.getAttribute("aria-describedby")).toBe($('[role="tooltip"]').id);
    moveTo(null);
    wait(1000);
    key("Tab");
    focus(trigger);
    expect(tips()).toEqual(["Sample data"]);
  });

  it("works under StrictMode and leaves no listener behind", () => {
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    // React keeps its own listeners on the document; the kit's are capture ones for these two events.
    const ours = (spy: typeof added | typeof removed): number =>
      spy.mock.calls.filter(([type, fn]) => /^(keydown|pointerdown)$/.test(type) && /^on/.test((fn as () => void).name))
        .length;
    render(
      <StrictMode>
        <Tooltip content="Here">
          <button type="button" id="trigger" />
        </Tooltip>
      </StrictMode>,
    );
    moveTo($("#trigger"));
    wait(350);
    expect(tips()).toEqual(["Here"]);
    cleanup();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    expect(ours(added)).toBeGreaterThan(0);
    expect(ours(removed)).toBe(ours(added));
    expect(vi.getTimerCount()).toBe(0);
  });
});

const Pair = (props: { onFirst?: (open: boolean) => void }): ReactElement => (
  <>
    <Tooltip content="First" onOpenChange={props.onFirst}>
      <button type="button" id="one" />
    </Tooltip>
    <Tooltip content="Second">
      <button type="button" id="two" />
    </Tooltip>
    <p id="else" />
  </>
);

describe("Tooltip: opening and closing", () => {
  it("the next one opens at once, one at a time, and a cold one waits again", () => {
    const onFirst = vi.fn();
    render(<Pair onFirst={onFirst} />);
    moveTo($("#one"));
    wait(350);
    moveTo($("#two"));
    expect(tips()).toEqual(["Second"]);
    moveTo($("#else"));
    wait(119);
    expect(tips()).toEqual(["Second"]);
    wait(1);
    expect(tips()).toEqual([]);
    wait(299);
    moveTo($("#one"));
    expect(tips()).toEqual(["First"]);
    moveTo($("#else"));
    wait(120 + 300);
    moveTo($("#two"));
    expect(tips()).toEqual([]);
    expect(onFirst.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it("the pointer can move onto the tooltip and stay; interactive={false} lets it through", () => {
    render(<Pair />);
    moveTo($("#one"));
    wait(350);
    expect($('[role="tooltip"]').hasAttribute("data-interactive")).toBe(true);
    moveTo($("#else"));
    wait(100);
    moveTo($('[role="tooltip"]'));
    wait(5000);
    expect(tips()).toEqual(["First"]);
    moveTo($("#else"));
    wait(120);
    expect(tips()).toEqual([]);
    cleanup();
    render(
      <Tooltip content="Glass" interactive={false}>
        <button type="button" id="one" />
      </Tooltip>,
    );
    moveTo($("#one"));
    wait(350);
    expect($('[role="tooltip"]').hasAttribute("data-interactive")).toBe(false);
  });

  it("a finger never opens it: not by touching, not by the focus that follows; a pen does", () => {
    render(<Pair />);
    const one = $<HTMLButtonElement>("#one");
    moveTo(one, "touch");
    wait(1000);
    expect(tips()).toEqual([]);
    press(one, "touch");
    focus(one);
    click(one);
    wait(5000);
    expect(tips()).toEqual([]);
    moveTo(null, "touch");
    moveTo(one, "pen");
    wait(350);
    expect(tips()).toEqual(["First"]);
  });

  it("keyboard focus opens it at once and keeps it; a press closes it and goes on to the page", () => {
    const heard = vi.fn();
    document.addEventListener("pointerdown", heard);
    render(<Pair />);
    const one = $<HTMLButtonElement>("#one");
    key("Tab");
    focus(one);
    expect(tips()).toEqual(["First"]);
    moveTo(one);
    moveTo($("#else"));
    wait(2000);
    expect(tips()).toEqual(["First"]);
    act(() => one.blur());
    expect(tips()).toEqual([]);

    moveTo(one);
    wait(350);
    expect(tips()).toEqual(["First"]);
    const event = press(one);
    expect(event.defaultPrevented).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(tips()).toEqual([]);
    focus(one);
    wait(5000);
    expect(tips()).toEqual([]);
    document.removeEventListener("pointerdown", heard);
  });

  it("the page scrolling its trigger away closes it; other scrolls and its own do not", () => {
    render(<Pair />);
    const one = $("#one");
    let top = 100;
    vi.spyOn(one, "getBoundingClientRect").mockImplementation(() => new DOMRect(50, top, 40, 20));
    const scroll = (el: EventTarget): void => act(() => void el.dispatchEvent(new Event("scroll")));
    moveTo(one);
    wait(350);
    scroll($("#else"));
    scroll($('[role="tooltip"]'));
    expect(tips()).toEqual(["First"]);
    top = 60;
    scroll(document);
    expect(tips()).toEqual([]);

    // Tab brings what it focuses into view: that one follows.
    key("Tab");
    focus(one as HTMLElement);
    top = 200;
    scroll(document);
    expect(tips()).toEqual(["First"]);
    expect($('[role="tooltip"]').style.top).not.toBe("");
  });

  it("disabling or removing the trigger closes it and frees the group", () => {
    const draw = (disabled: boolean, both = true): ReactElement => (
      <>
        {both ? (
          <Tooltip content="First" disabled={disabled}>
            <button type="button" id="one" />
          </Tooltip>
        ) : null}
        <Tooltip content="Second">
          <button type="button" id="two" />
        </Tooltip>
      </>
    );
    render(draw(false));
    moveTo($("#one"));
    wait(350);
    render(draw(true));
    expect(tips()).toEqual([]);
    render(draw(false));
    moveTo(null);
    moveTo($("#one"));
    wait(350);
    expect(tips()).toEqual(["First"]);
    render(draw(false, false));
    expect(tips()).toEqual([]);
    over = null;
    moveTo($("#two"));
    wait(349);
    expect(tips()).toEqual([]);
    wait(1);
    expect(tips()).toEqual(["Second"]);
  });

  it("a group has its own timing and its own open tooltip", () => {
    const group = createTooltipGroup({ openDelayMs: 50, warmWindowMs: 0 });
    expect(group.config).toEqual({ openDelayMs: 50, closeGraceMs: 120, warmWindowMs: 0 });
    render(
      <Tooltip content="Quick" group={group}>
        <button type="button" id="quick" />
      </Tooltip>,
    );
    moveTo($("#quick"));
    wait(50);
    expect(tips()).toEqual(["Quick"]);
    act(() => group.dispose());
    expect(tips()).toEqual([]);
    moveTo(null);
    moveTo($("#quick"));
    wait(50);
    expect(tips()).toEqual(["Quick"]);
  });
});

const Row = (props: { onRow?: (open: boolean) => void; onClick?: () => void }): ReactElement => (
  <table>
    <tbody>
      <Tooltip content="Row" onOpenChange={props.onRow}>
        <tr id="row" onClick={props.onClick}>
          <td id="gap">
            <Tooltip content="A">
              <button type="button" id="a" />
            </Tooltip>
            <Tooltip content="B">
              <span id="b" />
            </Tooltip>
          </td>
        </tr>
      </Tooltip>
    </tbody>
  </table>
);

describe("Tooltip: triggers inside a trigger", () => {
  it("sweeping over the gaps never opens the row, resting on one does, from its own cold delay", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 119 }), { minLength: 1, maxLength: 6 }), (gaps) => {
        cleanup();
        wait(1000);
        const onRow = vi.fn();
        render(<Row onRow={onRow} />);
        moveTo($("#a"));
        wait(350);
        gaps.forEach((gap, i) => {
          moveTo($("#gap"));
          wait(gap);
          expect(tips()).toEqual([i % 2 ? "B" : "A"]);
          moveTo($(i % 2 ? "#a" : "#b"));
          expect(tips()).toEqual([i % 2 ? "A" : "B"]);
        });
        expect(onRow).not.toHaveBeenCalled();
        moveTo($("#gap"));
        wait(120 + 349);
        expect(tips()).toEqual([]);
        wait(1);
        expect(tips()).toEqual(["Row"]);
      }),
      { numRuns: 40 },
    );
  });

  it("entering straight at an inner trigger opens the inner one, warm or cold", () => {
    const onRow = vi.fn();
    render(<Row onRow={onRow} />);
    moveTo($("#a"));
    wait(350);
    expect(tips()).toEqual(["A"]);
    moveTo(null);
    wait(200);
    moveTo($("#b"));
    expect(tips()).toEqual(["B"]);
    expect(onRow).not.toHaveBeenCalled();
  });

  it("after Escape or a press closed the inner one, resting on the row opens the row's", () => {
    for (const close of [() => void key("Escape"), () => void press($("#a"))]) {
      render(<Row />);
      moveTo($("#a"));
      wait(350);
      close();
      expect(tips()).toEqual([]);
      moveTo($("#gap"));
      wait(349);
      expect(tips()).toEqual([]);
      wait(1);
      expect(tips()).toEqual(["Row"]);
      cleanup();
      wait(1000);
    }
  });

  it("from an inner tooltip back onto the row, the row still gets its turn", () => {
    render(<Row />);
    moveTo($("#a"));
    wait(350);
    moveTo($('[role="tooltip"]'));
    wait(1000);
    expect(tips()).toEqual(["A"]);
    moveTo($("#gap"));
    wait(120 + 350);
    expect(tips()).toEqual(["Row"]);
  });

  it("the pointer passing over an inner tooltip the keyboard opened does not count as entering the row", () => {
    render(<Row />);
    key("Tab");
    focus($("#a"));
    expect(tips()).toEqual(["A"]);
    // React reports the row as entered too: the tooltip is rendered inside it.
    moveTo(document.body);
    moveTo($('[role="tooltip"]'));
    moveTo(document.body);
    wait(2000);
    expect(tips()).toEqual(["A"]);
  });

  it("a press or a click on an inner tooltip does not reach the row it belongs to", () => {
    const onClick = vi.fn();
    render(<Row onClick={onClick} />);
    moveTo($("#a"));
    wait(350);
    press($('[role="tooltip"]'));
    click($('[role="tooltip"]'));
    expect(onClick).not.toHaveBeenCalled();
    expect(tips()).toEqual(["A"]);
    click($("#a"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

/** A tooltip that is open from its first render and closes when asked. */
function OpenAtOnce(): ReactElement {
  const [open, setOpen] = useState(true);
  return (
    <Tooltip content="Inner" open={open} onOpenChange={setOpen}>
      <button type="button" id="inner" />
    </Tooltip>
  );
}
const OnHover = (): ReactElement => (
  <Tooltip content="Inner">
    <button type="button" id="inner" />
  </Tooltip>
);

describe("Tooltip and popups", () => {
  const popups = (): string[] => [...document.querySelectorAll('[id$="-pop"]')].map((el) => el.id);

  it("in either order, a tooltip in a popup stacks above it, and Escape closes it first and moves no focus", () => {
    const order = fc.constantFrom("popup-first", "tooltip-first");
    fc.assert(
      fc.property(order, fc.integer({ min: 1, max: 3 }), fc.boolean(), (order, depth, sameTask) => {
        // First, not last: a run that failed leaves its page behind for the next.
        cleanup();
        wait(1000);
        // tooltip-first: React runs a child's effects first, so the tooltip registers before the popup around it.
        const nest = (level: number): ReactElement => (
          <Pop id={`p${level}`}>
            {level < depth ? nest(level + 1) : order === "popup-first" ? <OnHover /> : <OpenAtOnce />}
          </Pop>
        );
        render(nest(1));
        const all = Array.from({ length: depth }, (_, i) => `p${i + 1}`);
        for (const id of all) click($(`#${id}`));
        if (order === "popup-first") moveTo($("#inner"));
        wait(400);
        expect(tips()).toEqual(["Inner"]);
        expect(popups()).toHaveLength(depth);

        // One slot per popup, and the tooltip above the highest: overlay-stack.test.ts says what the slots are worth.
        for (const [i, id] of all.entries()) {
          expect($(`#${id}-pop`).style.zIndex).toBe(overlaySurfaceZIndex(i + 1));
        }
        expect($('[role="tooltip"]').style.zIndex).toBe(overlayTooltipZIndex(depth));

        const inner = $<HTMLButtonElement>("#inner");
        press(inner);
        if (order === "popup-first") {
          moveTo(null);
          moveTo(inner);
          wait(400);
        }
        act(() => inner.focus());
        expect(tips()).toEqual(["Inner"]);
        if (sameTask) {
          // Two before React renders again: the tooltip, then the innermost popup.
          act(() => {
            for (let i = 0; i < 2; i++)
              inner.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          });
          expect(tips()).toEqual([]);
          expect(popups()).toHaveLength(depth - 1);
        } else {
          expect(key("Escape").defaultPrevented).toBe(true);
          expect(tips()).toEqual([]);
          expect(popups()).toHaveLength(depth);
          expect(document.activeElement).toBe(inner);
          for (let left = depth - 1; left >= 0; left--) {
            key("Escape");
            expect(popups()).toHaveLength(left);
          }
        }
      }),
      { numRuns: 40 },
    );
  });

  it("a popup opening closes the tooltips outside it, one on its own way in too, and keeps those inside", () => {
    const draw = (): ReactElement => (
      <>
        <Tooltip content="Outside">
          <button type="button" id="outside" />
        </Tooltip>
        <Pop id="p1">
          <OnHover />
        </Pop>
      </>
    );
    for (const rest of [400, 100]) {
      render(draw());
      moveTo($("#outside"));
      wait(rest);
      expect(tips()).toEqual(rest > 350 ? ["Outside"] : []);
      click($("#p1"));
      expect(tips()).toEqual([]);
      wait(2000);
      expect(tips()).toEqual([]);
      moveTo($("#inner"));
      wait(400);
      expect(tips()).toEqual(["Inner"]);
      cleanup();
      wait(1000);
    }
  });

  it("a press on a tooltip counts as one inside the popup it belongs to", () => {
    render(
      <Pop id="p1">
        <OnHover />
      </Pop>,
    );
    click($("#p1"));
    moveTo($("#inner"));
    wait(400);
    const tip = $('[role="tooltip"]');
    moveTo(tip);
    press(tip);
    expect(popups()).toEqual(["p1-pop"]);
    expect(tips()).toEqual(["Inner"]);
    press(document.body);
    expect(popups()).toEqual([]);
  });

  it("tells a popover of the app's own which tooltip is open and whose card was pressed", () => {
    // On window, in the capture phase: it runs before the kit closes the tooltip.
    const heard: boolean[] = [];
    const listen = (): void => void heard.push(hasOpenTooltipFor());
    window.addEventListener("keydown", listen, true);
    render(<Pair />);
    const [one, two] = [$("#one"), $("#two")];
    const answers = (): boolean[] => [undefined, null, container, one, two].map((owner) => hasOpenTooltipFor(owner));
    expect(answers()).toEqual([false, false, false, false, false]);
    moveTo(one);
    wait(350);
    expect(answers()).toEqual([true, false, true, true, false]);
    const tip = $('[role="tooltip"]');
    expect(tooltipAnchorOf(tip)).toBe(one);
    expect(tooltipAnchorOf(tip.firstChild)).toBe(one);
    for (const target of [one, document.body, window, null]) expect(tooltipAnchorOf(target)).toBeNull();
    key("Escape");
    key("Escape");
    expect(heard).toEqual([true, false]);
    expect(answers()).toEqual([false, false, false, false, false]);
    window.removeEventListener("keydown", listen, true);
    cleanup();
    // On a point with no element, it is open but belongs to nobody.
    render(<Tooltip open anchorRect={{ x: 5, y: 5, width: 0, height: 0 }} content="Point" />);
    expect([hasOpenTooltipFor(), hasOpenTooltipFor(document.body)]).toEqual([true, false]);
    expect(tooltipAnchorOf($('[role="tooltip"]'))).toBeNull();
  });

  it("asks the newest tooltip first, and one that had nothing to close passes", () => {
    const asked: string[] = [];
    const stop = [
      registerTooltipDismisser(() => asked.push("old") > 0),
      registerTooltipDismisser(() => asked.push("new") < 0),
    ];
    expect(dismissActiveTooltip()).toBe(true);
    expect(asked).toEqual(["new", "old"]);
    for (const off of stop) off();
    expect(dismissActiveTooltip()).toBe(false);
    expect(key("Escape").defaultPrevented).toBe(false);
  });
});

function ScopedChart(): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const point = { x: 5, y: 5, width: 0, height: 0 };
  return (
    <div data-ledger-scope="" data-look="s2-ice" data-theme="dark" data-look-profile="expressive">
      <div ref={ref} />
      <Tooltip open anchorRef={ref} anchorRect={point} content="Point" maxWidth={180} />
    </div>
  );
}

/** The hook alone, with the tooltip rendered inside its own trigger. */
function Own(props: { host: HTMLElement; report: (result: UseTooltipResult) => void }): ReactElement {
  const tooltip = useTooltip({ id: "own", portalContainer: () => props.host });
  props.report(tooltip);
  return (
    <button {...tooltip.getTriggerProps({ type: "button" as const, id: "trigger" })}>
      x{tooltip.portal("Mine", { className: "app-tip" })}
    </button>
  );
}

describe("Tooltip: anchors, position and scope", () => {
  it("hangs a controlled tooltip from a point, follows it without a new entrance and fades out where it was", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 80, 40));
    const draw = (x: number | null): ReactElement => (
      <Tooltip
        open={x !== null}
        anchorRect={x === null ? null : { x, y: 300, width: 0, height: 0 }}
        offset={14}
        content={x === null ? null : `At ${x}`}
      />
    );
    render(draw(200));
    wait(20);
    const tip = $('[role="tooltip"]');
    expect(tip.dataset).toMatchObject({ state: "open", side: "top" });
    expect(tip.hasAttribute("data-interactive")).toBe(false);
    expect([tip.style.left, tip.style.top]).toEqual(["160px", "246px"]);
    render(draw(260));
    expect($('[role="tooltip"]')).toBe(tip);
    expect(tip.dataset.state).toBe("open");
    expect(tip.style.left).toBe("220px");
    expect(tip.textContent).toBe("At 260");
    expect(container.innerHTML).toBe("");
    render(draw(null));
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });

  it("with no point yet it stays closed, though anchorRef is on the page", () => {
    const anchorRef = { current: container };
    const draw = (x: number | null): ReactElement => (
      <Tooltip
        open
        anchorRef={anchorRef}
        anchorRect={x === null ? null : { x, y: 300, width: 0, height: 0 }}
        content="Point"
      />
    );
    render(draw(null));
    wait(20);
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    render(draw(200));
    expect(tips()).toEqual(["Point"]);
    render(draw(null));
    expect(tips()).toEqual([]);
  });

  it("follows a pinch-zoomed viewport as it pans, and stops listening when it closes", () => {
    const viewport = Object.assign(new EventTarget(), { width: 1000, height: 800 });
    vi.stubGlobal("visualViewport", viewport);
    const removed = vi.spyOn(viewport, "removeEventListener");
    render(<Pair />);
    const one = $("#one");
    let left = 300;
    vi.spyOn(one, "getBoundingClientRect").mockImplementation(() => new DOMRect(left, 400, 40, 20));
    moveTo(one);
    wait(350);
    const before = Number.parseFloat($('[role="tooltip"]').style.left);
    left = 340;
    act(() => void viewport.dispatchEvent(new Event("scroll")));
    expect(Number.parseFloat($('[role="tooltip"]').style.left)).toBe(before + 40);
    key("Escape");
    expect(removed.mock.calls.map(([type]) => type).sort()).toEqual(["resize", "scroll"]);
    vi.unstubAllGlobals();
  });

  it("carries the trigger's scope, or the one of anchorRef, and its own width", () => {
    render(<ScopedChart />);
    const layer = $(".lu-tip-layer");
    const scope = ["data-ledger-scope", "data-look", "data-theme", "data-look-profile"];
    expect(scope.map((name) => layer.getAttribute(name))).toEqual(["", "s2-ice", "dark", "expressive"]);
    expect(layer.parentElement).toBe(document.body);
    expect($('[role="tooltip"]').style.getPropertyValue("--lu-tip-max-w")).toBe("180px");
  });

  it("useTooltip gives the same without the component: trigger props, id, portal and container", () => {
    const host = document.body.appendChild(document.createElement("section"));
    let result: UseTooltipResult | undefined;
    render(
      <Own
        host={host}
        report={(now) => {
          result = now;
        }}
      />,
    );
    expect(result).toMatchObject({ id: "own", open: false, mounted: false, side: "top" });
    moveTo($("#trigger"));
    wait(350);
    expect(result).toMatchObject({ open: true, mounted: true });
    const tip = host.querySelector("#own")!;
    expect(tip.className).toBe("lu-tip app-tip");
    // Rendered inside its own trigger: the pointer going onto it and off again still closes it.
    moveTo(tip);
    wait(1000);
    expect(tips()).toEqual(["Mine"]);
    moveTo(document.body);
    wait(120);
    expect(tips()).toEqual([]);
  });

  it("an owner that keeps it open is asked once; then Escape goes on", () => {
    const onOpenChange = vi.fn();
    render(
      <Tooltip open onOpenChange={onOpenChange} content="Pinned">
        <button type="button" id="trigger" />
      </Tooltip>,
    );
    expect(key("Escape").defaultPrevented).toBe(true);
    expect(onOpenChange.mock.calls).toEqual([[false]]);
    expect(key("Escape").defaultPrevented).toBe(false);
    expect(tips()).toEqual(["Pinned"]);
  });

  it("reduced motion unmounts it in the same commit; without it the exit plays first", () => {
    const reduce = vi.spyOn(window, "matchMedia");
    const slow = vi.spyOn(window, "getComputedStyle").mockReturnValue({ transitionDuration: "0.1s" } as never);
    render(
      <Tooltip content="Text">
        <button type="button" id="trigger" />
      </Tooltip>,
    );
    for (const matches of [true, false]) {
      reduce.mockReturnValue({ matches } as MediaQueryList);
      moveTo($("#trigger"));
      wait(400);
      expect(tips()).toEqual(["Text"]);
      key("Escape");
      expect(tips()).toEqual([]);
      expect(document.querySelector('[role="tooltip"]') === null).toBe(matches);
      expect($("#trigger").hasAttribute("aria-describedby")).toBe(!matches);
      moveTo(null);
      wait(1000);
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
    }
    slow.mockRestore();
  });
});

describe("TooltipBreakdown", () => {
  it("draws the head, one row per entry with its tone and swatch, and the note", () => {
    render(
      <TooltipBreakdown
        heading="Dec 21"
        meta="3 pools"
        note="Estimated"
        className="app"
        rows={[
          { id: "a", swatch: "rgb(1, 2, 3)", label: "Flat", value: "71%", detail: "(28)" },
          {
            swatch: { background: "linear-gradient(red, blue)", borderColor: "rgb(4, 5, 6)" },
            label: "Striped",
            tone: "warn",
          },
          { swatch: <b id="mark" />, label: "Own", value: 0, tone: "danger" },
          { label: "Quiet", tone: "muted" },
          { label: "Now", tone: "accent" },
        ]}
      />,
    );
    expect($(".lu-tip-head").textContent).toBe("Dec 213 pools");
    expect($(".lu-tip-head").hasAttribute("data-divided")).toBe(true);
    const rows = [...document.querySelectorAll(".lu-tip-row")];
    expect(rows.map((row) => row.className.split("lu-tip-row-")[1])).toEqual([
      "default",
      "warn",
      "danger",
      "muted",
      "accent",
    ]);
    expect([...rows[0]!.children].map((el) => el.className)).toEqual([
      "lu-tip-swatch",
      "lu-tip-label",
      "lu-tip-value",
      "lu-tip-detail",
    ]);
    // Words apart in textContent, and a column nobody fills leaves no space behind.
    expect(rows.map((row) => row.textContent)).toEqual(["Flat 71% (28)", "Striped", "Own 0", "Quiet", "Now"]);
    expect(rows[0]!.querySelector<HTMLElement>(".lu-tip-swatch")?.style.boxShadow).toBe("");
    expect(rows[1]!.querySelector<HTMLElement>(".lu-tip-swatch")?.style.boxShadow).toContain("rgb(4, 5, 6)");
    expect(rows[2]!.querySelector(".lu-tip-mark > #mark")).not.toBeNull();
    // Zero is a figure, not a gap.
    expect(rows[2]!.querySelector(".lu-tip-value")?.textContent).toBe("0");
    expect(rows[3]!.children).toHaveLength(1);
    const swatches = [...document.querySelectorAll(".lu-tip-swatch, .lu-tip-mark")];
    expect(swatches.map((el) => el.getAttribute("aria-hidden"))).toEqual(["true", "true", "true"]);
    expect($(".lu-tip-note").textContent).toBe("Estimated");
    render(<TooltipBreakdown heading="Alone" rows={[]} />);
    expect($(".lu-tip-head").hasAttribute("data-divided")).toBe(false);
    expect(document.querySelector(".lu-tip-grid, .lu-tip-note, .lu-tip-meta")).toBeNull();
  });
});
