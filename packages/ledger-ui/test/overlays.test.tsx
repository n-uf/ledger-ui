// @vitest-environment happy-dom
// Popover, Modal and Drawer on the page: one stack across all of them and the tooltips, Escape one layer at a time, where
// focus goes, presses outside, a busy dialog, lost anchors, and a drawer that changes mode without mounting again.
import {
  DateInput,
  Drawer,
  type DrawerMode,
  type DrawerProps,
  hasOpenPopupFor,
  isInsidePopupFor,
  Modal,
  type ModalProps,
  Popover,
  type PopoverProps,
  type PopupRect,
  Select,
  Tooltip,
  usePopup,
} from "@n-uf/ledger-ui/controls";
import fc from "fast-check";
import { act, type ReactElement, type ReactNode, type RefObject, StrictMode, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { overlayStack } from "../src/controls/overlay-stack.ts";

let container: HTMLElement;
let root: Root | undefined;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  container = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  expect(overlayStack.nodes()).toEqual([]);
  document.body.innerHTML = "";
  expect(document.body.style.overflow).toBe("");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function render(element: ReactElement): void {
  act(() => {
    root ??= createRoot(container);
    root.render(element);
  });
}

const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};
const has = (selector: string): boolean => document.querySelector(selector) !== null;
const wait = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));

function key(name: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init });
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(event);
  });
  return event;
}

/** What a mouse does: the press takes the focus where it lands unless the page prevents that, then the click comes. */
function mouse(el: Element, init: PointerEventInit = {}): void {
  act(() => {
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 1, ...init }));
  });
  if (!el.isConnected) return;
  act(() => {
    const free = el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    if (!free) return;
    const to = el.closest<HTMLElement>("button, input, [tabindex]");
    if (to) to.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  });
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

/** Overlays leave with a transition, as they do with the kit's stylesheet. */
function animate(): void {
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((el) => {
    const style = real(el);
    return new Proxy(style, {
      get: (target, name) =>
        name === "transitionDuration" ? "0.11s" : Reflect.get(target, name, target as unknown as object),
    });
  });
}

const seqs = (): number[] =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="listbox"]')].map((el) =>
    Number(/\+ (\d+)\)$/.exec(el.style.zIndex)?.[1]),
  );

/** `data-*` props of an app's own, and tries at every one the kit sets. */
const DATA = {
  "data-testid": "mine",
  "data-row": 7,
  "data-state": "mine",
  "data-side": "mine",
  "data-size": "mine",
  "data-mode": "mine",
};

/** A page as it is, then in strict mode, where React runs every effect twice. */
const twice = (page: ReactElement): ReactElement[] => [page, <StrictMode key="strict">{page}</StrictMode>];

/** A button that opens an overlay of the kind asked for. */
function Opens(
  props: { id: string; children?: ReactNode } & (
    | ({ kind: "modal" } & Partial<ModalProps>)
    | ({ kind: "drawer" } & Partial<DrawerProps>)
    | ({ kind: "popover" } & Partial<PopoverProps>)
  ),
): ReactElement {
  const { id, kind, children, ...rest } = props;
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const shared = { open, onClose: () => setOpen(false), "aria-label": id, className: `${id}-surface` };
  const inside = (
    <>
      <button type="button" id={`${id}-first`}>
        First
      </button>
      {children}
      <button type="button" id={`${id}-close`} onClick={() => setOpen(false)}>
        Close
      </button>
    </>
  );
  return (
    <>
      <button ref={anchorRef} type="button" id={id} onClick={() => setOpen(!open)}>
        {id}
      </button>
      {kind === "modal" ? (
        <Modal {...shared} {...(rest as Partial<ModalProps>)}>
          {inside}
        </Modal>
      ) : kind === "drawer" ? (
        <Drawer {...shared} {...(rest as Partial<DrawerProps>)}>
          {inside}
        </Drawer>
      ) : (
        <Popover {...shared} anchorRef={anchorRef} {...(rest as Partial<PopoverProps>)}>
          {inside}
        </Popover>
      )}
    </>
  );
}

const OPTIONS = [
  { value: "a", label: "Ada" },
  { value: "b", label: "Bo" },
] as const;

function Pick(): ReactElement {
  const [value, setValue] = useState<"a" | "b">("a");
  return <Select aria-label="Pool" value={value} options={OPTIONS} onChange={setValue} />;
}

/** A drawer with a popover in it, whose mode the test changes. */
function DrawerWithPopover({ mode }: { mode: DrawerMode }): ReactElement {
  return (
    <Drawer open mode={mode} portal={false} onClose={() => {}} aria-label="Details">
      <Opens kind="popover" id="p" />
    </Drawer>
  );
}

