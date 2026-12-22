// @vitest-environment happy-dom
// Bug family 1, the tiling chrome: a collapsed pane off by its borders, a gutter that is not the kit's gap, a natively
// disabled button that swallows the press, a shortcut named wrongly, and theme slots that lose the kit's or the app's class.
import type { MultiSelectionAction, TilingCommandHandle, TilingTheme } from "@n-uf/hypr-tiling";
import {
  clearMultiSelection,
  collapseControl,
  computeTilingConfig,
  createTilingStripTheme,
  createTilingTheme,
  groupActionControl,
  PaneButtons,
  type PaneButtonsProps,
  PaneGrip,
  PickPaneIcon,
  runGroupMultiSelection,
  TILING_STRIP,
  tilingConfigFor,
  tilingInteraction,
  tilingVars,
} from "@n-uf/ledger-ui/chrome/tiling";
import fc from "fast-check";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const px = (min: number, max: number) => fc.double({ min, max, noNaN: true });
const metrics = fc.record({ bw: px(0, 4), ph: px(18, 48), gap: px(0, 24) });
const title = fc.string({ minLength: 1, maxLength: 20 });
const action: fc.Arbitrary<MultiSelectionAction> = fc.constantFrom(
  { kind: "group" },
  { kind: "add-to-group" },
  { kind: "unavailable", reason: "several-groups" },
);

describe("computeTilingConfig", () => {
  it("a collapsed pane is its title bar and two borders; the desktop gutter is the kit's gap", () => {
    fc.assert(
      fc.property(metrics, fc.boolean(), (m, phone) => {
        const config = computeTilingConfig(m, { phone });
        expect(config.collapsedExtentPx).toBe(m.ph + 2 * m.bw);
        expect(config.gapPx).toBeGreaterThanOrEqual(0);
        expect(config.handleSizePx).toBeGreaterThanOrEqual(0);
        if (phone) {
          expect(config).toMatchObject({ gapPx: 2, handleSizePx: 2 });
        } else {
          expect(config.handleSizePx + config.gapPx).toBe(m.gap);
          expect(config.handleSizePx).toBeLessThanOrEqual(4);
        }
        expect(config).toMatchObject({ resizeFloor: "body", collapseBodyMode: "keep-mounted" });
      }),
    );
  });

  it("takes each size from the options, on its own device only", () => {
    fc.assert(
      fc.property(metrics, fc.nat(400), fc.nat(400), fc.nat(400), fc.nat(60), fc.nat(60), (m, a, b, c, d, e) => {
        const options = {
          minPaneSizePx: c,
          phoneMinPaneWidthPx: a,
          phoneMinPaneHeightPx: b,
          desktopMinPanePx: c,
          phoneSpineSizePx: d,
          desktopSpineSizePx: e,
        };
        expect(computeTilingConfig(m, { ...options, phone: true })).toMatchObject({
          minPaneSizePx: c,
          fold: { minPanePx: { width: a, height: b }, spineSizePx: d },
        });
        expect(computeTilingConfig(m, { ...options, phone: false })).toMatchObject({
          minPaneSizePx: c,
          fold: { minPanePx: c, spineSizePx: e },
        });
      }),
    );
    const m = { bw: 1, ph: 26, gap: 8 };
    expect(computeTilingConfig(m, { phone: true }).fold).toEqual({
      minPanePx: { width: 240, height: 180 },
      spineSizePx: 24,
    });
    expect(computeTilingConfig(m, { phone: false }).fold).toEqual({ minPanePx: 180, spineSizePx: 20 });
  });
});

describe("tilingConfigFor", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });
  const host = (style: string): HTMLElement => {
    const el = document.body.appendChild(document.createElement("div"));
    el.setAttribute("style", style);
    return el;
  };

  it("reads the host's tokens, and a border of 0 counts", () => {
    expect(tilingConfigFor(host("--bw: 2px; --ph-h: 24px; --gap: 10px"), { phone: false })).toMatchObject({
      collapsedExtentPx: 28,
      gapPx: 6,
      handleSizePx: 4,
    });
    expect(tilingConfigFor(host("--bw: 0px; --ph-h: 24px; --gap: 0px"), { phone: false })).toMatchObject({
      collapsedExtentPx: 24,
      gapPx: 0,
      handleSizePx: 0,
    });
  });

  it("falls back without a host or without the tokens", () => {
    expect(tilingConfigFor(null, { phone: false })).toMatchObject({ collapsedExtentPx: 28, gapPx: 4 });
    const fallbacks = { phone: false, fallbackBwPx: 3, fallbackPhPx: 20, fallbackGapPx: 5 };
    expect(tilingConfigFor(host(""), fallbacks)).toMatchObject({ collapsedExtentPx: 26, gapPx: 1 });
  });
});

