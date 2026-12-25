// @vitest-environment happy-dom
import {
  Checkbox,
  DateInput,
  hasOpenPopupFor,
  isInsidePopupFor,
  LookMenu,
  MonthInput,
  Segmented,
  type SegmentedOption,
  Select,
} from "@n-uf/ledger-ui/controls";
import { createLookStore } from "@n-uf/ledger-ui/foundations";
import { act, type ReactElement, type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let container: HTMLElement;
let root: Root | undefined;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  container = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function render(element: ReactElement): void {
  act(() => {
    root ??= createRoot(container);
    root.render(element);
  });
}

function key(target: Element | Document, name: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function click(el: Element | null): void {
  if (!el) throw new Error("nothing to click");
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function press(el: Element): void {
  act(() => {
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  });
}

const $ = <T extends Element = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const $$ = (selector: string): Element[] => [...document.querySelectorAll(selector)];

describe("Checkbox", () => {
  it("reports clicks, mirrors state in data attributes and sets indeterminate", () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange} label="Fees" dirty invalid aria-describedby="help" />);
    const input = $<HTMLInputElement>("input")!;
    expect($(".lu-cb")?.getAttribute("data-state")).toBe("unchecked");
    expect($(".lu-cb")?.hasAttribute("data-dirty")).toBe(true);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe("help");
    click(input);
    expect(onChange).toHaveBeenCalledWith(true);
    render(<Checkbox checked indeterminate onChange={onChange} label="Fees" />);
    expect(input.indeterminate).toBe(true);
    expect($(".lu-cb")?.getAttribute("data-state")).toBe("indeterminate");
    expect(input.getAttribute("aria-checked")).toBe("mixed");
  });

  it("takes a ref as a plain prop", () => {
    let el: HTMLInputElement | null = null;
    render(
      <Checkbox
        checked
        onChange={() => {}}
        ref={(node) => {
          el = node;
        }}
      />,
    );
    expect(el).toBe($("input"));
  });
});

describe("Segmented", () => {
  // biome-ignore lint/correctness/noComponentHookFactories: a describe body runs once, so this is one component
  function Harness(props: { onChange?: (v: string) => void; disabled?: boolean }): ReactElement {
    const [value, setValue] = useState("b");
    return (
      <Segmented
        aria-label="Pick"
        value={value}
        disabled={props.disabled}
        size="sm"
        onChange={(v) => {
          setValue(v);
          props.onChange?.(v);
        }}
        options={[
          { value: "a", label: "Alpha" },
          { value: "b", label: "Beta" },
          { value: "c", label: "Gamma", disabled: true },
          { value: "d", label: "Delta" },
        ]}
      />
    );
  }

  it("is a radiogroup with one tab stop and a bold spacer under every label", () => {
    render(<Harness />);
    expect($('[role="radiogroup"]')?.getAttribute("data-size")).toBe("sm");
    const radios = $$('[role="radio"]');
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true", "false", "false"]);
    expect(radios.map((r) => r.getAttribute("tabindex"))).toEqual(["-1", "0", "-1", "-1"]);
    expect($$(".lu-seg-spacer").map((s) => s.textContent)).toEqual(["Alpha", "Beta", "Gamma", "Delta"]);
    expect($(".lu-seg-thumb")?.hasAttribute("data-instant")).toBe(true);
  });

  it("moves with arrows past disabled options and wraps", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    key($('[role="radio"][aria-checked="true"]')!, "ArrowRight");
    expect(onChange).toHaveBeenLastCalledWith("d");
    key($('[role="radio"][aria-checked="true"]')!, "ArrowRight");
    expect(onChange).toHaveBeenLastCalledWith("a");
    click($$('[role="radio"]')[1]!);
    expect(onChange).toHaveBeenLastCalledWith("b");
  });

  it("places the thumb from subpixel rects and re-measures when the choice changes", () => {
    // Four equal columns of 40.5px in a strip at x = 100 (border 1px, gap 2px): offsetLeft would round these.
    const rects = new Map<Element, DOMRect>();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return rects.get(this) ?? new DOMRect(0, 0, 0, 0);
    });
    render(<Harness />);
    const strip = $(".lu-seg")!;
    const radios = $$('[role="radio"]');
    rects.set(strip, new DOMRect(100, 0, 180.5, 26));
    radios.forEach((radio, i) => {
      rects.set(radio, new DOMRect(103 + i * 42.5, 3, 40.5, 20));
    });
    render(<Harness />);
    const thumb = $<HTMLElement>(".lu-seg-thumb")!;
    // Re-measure through a click on Delta, then on Alpha.
    const border = Number.parseFloat(getComputedStyle(strip).borderLeftWidth) || 0;
    const thumbX = (): number =>
      Number.parseFloat(/translate3d\(([-\d.]+)px/.exec(thumb.style.transform)?.[1] ?? "NaN");
    click(radios[3]!);
    expect(thumb.style.width).toBe("40.5px");
    expect(thumbX()).toBeCloseTo(3 + 3 * 42.5 - border, 5);
    click(radios[0]!);
    expect(thumb.style.width).toBe("40.5px");
    expect(thumbX()).toBeCloseTo(3 - border, 5);
  });

  it("ignores keys while disabled", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} disabled />);
    key($('[role="radio"][aria-checked="true"]')!, "ArrowRight");
    expect(onChange).not.toHaveBeenCalled();
    expect($(".lu-seg")?.hasAttribute("data-disabled")).toBe(true);
  });

  it("Tab enters at the first enabled option when the chosen one is disabled", () => {
    render(
      <Segmented
        aria-label="Pick"
        value="c"
        onChange={() => {}}
        options={[
          { value: "a", label: "Alpha", disabled: true },
          { value: "b", label: "Beta" },
          { value: "c", label: "Gamma", disabled: true },
        ]}
      />,
    );
    const radios = $$('[role="radio"]');
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "false", "true"]);
    expect(radios.map((r) => r.getAttribute("tabindex"))).toEqual(["-1", "0", "-1"]);
  });
});