/** An open drawer without a scrim, and a dialog that did not open from it. */
function DrawerUnderModal(): ReactElement {
  const [drawer, setDrawer] = useState(true);
  const [modal, setModal] = useState(false);
  return (
    <>
      <Drawer open={drawer} modal={false} onClose={() => setDrawer(false)} aria-label="Details">
        <i />
      </Drawer>
      <button type="button" id="ask" onClick={() => setModal(true)} />
      <Modal open={modal} onClose={() => setModal(false)} aria-label="Sure?">
        <span id="text" />
      </Modal>
    </>
  );
}

/** A menu whose item closes it and opens a dialog in one go. */
function PopoverToModal(): ReactElement {
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const [shown, setShown] = useState<"popover" | "modal" | null>(null);
  const close = () => setShown(null);
  return (
    <>
      <button ref={anchorRef} type="button" id="more" onClick={() => setShown("popover")} />
      <Modal open={shown === "modal"} onClose={close} aria-label="Delete?">
        <button type="button" id="yes" />
      </Modal>
      <Popover open={shown === "popover"} onClose={close} anchorRef={anchorRef} aria-label="More">
        <button type="button" id="delete" onClick={() => setShown("modal")} />
      </Popover>
    </>
  );
}

// ---------- one stack ----------

describe("nested overlays", () => {
  it("peels one layer per Escape in any nesting, higher layers above lower ones, focus back where it came from", () => {
    const kinds = fc.array(fc.constantFrom("modal", "drawer", "popover"), { minLength: 1, maxLength: 4 });
    fc.assert(
      fc.property(kinds, fc.boolean(), fc.boolean(), (layers, withTooltip, animated) => {
        act(() => root?.unmount());
        root = undefined;
        // Always first: animate() wraps the real functions, never its own mocks from the run before.
        vi.restoreAllMocks();
        if (animated) animate();
        const nest = (level: number): ReactNode => {
          const kind = layers[level];
          if (kind) {
            return (
              <Opens kind={kind} id={`l${level}`}>
                {nest(level + 1)}
              </Opens>
            );
          }
          return withTooltip ? (
            <Tooltip content="Tip">
              <button type="button" id="leaf" />
            </Tooltip>
          ) : null;
        };
        render(<div>{nest(0)}</div>);
        for (const level of layers.keys()) {
          mouse($(`#l${level}`));
          expect(document.activeElement?.id).toBe(`l${level}-first`);
          wait(20);
        }
        const z = seqs();
        expect(z).toEqual([...z].sort((a, b) => a - b));
        expect(new Set(z).size).toBe(layers.length);
        if (withTooltip) {
          key("Tab");
          act(() => $("#leaf").focus());
          expect(has('[role="tooltip"]')).toBe(true);
          expect(key("Escape").defaultPrevented).toBe(true);
          wait(200);
          expect(has('[role="tooltip"]')).toBe(false);
          expect(document.activeElement?.id).toBe("leaf");
        }
        for (let level = layers.length - 1; level >= 0; level--) {
          expect(has(`.l${level}-surface:not([data-state="closing"])`)).toBe(true);
          expect(key("Escape").defaultPrevented).toBe(true);
          expect(has(`.l${level}-surface:not([data-state="closing"])`)).toBe(false);
          // At once, not when the exit is over.
          expect(document.activeElement?.id).toBe(`l${level}`);
          if (level > 0) expect(has(`.l${level - 1}-surface:not([data-state="closing"])`)).toBe(true);
          wait(200);
        }
        expect(key("Escape").defaultPrevented).toBe(false);
        expect(document.body.style.overflow).toBe("");
      }),
      { numRuns: 60 },
    );
  });

  it("an overlay on its way out swallows Escape, so a held key does not close what is under it", () => {
    animate();
    render(
      <Opens kind="modal" id="m">
        <Opens kind="popover" id="p" />
      </Opens>,
    );
    mouse($("#m"));
    mouse($("#p"));
    key("Escape");
    expect($(".p-surface").dataset.state).toBe("closing");
    expect(key("Escape").defaultPrevented).toBe(true);
    expect($(".m-surface").dataset.state).not.toBe("closing");
    wait(200);
    expect(has(".p-surface")).toBe(false);
    key("Escape");
    expect($(".m-surface").dataset.state).toBe("closing");
  });

  it("a press inside a child leaves every parent open; one outside closes the popovers and not the modal", () => {
    render(
      <Opens kind="modal" id="m">
        <Opens kind="popover" id="p">
          <Pick />
        </Opens>
        <span id="text">Text</span>
      </Opens>,
    );
    mouse($("#m"));
    mouse($("#p"));
    mouse($('[role="combobox"]'));
    mouse($('[role="option"][data-index="1"]'));
    expect([has(".m-surface"), has(".p-surface")]).toEqual([true, true]);
    mouse($("#text"));
    expect([has(".m-surface"), has(".p-surface")]).toEqual([true, false]);
  });

  it("a popup in a drawer that turns into an overlay around it stands above it, and Escape closes it first", () => {
    render(<DrawerWithPopover mode="inline" />);
    mouse($("#p"));
    render(<DrawerWithPopover mode="overlay" />);
    const [drawer, popover] = [$(".lu-drawer-panel"), $(".p-surface")].map((el) =>
      Number(/\+ (\d+)\)$/.exec(el.style.zIndex)?.[1]),
    );
    expect(popover).toBeGreaterThan(drawer!);
    key("Escape");
    expect(has(".p-surface")).toBe(false);
    expect(document.activeElement?.id).toBe("p");
  });

  it("nothing under an open modal hears a press on what stands above it", () => {
    render(<DrawerUnderModal />);
    act(() => $("#ask").click());
    mouse($("#text"));
    expect(has(".lu-drawer-panel")).toBe(true);
    mouse($(".lu-modal-panel").previousElementSibling!);
    expect([has(".lu-modal-panel"), has(".lu-drawer-panel")]).toEqual([false, true]);
    mouse(document.body);
    expect(has(".lu-drawer-panel")).toBe(false);
  });

  it("a popover that closes as it opens a dialog hands the focus on, and the dialog hands it back to the anchor", () => {
    for (const page of twice(<PopoverToModal />)) {
      render(page);
      mouse($("#more"));
      expect(document.activeElement?.id).toBe("delete");
      mouse($("#delete"));
      expect(document.activeElement?.id).toBe("yes");
      expect(has("#delete")).toBe(false);
      key("Escape");
      expect(document.activeElement?.id).toBe("more");
    }
  });
});