describe("collapseControl", () => {
  it("is marked off only for a collapsed pane that cannot open, and always names the pane", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), title, (collapsed, canRun, name) => {
        const control = collapseControl({ collapsed, canRun, title: name });
        expect(control.ariaDisabled).toBe(collapsed && !canRun);
        expect(control.label).toBe(`${collapsed ? "Show" : "Collapse"} ${name}`);
        expect(control.title).toContain(name);
        expect(Object.keys(control).sort()).toEqual(["ariaDisabled", "label", "title"]);
      }),
    );
  });
});

describe("groupActionControl", () => {
  it("names the shortcut only when it can run", () => {
    fc.assert(
      fc.property(action, title, (a, shortcut) => {
        const control = groupActionControl(a, shortcut)!;
        expect(control.canRun).toBe(a.kind !== "unavailable");
        expect(control.ariaDisabled).toBe(!control.canRun);
        expect(control.title).toBe(control.canRun ? `${control.label} (${shortcut})` : control.label);
        expect(groupActionControl(a, null)?.title).toBe(control.label);
      }),
    );
    expect(groupActionControl(null)).toBeNull();
    expect(groupActionControl({ kind: "group" })?.title).toBe("Group picked panes (Alt+G)");
    expect(groupActionControl({ kind: "add-to-group" })?.title).toBe("Add to group (Alt+G)");
  });
});

describe("runGroupMultiSelection and clearMultiSelection", () => {
  const handleOf = (a: MultiSelectionAction | null, count: number) => {
    const dispatch = vi.fn();
    const entries = Array.from({ length: count }, (_, i) => ({ kind: "pane" as const, id: `p${i}` }));
    const handle = { dispatch, multiSelection: () => ({ entries, action: a }) } as unknown as TilingCommandHandle;
    return { handle, dispatch };
  };

  it("send one command exactly when they report true", () => {
    const host = fc.option(fc.string(), { nil: undefined });
    fc.assert(
      fc.property(fc.option(action, { nil: null }), fc.nat(4), host, (a, count, leaf) => {
        const group = handleOf(a, count);
        const ran = runGroupMultiSelection(group.handle, leaf);
        expect(ran).toBe(a !== null && a.kind !== "unavailable");
        expect(group.dispatch.mock.calls).toEqual(
          ran ? [[leaf ? { kind: "group-multi-selection", host: leaf } : { kind: "group-multi-selection" }]] : [],
        );
        const clear = handleOf(a, count);
        expect(clearMultiSelection(clear.handle)).toBe(count > 0);
        expect(clear.dispatch.mock.calls).toEqual(count > 0 ? [[{ kind: "clear-multi-selection" }]] : []);
      }),
    );
    expect(runGroupMultiSelection(null)).toBe(false);
    expect(clearMultiSelection(null)).toBe(false);
  });
});