describe("Segmented: options with their own attributes", () => {
  it("puts the name, class, hooks and handlers of an option on its button", () => {
    const onPointerEnter = vi.fn();
    render(
      <Segmented
        aria-label="Range"
        value="7"
        onChange={() => {}}
        options={[
          {
            value: "7",
            label: "7d",
            "aria-label": "Last 7 days",
            optionProps: { className: "app-opt", "data-range": 7, title: "A week", onPointerEnter },
          },
          { value: "30", label: "30d", title: "A month", optionProps: { title: "Not this", "aria-label": "Thirty" } },
          { value: "90", label: "90d" },
        ]}
      />,
    );
    const [week, month, quarter] = $$('[role="radio"]');
    expect(week!.className).toBe("lu-seg-opt app-opt");
    expect(["aria-label", "data-range", "title"].map((name) => week!.getAttribute(name))).toEqual([
      "Last 7 days",
      "7",
      "A week",
    ]);
    act(() => {
      week!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    });
    expect(onPointerEnter).toHaveBeenCalledTimes(1);
    // An option's own fields win over the same ones in optionProps.
    expect([month!.getAttribute("title"), month!.getAttribute("aria-label")]).toEqual(["A month", "Thirty"]);
    expect([quarter!.className, quarter!.hasAttribute("aria-label")]).toEqual(["lu-seg-opt", false]);
  });

  it("lets nothing in optionProps replace what the kit owns", () => {
    const onChange = vi.fn();
    const clobber = {
      type: "submit",
      role: "tab",
      "aria-checked": "mixed",
      "data-state": "on",
      disabled: true,
      tabIndex: 5,
      onClick: vi.fn(),
      children: "Gone",
      ref: vi.fn(),
    };
    const draw = (optionProps?: object): string => {
      render(
        <Segmented
          aria-label="Range"
          value="b"
          onChange={onChange}
          options={[
            { value: "a", label: "Alpha", optionProps: optionProps as SegmentedOption["optionProps"] },
            { value: "b", label: "Beta" },
          ]}
        />,
      );
      return $(".lu-seg")!.outerHTML;
    };
    const plain = draw();
    expect(draw(clobber)).toBe(plain);
    click($$('[role="radio"]')[0]!);
    expect(onChange).toHaveBeenCalledWith("a");
    expect(clobber.onClick).not.toHaveBeenCalled();
    expect(clobber.ref).not.toHaveBeenCalled();
  });
});