describe("data-* props", () => {
  it("reach the surface of every overlay, and never replace what the kit sets there", () => {
    animate();
    const kit = {
      modal: { size: "md" },
      drawer: { side: "right", mode: "overlay" },
      popover: { side: "bottom" },
    } as const;
    for (const kind of ["modal", "drawer", "popover"] as const) {
      render(<Opens key={kind} kind={kind} id={kind} {...DATA} />);
      mouse($(`#${kind}`));
      wait(20);
      const surface = $('[data-testid="mine"]');
      expect(surface).toBe($(`.${kind}-surface`));
      expect(surface.dataset).toMatchObject({ row: "7", state: "open", ...kit[kind] });
      key("Escape");
      expect(surface.dataset.state).toBe("closing");
      wait(200);
    }
  });
});

/** A dialog that says where focus goes, on a page with a place for it to go back to. */
function Steps({ step, open, restore }: { step: number; open: boolean; restore?: boolean }): ReactElement {
  const first = useRef<HTMLButtonElement | null>(null);
  const back = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <button ref={back} type="button" id="back" />
      <Modal
        open={open}
        onClose={() => {}}
        initialFocusRef={first}
        focusReturnRef={back}
        focusKey={step}
        restoreFocus={restore}
        aria-label="Steps"
      >
        <button type="button" id="other" />
        <button ref={first} type="button" id="wanted" disabled={step === 2} />
      </Modal>
    </>
  );
}

/** A dialog whose one button is turned off by its own press, with or without another that is not. */
function Runs({ step, stop }: { step: "ask" | "running"; stop: boolean }): ReactElement {
  const pause = useRef<HTMLButtonElement | null>(null);
  return (
    <Modal open busy={step === "running"} onClose={() => {}} initialFocusRef={pause} focusKey={step} aria-label="Run">
      <button ref={pause} type="button" id="pause" disabled={step === "running"} />
      {stop ? <button type="button" id="stop" /> : null}
    </Modal>
  );
}

/** A dialog that is only rendered while it is open. */
function OnlyWhileOpen(): ReactElement {
  const [shown, setShown] = useState(false);
  return (
    <>
      <button type="button" id="open" onClick={() => setShown(true)} />
      {shown ? (
        <Modal open onClose={() => setShown(false)} aria-label="Now">
          <button type="button" id="done" onClick={() => setShown(false)} />
        </Modal>
      ) : null}
    </>
  );
}

/** A dialog opened from a scope, and one that is given the scope. */
function ScopedModals({ look, given }: { look: string; given?: boolean }): ReactElement {
  const scope = useRef<HTMLDivElement | null>(null);
  return (
    <>
      <div ref={scope} data-ledger-scope="" data-look={look} data-theme="dark" data-look-profile="compact">
        <Opens kind="modal" id="m" />
      </div>
      <Modal open={given === true} onClose={() => {}} scopeRef={scope} aria-label="Given">
        <i />
      </Modal>
    </>
  );
}

// ---------- Modal ----------