describe("createTilingTheme", () => {
  /** Every class string of the theme by its path, the resolvers called without an accent. */
  function slotsOf(theme: TilingTheme): Record<string, string> {
    const out: Record<string, string> = {};
    const walk = (value: unknown, path: string): void => {
      if (typeof value === "string") out[path] = value;
      else if (typeof value === "function") out[path] = value(undefined);
      else for (const [key, inner] of Object.entries(value as object)) walk(inner, path ? `${path}.${key}` : key);
    };
    const { id: _id, label: _label, ...slots } = theme;
    walk(slots, "");
    return out;
  }
  const prefixes = fc.stringMatching(/^[a-z][a-z0-9]{0,5}(-[a-z0-9]{1,4})?$/).filter((p) => !p.startsWith("lu"));

  it("gives every slot the kit's class and the app's, pair by pair, and leaves the drop target bare", () => {
    fc.assert(
      fc.property(prefixes, (prefix) => {
        const plain = slotsOf(createTilingTheme());
        const slots = slotsOf(createTilingTheme({ prefix }));
        expect(Object.keys(slots)).toEqual(Object.keys(plain));
        expect(slots["dragChrome.dropTarget"]).toBe("");
        for (const [path, value] of Object.entries(slots)) {
          if (value === "") continue;
          const classes = value.split(" ");
          const kit = classes.filter((c) => c.startsWith("lu-t-")).map((c) => c.slice(5));
          const own = classes.filter((c) => c.startsWith(`${prefix}-`)).map((c) => c.slice(prefix.length + 1));
          expect(kit.length, path).toBeGreaterThan(0);
          expect(own, path).toEqual(kit);
          expect(classes[0], path).toMatch(/^lu-t-/);
          expect(value, path).not.toMatch(/\s\s|undefined|^\s|\s$/);
        }
      }),
    );
    const empty = Object.entries(slotsOf(createTilingTheme())).filter(([, value]) => value === "");
    expect(empty.map(([path]) => path).sort()).toEqual([
      "dragChrome.dropTarget",
      "resolveAccentText",
      "resolvePaneAccentSurface",
    ]);
  });

  it("keeps the pane surface on a spine, and takes the app's title and drop target classes", () => {
    expect(createTilingTheme().fold?.spine).toBe("lu-t-surf lu-t-spine");
    const theme = createTilingTheme({
      id: "x",
      label: "X",
      prefix: "s2-t",
      titleTextClass: "lbl",
      dropTargetClass: "on",
    });
    expect(theme).toMatchObject({ id: "x", label: "X", fold: { spine: "lu-t-surf lu-t-spine s2-t-surf s2-t-spine" } });
    expect(theme.dragChrome).toMatchObject({ liftedPane: "lu-t-lifted s2-t-lifted", dropTarget: "on" });
    expect(theme.topBar.titleText.split(" ")).toEqual(expect.arrayContaining(["lu-lbl", "lbl"]));
  });
});

describe("the strip, the variables and the interaction", () => {
  it("draw on tokens, and an override changes its own field only", () => {
    for (const [key, value] of Object.entries(TILING_STRIP)) {
      expect(value, key).toMatch(/^(var\(--[\w-]+\)|transparent|0|\d+px)$/);
    }
    expect(createTilingStripTheme()).toEqual(TILING_STRIP);
    expect(createTilingStripTheme({ fontSize: "9px" })).toEqual({ ...TILING_STRIP, fontSize: "9px" });
    expect(tilingVars()).toEqual({ "--hpt-swap-color": "var(--ink2)" });
    expect(tilingVars({ swapColor: "red", swipeChipColor: "blue" })).toEqual({
      "--hpt-swap-color": "red",
      "--hpt-swipe-chip-color": "blue",
    });
  });

  it("group on a desktop only, never by a drop, and overrides merge into a capability", () => {
    for (const phone of [true, false]) {
      expect(tilingInteraction(phone)).toMatchObject({
        paneSwitching: { multiSelectGrouping: !phone },
        grouping: { enable: !phone, groupOnDrop: false, groupTabStrip: { height: 28, theme: TILING_STRIP } },
        maximize: { enable: true },
      });
    }
    const theme = createTilingStripTheme({ gap: "4px" });
    const own = tilingInteraction(false, {
      grouping: { groupTabStrip: { theme } },
      maximize: { enable: false },
      rearrange: false,
    });
    expect(own).toMatchObject({
      rearrange: false,
      maximize: { enable: false, keepGroupTabStrip: true },
      grouping: { enable: true, groupOnDrop: false, groupTabStrip: { height: 28, theme } },
    });
    expect(tilingInteraction(false, { grouping: false }).grouping).toBe(false);
  });
});