describe("Select", () => {
  const OPTIONS = [
    { value: "burst", label: "n-uf Burst", note: "Check runs" },
    { value: "legacy", label: "Legacy pool", disabled: true },
    { value: "edge", label: "n-uf Edge" },
    { value: "ice", label: "Ice" },
  ];

  // biome-ignore lint/correctness/noComponentHookFactories: a describe body runs once, so this is one component
  function Harness(props: { onChange?: (v: string) => void; stableWidth?: boolean }): ReactElement {
    const [value, setValue] = useState("burst");
    return (
      <Select
        aria-label="Pool"
        value={value}
        options={OPTIONS}
        stableWidth={props.stableWidth}
        onChange={(v) => {
          setValue(v);
          props.onChange?.(v);
        }}
      />
    );
  }

  it("reserves the widest label by default and opens a listbox in a body portal", () => {
    render(<Harness />);
    const trigger = $('[role="combobox"]')!;
    expect($$(".lu-sel-reserve").map((s) => s.textContent)).toEqual([
      "Select…",
      "n-uf Burst",
      "Legacy pool",
      "n-uf Edge",
      "Ice",
    ]);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    click(trigger);
    const list = $('[role="listbox"]')!;
    expect(list).not.toBeNull();
    expect(container.contains(list)).toBe(false);
    expect(list.parentElement?.parentElement).toBe(document.body);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("aria-activedescendant")).toBe($$('[role="option"]')[0]?.id);
    expect(hasOpenPopupFor(trigger)).toBe(true);
    expect(isInsidePopupFor(trigger, list.querySelector('[role="option"]'))).toBe(true);
  });

  it("no reserve when stableWidth is off", () => {
    render(<Harness stableWidth={false} />);
    expect($$(".lu-sel-reserve")).toHaveLength(0);
  });

  it("keys: arrows skip disabled, Enter picks, Escape closes the leaf and keeps focus", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const trigger = $<HTMLButtonElement>('[role="combobox"]')!;
    trigger.focus();
    key(trigger, "ArrowDown");
    expect($('[role="listbox"]')).not.toBeNull();
    key(trigger, "ArrowDown");
    expect(trigger.getAttribute("aria-activedescendant")).toBe($$('[role="option"]')[2]?.id);
    key(trigger, "Enter");
    expect(onChange).toHaveBeenLastCalledWith("edge");
    expect($('[role="listbox"]')).toBeNull();
    key(trigger, "ArrowDown");
    const esc = key(trigger, "Escape");
    expect(esc.defaultPrevented).toBe(true);
    expect($('[role="listbox"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(hasOpenPopupFor(trigger)).toBe(false);
  });

  it("typeahead while closed picks the first enabled match", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const trigger = $('[role="combobox"]')!;
    key(trigger, "a");
    expect(onChange).not.toHaveBeenCalled();
    key(trigger, "i");
    expect(onChange).toHaveBeenLastCalledWith("ice");
  });

  it("an outside press closes it without moving focus; a disabled option does nothing", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const trigger = $('[role="combobox"]')!;
    click(trigger);
    click($$('[role="option"]')[1]!);
    expect(onChange).not.toHaveBeenCalled();
    expect($('[role="listbox"]')).not.toBeNull();
    const outside = document.body.appendChild(document.createElement("p"));
    press(outside);
    expect($('[role="listbox"]')).toBeNull();
  });

  it("mirrors the anchor's [data-ledger-scope] onto the portal", () => {
    render(
      <div data-ledger-scope="" data-look="s2-ice" data-theme="dark" data-look-profile="expressive">
        <Harness />
      </div>,
    );
    click($('[role="combobox"]'));
    const layer = $('[role="listbox"]')!.closest(".lu-pop-layer")!;
    expect(layer.getAttribute("data-ledger-scope")).toBe("");
    expect(layer.getAttribute("data-look")).toBe("s2-ice");
    expect(layer.getAttribute("data-theme")).toBe("dark");
    expect(layer.getAttribute("data-look-profile")).toBe("expressive");
  });

  it("portals to a portalContainer callback", () => {
    const host = document.body.appendChild(document.createElement("section"));
    render(<Select aria-label="Here" value="" options={OPTIONS} onChange={() => {}} portalContainer={() => host} />);
    click($('[role="combobox"]'));
    expect(host.querySelector('[role="listbox"]')).not.toBeNull();
    expect($(".lu-sel-text")?.hasAttribute("data-placeholder")).toBe(true);
  });

  it("a click opens on the first enabled option when the chosen one is disabled", () => {
    render(<Select aria-label="Pool" value="legacy" options={OPTIONS} onChange={() => {}} />);
    const trigger = $('[role="combobox"]')!;
    click(trigger);
    expect(trigger.getAttribute("aria-activedescendant")).toBe($$('[role="option"]')[0]?.id);
  });
});