describe("Modal", () => {
  it("is a named dialog in the body, takes the focus, keeps Tab and the focus inside, and locks the scroll", () => {
    render(
      <>
        <Opens kind="modal" id="m" size="lg" />
        <button type="button" id="behind" />
      </>,
    );
    mouse($("#m"));
    const panel = $(".m-surface");
    expect(panel.closest("[data-lu-overlay]")?.parentElement).toBe(document.body);
    expect(panel.getAttribute("role")).toBe("dialog");
    expect(panel.getAttribute("aria-modal")).toBe("true");
    expect(panel.getAttribute("aria-label")).toBe("m");
    expect(panel.dataset.size).toBe("lg");
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.activeElement?.id).toBe("m-first");
    expect(key("Tab", { shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement?.id).toBe("m-close");
    expect(key("Tab").defaultPrevented).toBe(true);
    expect(document.activeElement?.id).toBe("m-first");
    // From the browser's own controls, or by script.
    act(() => $("#behind").focus());
    expect(document.activeElement?.id).toBe("m-first");
    mouse($("#m-close"));
    expect(document.activeElement?.id).toBe("m");
    expect(document.body.style.overflow).toBe("");
  });

  it("Tab in a calendar opened from it belongs to the calendar", () => {
    render(
      <Opens kind="modal" id="m">
        <DateInput value="2026-12-25" onChange={() => {}} aria-label="From" />
      </Opens>,
    );
    mouse($("#m"));
    mouse($(".lu-date-btn"));
    wait(20);
    const day = $('[data-iso="2026-12-25"]');
    expect(document.activeElement).toBe(day);
    // In the middle of the calendar the browser moves the focus itself.
    expect(key("Tab").defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(day);
  });

  it("busy keeps Escape and the backdrop out, and the owner can still close it", () => {
    const onClose = vi.fn();
    const draw = (props: Partial<ModalProps>): void =>
      render(
        <Modal open onClose={onClose} aria-label="Run" {...props}>
          <button type="button">Stop</button>
        </Modal>,
      );
    draw({ busy: true });
    const scrim = $(".lu-scrim");
    expect($(".lu-modal-panel").getAttribute("aria-busy")).toBe("true");
    for (let i = 0; i < 5; i++) expect(key("Escape").defaultPrevented).toBe(true);
    mouse(scrim);
    expect(onClose).not.toHaveBeenCalled();
    draw({ busy: false });
    key("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
    wait(0);
    mouse(scrim);
    expect(onClose).toHaveBeenCalledTimes(2);
    wait(0);
    draw({ closeOnBackdrop: false, closeOnEscape: false });
    mouse(scrim);
    expect(key("Escape").defaultPrevented).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(2);
    draw({ busy: true, open: false });
    expect(has(".lu-modal-panel")).toBe(false);
  });

  it("the backdrop closes it on the click and gives the focus back; with a popover open, only that closes", () => {
    render(
      <Opens kind="modal" id="m">
        <Opens kind="popover" id="p" />
      </Opens>,
    );
    mouse($("#m"));
    mouse($("#p"));
    mouse($(".lu-scrim"));
    expect([has(".m-surface"), has(".p-surface")]).toEqual([true, false]);
    // A press that ends elsewhere, as when text is selected out of the dialog, is no click on it.
    act(() => {
      $(".lu-scrim").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(has(".m-surface")).toBe(true);
    mouse($(".lu-scrim"));
    expect(has(".m-surface")).toBe(false);
    expect(document.activeElement?.id).toBe("m");
  });

  it("focus goes to initialFocusRef and focusReturnRef, moves again with focusKey, and stays with restoreFocus off", () => {
    render(<Steps step={1} open />);
    expect(document.activeElement?.id).toBe("wanted");
    act(() => $("#other").focus());
    render(<Steps step={1} open />);
    expect(document.activeElement?.id).toBe("other");
    act(() => (document.activeElement as HTMLElement).blur());
    // What was wanted can't take it now: the first control does.
    render(<Steps step={2} open />);
    expect(document.activeElement?.id).toBe("other");
    render(<Steps step={3} open />);
    expect(document.activeElement?.id).toBe("wanted");
    render(<Steps step={3} open={false} />);
    expect(document.activeElement?.id).toBe("back");
    render(<Steps step={3} open restore={false} />);
    render(<Steps step={3} open={false} restore={false} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("a new focusKey moves the focus off a button that the same commit disabled", () => {
    // Chromium keeps such a button as document.activeElement until after the layout effects, as this DOM does for good.
    for (const stop of [true, false]) {
      render(<Runs step="ask" stop={stop} />);
      const pause = $<HTMLButtonElement>("#pause");
      act(() => pause.focus());
      expect(document.activeElement).toBe(pause);
      render(<Runs step="running" stop={stop} />);
      expect(pause.disabled).toBe(true);
      expect(document.activeElement).toBe(stop ? $("#stop") : $(".lu-modal-panel"));
    }
  });

  it("focus goes to an initialFocusRef the browser can focus without a tabindex, such as a frame, and past one it can't", () => {
    const wanted: RefObject<HTMLElement | null> = { current: null };
    const draw = (inside: ReactElement): void => {
      render(
        <Modal key={inside.type as string} open onClose={() => {}} initialFocusRef={wanted} aria-label="Preview">
          <button type="button" id="first" />
          {inside}
        </Modal>,
      );
    };
    draw(<iframe ref={wanted as RefObject<HTMLIFrameElement | null>} id="frame" title="Preview" />);
    expect(document.activeElement?.id).toBe("frame");
    // This DOM would focus a plain element too: in a browser that does nothing.
    const plain = (el: HTMLElement | null): void => {
      if (el) el.focus = () => {};
      wanted.current = el;
    };
    draw(<p ref={plain} id="text" />);
    expect(document.activeElement?.id).toBe("first");
  });

  it("gives the focus back when its owner takes it away without closing it, in strict mode too", () => {
    for (const page of twice(<OnlyWhileOpen />)) {
      render(page);
      mouse($("#open"));
      expect(document.activeElement?.id).toBe("done");
      mouse($("#done"));
      expect(has(".lu-modal-panel")).toBe(false);
      expect(document.activeElement?.id).toBe("open");
    }
  });

  it("wears the look of scopeRef, or of what it opened from, and follows it while it is open", () => {
    const looks = () =>
      [...document.querySelectorAll("[data-lu-overlay]")].map((el) => [
        el.getAttribute("data-look"),
        el.getAttribute("data-theme"),
      ]);
    render(<ScopedModals look="s2-ice" />);
    mouse($("#m"));
    expect(looks()).toEqual([["s2-ice", "dark"]]);
    render(<ScopedModals look="s2-ink" />);
    expect(looks()).toEqual([["s2-ink", "dark"]]);
    key("Escape");
    render(<ScopedModals look="s2-air" />);
    render(<ScopedModals look="s2-air" given />);
    expect(looks()).toEqual([["s2-air", "dark"]]);
  });
});

// ---------- Drawer ----------

/** A field that reports each time it mounts. */
function Counted({ mounts }: { mounts: () => void }): ReactElement {
  useEffect(mounts, [mounts]);
  return <input id="field" defaultValue="" />;
}

describe("Drawer", () => {
  it("portal={false} keeps one tree between inline and overlay: fields, focus and scroll stay as they are", () => {
    const mounts = vi.fn();
    const draw = (mode: DrawerMode): void =>
      render(
        <div id="row">
          <Drawer open mode={mode} portal={false} onClose={() => {}} aria-label="Details" className="d">
            <Counted mounts={mounts} />
          </Drawer>
        </div>,
      );
    draw("inline");
    const [panel, field] = [$(".d"), $<HTMLInputElement>("#field")];
    expect(panel.closest("#row")).not.toBeNull();
    expect(panel.getAttribute("role")).toBe("complementary");
    expect(panel.style.zIndex).toBe("");
    expect(overlayStack.nodes()).toEqual([]);
    field.value = "unsaved";
    field.focus();
    panel.scrollTop = 40;
    fc.assert(
      fc.property(fc.array(fc.constantFrom<DrawerMode>("inline", "overlay"), { maxLength: 8 }), (modes) => {
        for (const mode of modes) {
          draw(mode);
          expect($(".d")).toBe(panel);
          expect($("#field")).toBe(field);
          expect([field.value, document.activeElement, panel.scrollTop]).toEqual(["unsaved", field, 40]);
          expect(panel.getAttribute("role")).toBe(mode === "overlay" ? "dialog" : "complementary");
          expect(overlayStack.nodes()).toHaveLength(mode === "overlay" ? 1 : 0);
          expect(document.body.style.overflow).toBe(mode === "overlay" ? "hidden" : "");
        }
      }),
      { numRuns: 30 },
    );
    expect(mounts).toHaveBeenCalledTimes(1);
  });

  it("turning into a modal overlay takes the focus in; back inline leaves it", () => {
    const draw = (mode: DrawerMode): void =>
      render(
        <>
          <button type="button" id="row" />
          <Drawer open mode={mode} portal={false} onClose={() => {}} aria-label="Details">
            <button type="button" id="inside" />
          </Drawer>
        </>,
      );
    draw("inline");
    act(() => $("#row").focus());
    draw("overlay");
    expect(document.activeElement?.id).toBe("inside");
    draw("inline");
    expect(document.activeElement?.id).toBe("inside");
    act(() => $("#row").focus());
    expect(document.activeElement?.id).toBe("row");
  });

  it("inline, it is the last to hear Escape: after popups, dialogs and whoever used the key", () => {
    render(
      <>
        <input id="search" onKeyDown={(event) => event.currentTarget.value && event.preventDefault()} />
        <Opens kind="modal" id="deaf" closeOnEscape={false} />
        <Opens kind="drawer" id="d" mode="inline">
          <Pick />
        </Opens>
      </>,
    );
    mouse($("#d"));
    // It took no focus: the page goes on.
    expect(document.activeElement?.id).toBe("d");
    const search = $<HTMLInputElement>("#search");
    act(() => search.focus());
    search.value = "x";
    key("Escape");
    expect(has(".d-surface")).toBe(true);
    mouse($('[role="combobox"]'));
    key("Escape");
    expect([has('[role="listbox"]'), has(".d-surface")]).toEqual([false, true]);
    mouse($("#deaf"));
    expect(key("Escape").defaultPrevented).toBe(false);
    expect(has(".d-surface")).toBe(true);
    mouse($("#deaf-close"));
    search.value = "";
    act(() => search.focus());
    expect(key("Escape").defaultPrevented).toBe(true);
    expect(has(".d-surface")).toBe(false);
    expect(document.activeElement).toBe(search);
    // Closed with the focus inside, it hands it back as an overlay does.
    mouse($("#d"));
    mouse($("#d-close"));
    expect(document.activeElement?.id).toBe("d");
  });

  it("busy inline keeps Escape out as well", () => {
    const onClose = vi.fn();
    render(
      <Drawer open busy mode="inline" onClose={onClose} aria-label="Details">
        <i />
      </Drawer>,
    );
    key("Escape");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("without a scrim the page stays live: a press outside closes it, on an ignored row or its trigger it does not", () => {
    render(
      <>
        <table>
          <tbody>
            <tr id="tr">
              <td>Row</td>
            </tr>
          </tbody>
        </table>
        <Opens
          kind="drawer"
          id="d"
          modal={false}
          outsideIgnore={(target) => target.parentElement?.closest("tbody") != null}
        />
        <button type="button" id="else" />
      </>,
    );
    mouse($("#d"));
    expect(has(".d-surface")).toBe(true);
    expect(document.activeElement?.id).toBe("d");
    expect($(".d-surface").getAttribute("aria-modal")).toBe("false");
    expect($(".lu-scrim").hasAttribute("data-off")).toBe(true);
    expect(document.body.style.overflow).toBe("");
    mouse($("#tr td"));
    expect(has(".d-surface")).toBe(true);
    mouse($("#d"));
    expect(has(".d-surface")).toBe(false);
    mouse($("#d"));
    mouse($("#else"));
    expect(has(".d-surface")).toBe(false);
    expect(document.activeElement?.id).toBe("else");
  });

  it("stands on its side, in the body by default, and renders inline content on a server", () => {
    render(<Opens kind="drawer" id="d" side="left" />);
    mouse($("#d"));
    expect($(".d-surface").dataset).toMatchObject({ side: "left", mode: "overlay" });
    expect($(".d-surface").closest("[data-lu-overlay]")?.parentElement).toBe(document.body);
    mouse($(".lu-scrim"));
    expect(has(".d-surface")).toBe(false);
    const html = renderToString(
      <Drawer open mode="inline" onClose={() => {}} aria-label="Details">
        Body
      </Drawer>,
    );
    expect(html).toContain("Body");
    expect(html).not.toContain("data-lu-overlay");
  });
});

// ---------- Popover ----------

/** An element of an app's own on `usePopup`, which reports `placed` after each commit. */
function OwnPopup(props: { open: boolean; rect: PopupRect | null; placed: (placed: boolean) => void }): ReactNode {
  const { open, rect, placed } = props;
  const popupRef = useRef<HTMLDivElement | null>(null);
  const popup = usePopup({ open, onClose: () => {}, popupRef, getAnchorRect: () => rect });
  useEffect(() => placed(popup.placed));
  return popup.portal(<div ref={popupRef} id="own" style={popup.style} />);
}

describe("Popover", () => {
  /** A page 1000×800 with an anchor whose box the test moves. */
  function layOut(box: { current: PopupRect }): void {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1000);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const { x, y, width, height } = this.id === "p" ? box.current : { x: 0, y: 0, width: 0, height: 0 };
      return new DOMRect(x, y, width, height);
    });
  }
  const scroll = (): void => act(() => void window.dispatchEvent(new Event("scroll")));

  it("closes once its anchor has been in sight and no longer is, unless told not to", () => {
    const box = { current: { x: 100, y: 100, width: 80, height: 20 } };
    layOut(box);
    const cases: [boolean | undefined, boolean][] = [
      [undefined, false],
      [false, true],
    ];
    for (const [closeOnAnchorLost, stays] of cases) {
      box.current = { ...box.current, y: 100 };
      render(<Opens key={String(stays)} kind="popover" id="p" closeOnAnchorLost={closeOnAnchorLost} />);
      mouse($("#p"));
      box.current = { ...box.current, y: -10 };
      scroll();
      expect(has(".p-surface")).toBe(true);
      box.current = { ...box.current, y: -25 };
      scroll();
      expect(has(".p-surface")).toBe(stays);
    }
    act(() => root?.render(null));
    // Opened by a shortcut while the anchor is out of sight: it stays until the anchor has come and gone.
    render(<Opens kind="popover" id="p" />);
    mouse($("#p"));
    scroll();
    expect(has(".p-surface")).toBe(true);
    box.current = { ...box.current, y: 100 };
    scroll();
    box.current = { ...box.current, y: 900 };
    scroll();
    expect(has(".p-surface")).toBe(false);
  });

  it("hangs from a point: 0×0 counts as in sight, leaving the window or giving no point closes it", () => {
    layOut({ current: { x: 0, y: 0, width: 0, height: 0 } });
    const onClose = vi.fn();
    const at = (rect: PopupRect | null): void => {
      render(
        <Popover open onClose={onClose} getAnchorRect={() => rect} aria-label="Day" offset={{ x: 5, y: 10 }}>
          Day
        </Popover>,
      );
      scroll();
    };
    at({ x: 300, y: 200, width: 0, height: 0 });
    expect(onClose).not.toHaveBeenCalled();
    expect([$(".lu-popover").style.left, $(".lu-popover").style.top]).toEqual(["305px", "210px"]);
    at({ x: 999, y: 799, width: 0, height: 0 });
    expect(onClose).not.toHaveBeenCalled();
    at({ x: 1001, y: 200, width: 0, height: 0 });
    expect(onClose).toHaveBeenCalledTimes(1);
    wait(0);
    at(null);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("resets its position once unmounted so reopening without an anchor rect stays hidden instead of flashing stale coordinates", () => {
    layOut({ current: { x: 0, y: 0, width: 0, height: 0 } });
    const draw = (open: boolean, rect: PopupRect | null, focusKey?: number): void => {
      render(
        <Popover
          open={open}
          onClose={() => {}}
          getAnchorRect={() => rect}
          closeOnAnchorLost={false}
          focusKey={focusKey}
          aria-label="Day"
        >
          <button type="button" id="pop-btn">
            Day
          </button>
        </Popover>,
      );
    };
    draw(true, { x: 300, y: 200, width: 20, height: 20 }, 1);
    const first = $<HTMLElement>(".lu-popover");
    expect([first.style.left, first.style.top, first.style.visibility]).toEqual(["300px", "224px", ""]);
    draw(false, { x: 300, y: 200, width: 20, height: 20 }, 1);
    expect(has(".lu-popover")).toBe(false);
    draw(true, null, 2);
    const reopened = $<HTMLElement>(".lu-popover");
    expect([reopened.style.left, reopened.style.top, reopened.style.visibility]).toEqual(["0px", "0px", "hidden"]);
    draw(true, { x: 120, y: 80, width: 20, height: 20 }, 3);
    expect([reopened.style.left, reopened.style.top, reopened.style.visibility]).toEqual(["120px", "104px", ""]);
  });

  it("follows another anchor and another focusKey while it is open, and closes when its anchor is taken away", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return new DOMRect(Number(this.dataset.x ?? 0), 50, 10, 10);
    });
    const onClose = vi.fn();
    const draw = (day: string, days = ["1", "2"]): void =>
      render(
        <>
          {days.map((d) => (
            <button key={d} type="button" id={`day${d}`} data-x={Number(d) * 100} />
          ))}
          <Popover
            open
            onClose={onClose}
            getAnchorElement={() => document.getElementById(`day${day}`)}
            focusKey={day}
            aria-label="Day"
          >
            <button type="button" id="link" />
            <button type="button" id="other" />
          </Popover>
        </>,
      );
    draw("1");
    const popover = $(".lu-popover");
    expect(popover.style.left).toBe("100px");
    expect(document.activeElement?.id).toBe("link");
    act(() => $("#other").focus());
    draw("2");
    expect($(".lu-popover")).toBe(popover);
    expect(popover.style.left).toBe("200px");
    expect(document.activeElement?.id).toBe("link");
    expect(onClose).not.toHaveBeenCalled();
    draw("2", ["1"]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a press near the anchor right after opening is the gesture's own; one farther away closes it at once", () => {
    const box = { current: { x: 100, y: 100, width: 80, height: 20 } };
    layOut(box);
    render(
      <>
        <Opens kind="popover" id="p" openGraceMs={700} />
        <span id="page" />
      </>,
    );
    const shown = (): boolean => has(".p-surface");
    mouse($("#p"));
    mouse($("#page"), { clientX: 185, clientY: 125 });
    expect(shown()).toBe(true);
    wait(701);
    mouse($("#page"), { clientX: 185, clientY: 125 });
    expect(shown()).toBe(false);
    mouse($("#p"));
    mouse($("#page"), { clientX: 400, clientY: 400 });
    expect(shown()).toBe(false);
  });

  it("moves focus in for a dialog or when asked, and Tab wraps only with trapFocus", () => {
    const second: RefObject<HTMLButtonElement | null> = { current: null };
    const cases: [Partial<PopoverProps>, string][] = [
      [{}, "p-first"],
      [{ role: "region" }, "p"],
      [{ role: "region", autoFocus: true }, "p-first"],
      [{ autoFocus: false }, "p"],
      [{ autoFocus: second }, "second"],
    ];
    for (const [i, [props, focused]] of cases.entries()) {
      for (const trapFocus of [false, true]) {
        render(
          <Opens key={`${i}${trapFocus}`} kind="popover" id="p" trapFocus={trapFocus} {...props}>
            <button ref={second} type="button" id="second" />
          </Opens>,
        );
        mouse($("#p"));
        expect(document.activeElement?.id).toBe(focused);
        act(() => $("#p-close").focus());
        expect(key("Tab").defaultPrevented).toBe(trapFocus);
        expect(document.activeElement?.id).toBe(trapFocus ? "p-first" : "p-close");
        key("Escape");
        expect(document.activeElement?.id).toBe("p");
      }
    }
  });

  it("takes an id for aria-controls, else has one of its own", () => {
    const draw = (id?: string): void =>
      render(
        <Popover open id={id} onClose={() => {}} getAnchorRect={() => new DOMRect(1, 1, 1, 1)} aria-label="Day">
          Day
        </Popover>,
      );
    draw("day-details");
    expect($(".lu-popover").id).toBe("day-details");
    draw();
    expect($(".lu-popover").id).not.toBe("");
    expect($(".lu-popover").id).not.toBe("day-details");
  });

  it("mounts in portalContainer, an element or a function of the anchor, and in the body when that gives none", () => {
    const host = document.body.appendChild(document.createElement("section"));
    const parentOf = (portalContainer: PopoverProps["portalContainer"]): Element | null | undefined => {
      render(<Opens key={String(portalContainer)} kind="popover" id="p" portalContainer={portalContainer} />);
      mouse($("#p"));
      return $(".p-surface").closest("[data-lu-popup]")?.parentElement;
    };
    expect(parentOf(host)).toBe(host);
    const pick = vi.fn(() => host);
    expect(parentOf(pick)).toBe(host);
    expect(pick).toHaveBeenLastCalledWith($("#p"));
    expect(parentOf(() => null)).toBe(document.body);
    expect(parentOf(undefined)).toBe(document.body);
  });

  it("places itself again on each remeasureEvent while it is open, and listens no longer once it is closed", () => {
    const box = { current: { x: 100, y: 100, width: 80, height: 20 } };
    layOut(box);
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const named = (spy: { mock: { calls: unknown[][] } }): unknown[] =>
      spy.mock.calls.map(([name]) => name).filter((name) => String(name).startsWith("app:"));
    const draw = (events: PopoverProps["remeasureEvent"]): void =>
      render(<Opens kind="popover" id="p" remeasureEvent={events} />);
    const moveTo = (x: number, event: string): string => {
      box.current = { ...box.current, x };
      act(() => void window.dispatchEvent(new Event(event)));
      return $(".p-surface").style.left;
    };
    draw("app:panes");
    expect(named(add)).toEqual([]);
    mouse($("#p"));
    expect(moveTo(200, "app:panes")).toBe("200px");
    expect(moveTo(300, "app:other")).toBe("200px");
    draw(["app:panes", "app:other"]);
    expect(moveTo(400, "app:other")).toBe("400px");
    expect(moveTo(500, "app:panes")).toBe("500px");
    // The same names in a new array: nothing to do.
    const before = named(add).length;
    draw(["app:panes", "app:other"]);
    expect(named(add)).toHaveLength(before);
    key("Escape");
    expect(named(remove).sort()).toEqual(named(add).sort());
  });

  it("usePopup says whether it is placed: not without an anchor rect, and not once it is closed", () => {
    const placed = vi.fn();
    render(<OwnPopup open rect={null} placed={placed} />);
    expect($("#own").style.visibility).toBe("hidden");
    expect(placed).toHaveBeenLastCalledWith(false);
    render(<OwnPopup open rect={{ x: 10, y: 10, width: 10, height: 10 }} placed={placed} />);
    act(() => void window.dispatchEvent(new Event("resize")));
    expect($("#own").style.visibility).toBe("");
    expect(placed).toHaveBeenLastCalledWith(true);
    render(<OwnPopup open={false} rect={null} placed={placed} />);
    expect(has("#own")).toBe(false);
    expect(placed).toHaveBeenLastCalledWith(false);
  });

  it("closeOnTab closes it and goes on from the anchor", () => {
    render(<Opens kind="popover" id="p" closeOnTab />);
    mouse($("#p"));
    expect(key("Tab").defaultPrevented).toBe(false);
    expect(has(".p-surface")).toBe(false);
    expect(document.activeElement?.id).toBe("p");
  });

  it("counts as a popup of the element its anchor is in, with all that is opened from it", () => {
    render(
      <div id="cell">
        <Opens kind="popover" id="p">
          <Opens kind="modal" id="m" />
        </Opens>
      </div>,
    );
    const cell = $("#cell");
    expect(hasOpenPopupFor(cell)).toBe(false);
    mouse($("#p"));
    mouse($("#m"));
    expect(hasOpenPopupFor(cell)).toBe(true);
    expect(isInsidePopupFor(cell, $("#p-first"))).toBe(true);
    expect(isInsidePopupFor(cell, $("#m-first"))).toBe(true);
    expect(isInsidePopupFor(cell, $("#p"))).toBe(false);
  });
});