describe("PaneButtons", () => {
  let container: HTMLElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
  });

  function show(patch: Partial<PaneButtonsProps> = {}) {
    const calls = { collapse: vi.fn(), maximize: vi.fn(), pick: vi.fn(), group: vi.fn() };
    act(() =>
      root.render(
        <PaneButtons
          title="Ledger"
          collapsed={false}
          maximized={false}
          onToggleCollapse={calls.collapse}
          onToggleMaximize={calls.maximize}
          onTogglePick={calls.pick}
          onGroup={calls.group}
          {...patch}
        />,
      ),
    );
    const buttons = [...container.querySelectorAll("button")];
    const named = (label: string) => buttons.find((b) => b.getAttribute("aria-label") === label)!;
    return { calls, buttons, named, labels: buttons.map((b) => b.getAttribute("aria-label")) };
  }
  const press = (button: HTMLElement) => act(() => button.click());

  it("says every state in ARIA, always spelled out, and never uses a native disabled", () => {
    fc.assert(
      fc.property(
        fc.record({ collapsed: fc.boolean(), canExpand: fc.boolean(), maximized: fc.boolean() }),
        fc.option(fc.boolean(), { nil: undefined }),
        fc.option(action, { nil: null }),
        (state, picked, groupAction) => {
          const { buttons, named, labels } = show({ ...state, picked, groupAction });
          expect(buttons.every((b) => !b.disabled && b.type === "button")).toBe(true);
          expect(buttons.every((b) => b.className.split(" ")[0] === "lu-t-btn")).toBe(true);
          const pick = named(picked ? "Unpick Ledger" : "Pick Ledger for grouping");
          expect(pick.getAttribute("aria-pressed")).toBe(String(Boolean(picked)));
          const fold = named(state.collapsed ? "Show Ledger" : "Collapse Ledger");
          expect(fold.getAttribute("aria-expanded")).toBe(String(!state.collapsed));
          expect(fold.getAttribute("aria-disabled")).toBe(state.collapsed && !state.canExpand ? "true" : null);
          expect(named("Maximize Ledger").getAttribute("aria-pressed")).toBe(String(state.maximized));
          expect(labels).toHaveLength(picked && groupAction ? 4 : 3);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("a press on a pane that cannot open still reaches the renderer; one on an unavailable group does not", () => {
    const { calls, named } = show({
      collapsed: true,
      canExpand: false,
      picked: true,
      groupAction: { kind: "unavailable", reason: "several-groups" },
    });
    press(named("Show Ledger"));
    press(named("Pick one group at most"));
    press(named("Maximize Ledger"));
    press(named("Unpick Ledger"));
    expect(calls.collapse).toHaveBeenCalledTimes(1);
    expect(calls.group).not.toHaveBeenCalled();
    expect(calls.maximize).toHaveBeenCalledTimes(1);
    expect(calls.pick).toHaveBeenCalledTimes(1);
    const live = show({ picked: true, groupAction: { kind: "group" }, groupShortcut: "Ctrl+G" });
    expect(live.named("Group picked panes").title).toBe("Group picked panes (Ctrl+G)");
    press(live.named("Group picked panes"));
    expect(live.calls.group).toHaveBeenCalledTimes(1);
  });

  it("hands the app's props to the collapse button without giving up its state", () => {
    const onClick = vi.fn();
    const { calls, named } = show({
      prefix: "gr-t",
      collapseButtonProps: { "data-gr-blast-toggle": "", className: "mine", disabled: true, onClick, title: "no" },
    });
    const fold = named("Collapse Ledger");
    expect(fold.hasAttribute("data-gr-blast-toggle")).toBe(true);
    expect(fold.className).toBe("lu-t-btn gr-t-btn mine");
    expect(fold.disabled).toBe(false);
    expect(fold.title).toBe("Collapse Ledger to its head");
    press(fold);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(calls.collapse).toHaveBeenCalledTimes(1);
    expect(named("Pick Ledger for grouping").className).toBe("lu-t-btn lu-t-btn-pick gr-t-btn gr-t-btn-pick");
    expect(container.firstElementChild?.className).toBe("lu-t-btns gr-t-btns");
  });

  it("leaves out what the pane does not have, and speaks of the group for a grouped pane", () => {
    expect(show({ canCollapse: false, onTogglePick: undefined }).labels).toEqual(["Maximize Ledger"]);
    expect(show({ grouped: true }).labels).toContain("Pick group for grouping");
    expect(show({ grouped: true, picked: true }).labels).toContain("Unpick group");
  });

  it("the grip and the icons are decoration", () => {
    const grip = renderToStaticMarkup(<PaneGrip className="gr-t-grip" title="Drag to move" />);
    expect(grip).toMatch(/^<span class="lu-t-grip gr-t-grip" title="Drag to move"><svg [^>]*aria-hidden="true"/);
    expect(grip.match(/<circle/g)).toHaveLength(6);
    expect(renderToStaticMarkup(<PickPaneIcon />)).toContain('fill="none"></path><path d="M10');
    expect(renderToStaticMarkup(<PickPaneIcon picked />)).toContain('stroke="var(--tint)"');
  });
});