describe("DateInput and MonthInput", () => {
  // biome-ignore lint/correctness/noComponentHookFactories: a describe body runs once, so this is one component
  function DateHarness(props: { onChange?: (v: string) => void; initial?: string }): ReactElement {
    const [value, setValue] = useState(props.initial ?? "2026-01-31");
    return (
      <DateInput
        aria-label="Day"
        value={value}
        today="2026-01-15"
        onChange={(v) => {
          setValue(v);
          props.onChange?.(v);
        }}
      />
    );
  }

  it("a 42-cell calendar that pages by month without changing its cell count, and picks", () => {
    const onChange = vi.fn();
    render(<DateHarness onChange={onChange} />);
    click($('[aria-label="Choose date"]'));
    expect($('[role="dialog"]')).not.toBeNull();
    expect($$(".lu-cal-cell")).toHaveLength(42);
    expect($(".lu-cal-title")?.textContent).toBe("January 2026");
    expect(document.activeElement?.getAttribute("data-iso")).toBe("2026-01-31");
    click($('[aria-label="Next month"]'));
    expect($(".lu-cal-title")?.textContent).toBe("February 2026");
    expect($$(".lu-cal-cell")).toHaveLength(42);
    expect($('[data-iso="2026-02-28"]')?.getAttribute("tabindex")).toBe("0");
    click($('[data-iso="2026-02-10"]'));
    expect(onChange).toHaveBeenLastCalledWith("2026-02-10");
    expect($('[role="dialog"]')).toBeNull();
  });

  it("keyboard moves focus by day, week and month; Escape returns focus to the field", () => {
    render(<DateHarness />);
    click($('[aria-label="Choose date"]'));
    const grid = $(".lu-cal-grid")!;
    key(grid, "ArrowRight");
    expect(document.activeElement?.getAttribute("data-iso")).toBe("2026-02-01");
    key($(".lu-cal-grid")!, "ArrowUp");
    expect(document.activeElement?.getAttribute("data-iso")).toBe("2026-01-25");
    key($(".lu-cal-grid")!, "PageDown");
    expect(document.activeElement?.getAttribute("data-iso")).toBe("2026-02-25");
    key(document.activeElement!, "Escape");
    expect($('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe($(".lu-date-input"));
  });

  it("keeps the footer Clear mounted and disabled when empty, and the inline clear in its slot", () => {
    render(<DateHarness initial="" />);
    expect($(".lu-date-clear")?.hasAttribute("data-hidden")).toBe(true);
    click($('[aria-label="Choose date"]'));
    const clear = $$(".lu-cal-foot button").find((b) => b.textContent === "Clear") as HTMLButtonElement;
    expect(clear.disabled).toBe(true);
  });

  it("commits typed valid dates on Enter and reverts invalid ones", () => {
    const onChange = vi.fn();
    render(<DateHarness onChange={onChange} />);
    const input = $<HTMLInputElement>(".lu-date-input")!;
    const type = (text: string) =>
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    type("2026-02-31");
    key(input, "Enter");
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("2026-01-31");
    type("2026-03-01");
    key(input, "Enter");
    expect(onChange).toHaveBeenLastCalledWith("2026-03-01");
  });

  it("Tab cycles inside the dialog", () => {
    render(<DateHarness />);
    click($('[aria-label="Choose date"]'));
    const dialog = $('[role="dialog"]')!;
    const today = $$(".lu-cal-foot button").find((b) => b.textContent === "Today") as HTMLButtonElement;
    const clear = $$(".lu-cal-foot button").find((b) => b.textContent === "Clear") as HTMLButtonElement;
    clear.focus();
    const tab = key(clear, "Tab");
    expect(tab.defaultPrevented).toBe(true);
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe($('[aria-label="Previous month"]'));
    expect(today).not.toBeNull();
  });

  it("MonthInput shows twelve months and picks one", () => {
    const onChange = vi.fn();
    render(<MonthInput aria-label="Month" value="2026-12" currentMonth="2026-12" onChange={onChange} />);
    click($('[aria-label="Choose month"]'));
    expect($$(".lu-cal-cell")).toHaveLength(12);
    expect($(".lu-cal-title")?.textContent).toBe("2026");
    // The first open puts focus inside the dialog, on the chosen month, once the dialog is placed and shown.
    expect($('[role="dialog"]')?.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.getAttribute("data-iso")).toBe("2026-12");
    click($('[aria-label="Next year"]'));
    click($('[data-iso="2027-03"]'));
    expect(onChange).toHaveBeenLastCalledWith("2027-03");
  });
});

describe("LookMenu", () => {
  it("drives a store: a nested Select for the look and a Segmented Light | Dim", () => {
    const store = createLookStore({ syncDocument: false, storage: null, defaultTheme: "light" });
    render(<LookMenu store={store} />);
    const button = $(".lu-look-btn")!;
    expect(button.textContent).toContain("Warm paper");
    click(button);
    const dialog = $('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    const radios = [...dialog.querySelectorAll('[role="radio"]')];
    expect(radios.map((r) => r.textContent?.slice(0, r.textContent.length / 2))).toEqual(["Light", "Dim"]);
    click(radios[1]!);
    expect(store.getSnapshot().theme).toBe("dark");

    // The look Select is a child popup: Escape closes it first, then the menu.
    click(dialog.querySelector('[role="combobox"]'));
    expect($('[role="listbox"]')).not.toBeNull();
    key(document.activeElement ?? document.body, "Escape");
    expect($('[role="listbox"]')).toBeNull();
    expect($('[role="dialog"]')).not.toBeNull();
    click(dialog.querySelector('[role="combobox"]'));
    click($$('[role="option"]').find((o) => o.textContent?.includes("Black ink"))!);
    expect(store.getSnapshot().look).toBe("s2-ink");
    key(document.activeElement ?? document.body, "Escape");
    expect($('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("reserves the width of every look's name, so the button never resizes with the look", () => {
    const labels = {
      "s2-paper": "Warm paper",
      "s2-cool": "Cool hairline",
      "s2-ink": "Black ink",
      "s2-air": "Soft air",
      "s2-ice": "Ice",
    };
    render(<LookMenu look="s2-ice" theme="light" setLook={() => {}} setTheme={() => {}} />);
    const reserves = $$(".lu-look-reserve");
    expect(reserves.map((r) => r.textContent)).toEqual(Object.values(labels));
    expect(reserves.every((r) => r.getAttribute("aria-hidden") === "true")).toBe(true);
    expect($(".lu-look-text")?.textContent).toBe("Ice");
    render(<LookMenu look="s2-cool" theme="light" setLook={() => {}} setTheme={() => {}} />);
    expect($(".lu-look-text")?.textContent).toBe("Cool hairline");
    expect($$(".lu-look-reserve").map((r) => r.textContent)).toEqual(Object.values(labels));
  });

  it("works from props without a store and honours labels", () => {
    const setLook = vi.fn();
    render(
      <LookMenu look="s2-air" theme="dark" setLook={setLook} setTheme={() => {}} lookLabels={{ "s2-air": "Air" }} />,
    );
    expect($(".lu-look-btn")?.textContent).toContain("Air");
    expect($(".lu-look-btn")?.getAttribute("aria-label")).toBe("Look: Air, Dim");
  });

  it("a second Escape while the child is closing is used up by it; the next one closes the menu", () => {
    const store = createLookStore({ syncDocument: false, storage: null });
    render(<LookMenu store={store} />);
    const button = $(".lu-look-btn")!;
    click(button);
    const select = $('[role="dialog"] [role="combobox"]')!;
    act(() => select.focus());
    click(select);
    expect($('[role="listbox"]')).not.toBeNull();
    act(() => {
      for (let i = 0; i < 2; i++)
        select.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect($('[role="listbox"]')).toBeNull();
    expect($('[role="dialog"]')).not.toBeNull();
    expect(document.activeElement).toBe(select);
    key(select, "Escape");
    expect($('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("a controlled menu that declines to close stays in the tree, answers again and keeps the focus", async () => {
    const onOpenChange = vi.fn();
    const store = createLookStore({ syncDocument: false, storage: null });
    render(<LookMenu store={store} open onOpenChange={onOpenChange} />);
    const button = $(".lu-look-btn")!;
    const dialog = $('[role="dialog"]')!;
    const radio = dialog.querySelector<HTMLElement>('[role="radio"]')!;
    radio.focus();
    const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 0)));

    key(radio, "Escape");
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect($('[role="dialog"]')).toBe(dialog);
    expect(hasOpenPopupFor(button)).toBe(true);
    expect(isInsidePopupFor(button, radio)).toBe(true);
    // The focus went back with the key press; a task later the menu is known to have stayed, and has it again.
    await settle();
    expect(document.activeElement).toBe(radio);

    // Still the tree's leaf: Escape and an outside press reach it again.
    key(radio, "Escape");
    expect(onOpenChange).toHaveBeenCalledTimes(2);
    await settle();
    press(document.body.appendChild(document.createElement("p")));
    expect(onOpenChange).toHaveBeenCalledTimes(3);
    await settle();
    expect($('[role="dialog"]')).toBe(dialog);
    expect(document.activeElement).toBe(radio);
    expect(hasOpenPopupFor(button)).toBe(true);
    expect(isInsidePopupFor(button, radio)).toBe(true);

    // Once the owner lets it close, it leaves and Escape gives the focus back.
    render(<LookMenu store={store} open={false} onOpenChange={onOpenChange} />);
    expect(hasOpenPopupFor(button)).toBe(false);
  });

  it("names itself only one way: aria-labelledby drops the default aria-label", () => {
    render(
      <>
        <span id="look-label">Look</span>
        <LookMenu aria-labelledby="look-label" look="s2-paper" theme="light" setLook={() => {}} setTheme={() => {}} />
      </>,
    );
    const button = $(".lu-look-btn")!;
    expect(button.getAttribute("aria-labelledby")).toBe("look-label");
    expect(button.hasAttribute("aria-label")).toBe(false);
  });

  it("the icon trigger holds only the icon, the same for every look, with a name and a title", () => {
    const draw = (look: "s2-ice" | "s2-cool", theme: "light" | "dark"): HTMLElement => {
      render(
        <LookMenu
          look={look}
          theme={theme}
          setLook={() => {}}
          setTheme={() => {}}
          trigger="icon"
          title="Look and theme"
        />,
      );
      return $(".lu-look-btn")!;
    };
    const button = draw("s2-ice", "dark");
    expect(button.getAttribute("data-trigger")).toBe("icon");
    expect(button.getAttribute("title")).toBe("Look and theme");
    expect(button.getAttribute("aria-label")).toBe("Look: Ice, Dim");
    expect(button.textContent).toBe("");
    const inside = button.innerHTML;
    expect(draw("s2-cool", "light").innerHTML).toBe(inside);
    expect(button.getAttribute("aria-label")).toBe("Look: Cool hairline, Light");
    click(button);
    expect(button.innerHTML).toBe(inside);
    expect($('[role="dialog"]')).not.toBeNull();
    // The default trigger is as it was.
    render(<LookMenu look="s2-ice" theme="dark" setLook={() => {}} setTheme={() => {}} />);
    expect($(".lu-look-btn")?.hasAttribute("data-trigger")).toBe(false);
    expect($(".lu-look-btn")?.hasAttribute("title")).toBe(false);
  });

  it("a footer sits under the theme switch, inside the dialog's Tab cycle, links included", () => {
    const store = createLookStore({ syncDocument: false, storage: null });
    const draw = (footer?: ReactNode): HTMLElement => {
      render(<LookMenu store={store} open footer={footer} />);
      return $('[role="dialog"]')!;
    };
    expect(draw().querySelector(".lu-look-footer")).toBeNull();
    expect(draw(false).querySelector(".lu-look-footer")).toBeNull();
    expect(draw("").querySelector(".lu-look-footer")).toBeNull();
    expect(draw(0).querySelector(".lu-look-footer")?.textContent).toBe("0");
    const dialog = draw(
      <>
        <input type="checkbox" id="dense" />
        <a href="/looks" id="link">
          All looks
        </a>
      </>,
    );
    expect(dialog.lastElementChild?.className).toBe("lu-look-footer");
    const select = dialog.querySelector<HTMLElement>('[role="combobox"]')!;
    const link = $<HTMLElement>("#link")!;
    link.focus();
    expect(key(link, "Tab").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(select);
    expect(key(select, "Tab", { shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(link);
    // In between the browser moves the focus itself.
    const dense = $<HTMLElement>("#dense")!;
    dense.focus();
    expect(key(dense, "Tab").defaultPrevented).toBe(false);
  });

  it("an outside press closes the menu and its open child together", () => {
    const store = createLookStore({ syncDocument: false, storage: null });
    render(<LookMenu store={store} />);
    click($(".lu-look-btn"));
    click($('[role="dialog"] [role="combobox"]'));
    expect($('[role="listbox"]')).not.toBeNull();
    press(document.body.appendChild(document.createElement("p")));
    expect($('[role="listbox"]')).toBeNull();
    expect($('[role="dialog"]')).toBeNull();
  });
});
