// Packs @n-uf/ledger-ui, installs the tarball in two empty projects outside this repository, and imports and type-checks
// it there. Linked checkouts run the TypeScript source; this is the check that the published files work without it.
//
//   A  without @n-uf/hypr-tiling: every layer and stylesheet but the tiling ones, for an app that has no panes
//   B  with it: the same again, and ./chrome/tiling with ./tiling.css
//   C  the package alone, with no React and no types of the DOM: ./patterns/math in plain Node, as a server uses it
//
// Usage: node scripts/pack-smoke.mjs

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const NAME = "@n-uf/ledger-ui";

/** What ./patterns/math exports, and ./patterns again beside its components. */
const MATH = [
  "bandAnchorRect",
  "barPath",
  "clamp",
  "clamp01",
  "columnBandLayout",
  "commonShares",
  "hitIndexAtX",
  "insideShare",
  "linearScale",
  "monotonePath",
  "niceScale",
  "pointAnchorRect",
  "positiveBarHeights",
  "pt",
  "resolveMeterSegments",
  "scrubIndex",
  "semanticKeys",
  "seriesPeak",
  "share",
  "spreadLabels",
  "stackedColumnHeights",
  "thresholdLines",
  "thresholdMarks",
  "toggleLegendSeries",
  "unionShares",
];

/** Every runtime export, by subpath. A name added to or dropped from the public API changes this list. */
const EXPECTED = {
  "./dates": [
    "MONTHS_SHORT",
    "currentMonthLocal",
    "currentMonthUtc",
    "formatIsoMonth",
    "isValidIsoDate",
    "isValidIsoMonth",
    "monthGrid",
    "monthLabel",
    "shiftIsoDate",
    "shiftMonth",
    "splitIsoDate",
    "splitIsoMonth",
    "todayIsoLocal",
    "todayIsoUtc",
  ],
  "./foundations": [
    "LOOK_IDS",
    "LOOK_PROFILE_IDS",
    "LookProvider",
    "PHONE_MAX_WIDTH_PX",
    "THEME_IDS",
    "announce",
    "applyInitialLook",
    "clearAnnouncement",
    "createLookStore",
    "getLookBootScript",
    "isLookId",
    "isLookProfileId",
    "isPlainLeftClick",
    "isThemeId",
    "linkClick",
    "useLook",
    "useMediaQuery",
    "usePhone",
  ],
  "./controls": [
    "COPY_FLASH_MS",
    "Checkbox",
    "CopyButton",
    "DEFAULT_TOOLTIP_TIMING",
    "DateInput",
    "Drawer",
    "FlashLabel",
    "LookMenu",
    "Modal",
    "MonthInput",
    "Popover",
    "Segmented",
    "Select",
    "Tooltip",
    "TooltipBreakdown",
    "VIEWPORT_MARGIN",
    "classifyPickerDraft",
    "copyTextToClipboard",
    "createTooltipGroup",
    "findTypeaheadOptionIndex",
    "hasOpenPopupFor",
    "hasOpenTooltipFor",
    "isInsidePopupFor",
    "isRectClipped",
    "nextEnabledOptionIndex",
    "nextSegmentedIndex",
    "placePopupRect",
    "placeTooltipRect",
    "resolveDateGridFocus",
    "resolveDeepestTrigger",
    "resolveMonthGridFocus",
    "resolvePopupEscape",
    "resolvePopupOutsidePointer",
    "shouldIgnoreOutsidePointer",
    "stepPickerDraft",
    "syncDateFocusToMonth",
    "syncMonthFocusToYear",
    "tooltipAnchorOf",
    "tooltipGroupDeadline",
    "tooltipGroupReducer",
    "useCopyFlash",
    "usePopup",
    "useTooltip",
  ],
  "./chrome": ["ENV_BADGE_TONES", "EnvBadge"],
  "./blocks": [
    "ResetColumnsButton",
    "ResizeGrip",
    "SortGlyph",
    "TableStoreProvider",
    "chooseColumns",
    "createTableStore",
    "droppedClasses",
    "effectiveNeedsOf",
    "measureGridColLeast",
    "nextTableSort",
    "resolveTableFit",
    "sanitizeTableState",
    "sortDirectionSign",
    "sortHeadProps",
    "sortIndicator",
    "useGridColMetrics",
    "useHeadWidths",
    "useTableControls",
    "useTableFit",
  ],
  "./patterns/math": MATH,
  "./patterns": [
    ...MATH,
    "KpiCard",
    "KpiGrid",
    "MeterGroup",
    "MeterRow",
    "SeriesLegend",
    "SeriesSwatch",
    "SparkBars",
    "StackedBar",
    "ZonedMeter",
    "useChartScrub",
    "useElementWidth",
  ],
};

/** What needs the optional peer, on top of EXPECTED: imported in fixture B only. */
const EXPECTED_TILING = {
  "./chrome/tiling": [
    "PaneActionIcon",
    "PaneButtons",
    "PaneGrip",
    "PickPaneIcon",
    "TILING_STRIP",
    "clearMultiSelection",
    "collapseControl",
    "computeTilingConfig",
    "createTilingStripTheme",
    "createTilingTheme",
    "groupActionControl",
    "runGroupMultiSelection",
    "tilingConfigFor",
    "tilingInteraction",
    "tilingVars",
  ],
};

/** The stylesheets, each exported flat and shipped from dist/styles. */
const STYLESHEETS = [
  "./tokens.css",
  "./surfaces.css",
  "./controls.css",
  "./styles.css",
  "./chrome.css",
  "./blocks.css",
  "./patterns.css",
];
const TILING_STYLESHEET = "./tiling.css";
/** The optional peer. Only dist/chrome/tiling may name it, and fixture A does not have it. */
const TILING = "@n-uf/hypr-tiling";
/** Required peer of @n-uf/hypr-tiling; fixture A stays strictly without it, fixture B installs it beside tiling. */
const MOTION = "@n-uf/motion";
const LAYER_LINE =
  "@layer ledger.tokens, ledger.profiles, ledger.surfaces, ledger.controls, ledger.chrome, ledger.blocks, ledger.patterns;";

const CONSUMER_MJS = `
import assert from "node:assert/strict";
const expected = ${JSON.stringify(EXPECTED)};
for (const [subpath, names] of Object.entries(expected)) {
  const module = await import("${NAME}" + subpath.slice(1));
  assert.deepEqual(Object.keys(module).sort(), [...names].sort(), subpath);
}
const { shiftIsoDate, monthGrid } = await import("${NAME}/dates");
assert.equal(shiftIsoDate("2026-12-31", 1), "2027-01-01");
assert.equal(monthGrid(2026, 2).length, 42);
const { createLookStore } = await import("${NAME}/foundations");
const store = createLookStore({ lookKey: "smoke-look" });
store.setLook("s2-ink");
assert.deepEqual(store.getSnapshot(), { look: "s2-ink", theme: "light", profile: "compact" });
await assert.rejects(import("${NAME}"), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
const controls = await import("${NAME}/controls");
assert.equal(controls.resolvePopupEscape([{ id: "a", parentId: null, state: "open" }, { id: "b", parentId: "a", state: "open" }]), "b");
assert.equal(controls.syncDateFocusToMonth("2026-01-31", 2026, 2), "2026-02-28");
assert.deepEqual(controls.classifyPickerDraft("2026-13", { value: "", valid: () => false }), { text: "2026-13", valid: false, dirty: true });
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
assert.deepEqual(controls.DEFAULT_TOOLTIP_TIMING, { openDelayMs: 350, closeGraceMs: 120, warmWindowMs: 300 });
assert.deepEqual(controls.createTooltipGroup({ openDelayMs: 0 }).config, { openDelayMs: 0, closeGraceMs: 120, warmWindowMs: 300 });
assert.equal(controls.placeTooltipRect({ x: 50, y: 10, width: 0, height: 0 }, { width: 20, height: 20 }, { width: 100, height: 100 }).side, "bottom");
// A closed tooltip is its child and nothing else, on a server too.
assert.equal(
  renderToStaticMarkup(createElement(controls.Tooltip, { content: "Text" }, createElement("button", { type: "button" }, "Go"))),
  '<button type="button">Go</button>',
);
assert.match(
  renderToStaticMarkup(createElement(controls.TooltipBreakdown, { heading: "Day", rows: [{ swatch: "red", label: "A", value: "1", tone: "warn" }], note: "Note" })),
  /lu-tip-head.*lu-tip-row-warn.*lu-tip-swatch.*lu-tip-value.*lu-tip-note/,
);
const segmented = { value: "7", onChange() {}, options: [{ value: "7", label: "7d", "aria-label": "Week", optionProps: { "data-range": 7, className: "x" } }] };
assert.match(renderToStaticMarkup(createElement(controls.Segmented, segmented)), /data-range="7".*class="lu-seg-opt x".*aria-label="Week"/);
assert.match(
  renderToStaticMarkup(createElement(controls.LookMenu, { look: "s2-ice", theme: "light", trigger: "icon", title: "Look", footer: "More" })),
  /data-trigger="icon" title="Look"/,
);
// The overlays: a body portal is nothing on a server, a drawer in its row is there from the start.
const overlay = { open: true, onClose() {}, "aria-label": "Details" };
assert.equal(renderToStaticMarkup(createElement(controls.Modal, overlay, "Body")), "");
assert.equal(renderToStaticMarkup(createElement(controls.Popover, overlay, "Body")), "");
assert.equal(renderToStaticMarkup(createElement(controls.Drawer, overlay, "Body")), "");
assert.match(
  renderToStaticMarkup(createElement(controls.Drawer, { ...overlay, mode: "inline" }, "Body")),
  /role="complementary".*data-side="right" data-mode="inline".*aria-label="Details".*Body/,
);
assert.equal(controls.COPY_FLASH_MS, 1500);
assert.equal(await controls.copyTextToClipboard("x"), false);
assert.match(
  renderToStaticMarkup(createElement(controls.CopyButton, { text: "x", icon: "i" })),
  /lu-btn lu-copy.*lu-copy-icon.*lu-flash-label">Copy<.*lu-flash-copied" aria-hidden="true">✓ Copied</,
);
// An app's data-* props reach the element, and the kit's own win.
assert.match(
  renderToStaticMarkup(createElement(controls.CopyButton, { text: "x", "data-testid": "copy", "data-size": "mine" })),
  /data-testid="copy" data-size="md"/,
);
assert.match(
  renderToStaticMarkup(createElement(controls.Drawer, { ...overlay, mode: "inline", "data-testid": "drawer", "data-mode": "mine" }, "Body")),
  /data-testid="drawer" data-mode="inline"/,
);
assert.match(renderToStaticMarkup(createElement(controls.FlashLabel, { label: "A", copied: true })), /data-copied=""/);
const area = { x: 0, y: 0, width: 100, height: 100 };
assert.equal(controls.isRectClipped({ x: 90, y: 0, width: 20, height: 20 }, [area]), false);
assert.equal(controls.isRectClipped({ x: 100, y: 0, width: 20, height: 20 }, [area]), true);
const press = { openedAt: 0, openedEventTimeStamp: 0, openingPointerId: 1, eventTimeStamp: 5, now: 5, eventPointerId: 1, openGraceMs: 700, anchorRect: area };
assert.equal(controls.shouldIgnoreOutsidePointer({ ...press, clientPoint: { x: 110, y: 50 } }), true);
assert.equal(controls.shouldIgnoreOutsidePointer({ ...press, clientPoint: { x: 120, y: 50 } }), false);
assert.equal(controls.placePopupRect({ x: 40, y: 50, width: 20, height: 10 }, { width: 10, height: 10 }, area, "center", { preferSide: "top", offset: 0 }).x, 45);
const foundations = await import("${NAME}/foundations");
assert.equal(foundations.PHONE_MAX_WIDTH_PX, 760);
foundations.announce("nobody hears this");
foundations.clearAnnouncement();
const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
assert.deepEqual([foundations.isPlainLeftClick(plain), foundations.isPlainLeftClick({ ...plain, metaKey: true })], [true, false]);
const Phone = () => String(foundations.usePhone(undefined, true)) + foundations.useMediaQuery("(hover: hover)");
assert.equal(renderToStaticMarkup(createElement(Phone)), "truefalse");
const { EnvBadge } = await import("${NAME}/chrome");
assert.equal(
  renderToStaticMarkup(createElement(EnvBadge, { tone: "live" })),
  '<span class="lu-env-badge" data-tone="live">LIVE</span>',
);
const blocks = await import("${NAME}/blocks");
assert.deepEqual(blocks.chooseColumns(200, { a: 50, b: 60 }, ["b"], ["a"], 100).shown, ["a"]);
const tables = blocks.createTableStore();
tables.commitWidth("t", "a", 200);
assert.equal(tables.getSnapshot("t").widths.a, 200);
assert.match(renderToStaticMarkup(createElement(blocks.ResetColumnsButton, { store: tables, tableId: "t" })), /lu-tbl-reset-slot/);
const ref = { current: null };
const Widths = () => JSON.stringify([blocks.useHeadWidths(ref, ref, ["a"]), blocks.useGridColMetrics(ref, ref, [{ key: "a", cssVar: "--a" }], "[r]")]);
assert.equal(renderToStaticMarkup(createElement(Widths)).replaceAll("&quot;", '"'), '[{},{"current":{},"least":{}}]');
// The patterns: a server's HTML holds no style, so a page under a strict content security policy shows it as it is.
const patterns = await import("${NAME}/patterns");
const math = await import("${NAME}/patterns/math");
assert.equal(patterns.monotonePath, math.monotonePath);
const named = { "aria-label": "Spend" };
const parts = [{ id: "a", value: 3, pattern: "hatch" }, { id: "b", value: 1, tone: "warn" }];
const h = createElement;
const drawn = renderToStaticMarkup(
  h(patterns.KpiGrid, null, h(patterns.KpiCard, {
    label: "Spend",
    value: "$4",
    visual: h(patterns.StackedBar, { segments: parts, ...named }),
    children: h(patterns.MeterGroup, null, h(patterns.MeterRow, {
      label: "Cap",
      meter: h(patterns.ZonedMeter, { segments: [{ id: "a", x1: 0.5 }], marks: [{ id: "warn", at: 0.8 }], ...named }),
      action: h("button", { type: "button" }, "Raise"),
    })),
  })),
) + renderToStaticMarkup(h(patterns.SparkBars, { buckets: [{ id: "1", value: 1 }, { id: "2", segments: parts }], renderTooltip: String, ...named }))
  + renderToStaticMarkup(h(patterns.SeriesLegend, { items: [{ id: "a", label: "A", swatchKind: "stripe" }], onHiddenChange() {}, ...named }));
assert.doesNotMatch(drawn, /\\sstyle=|<style/);
assert.match(drawn, /lu-kpi-label.*lu-bar.*<pattern id="lu-[A-Za-z0-9_-]+".*lu-meter-row.*lu-mark-halo.*Raise.*role="application".*aria-pressed="true"/);
const { readFileSync } = await import("node:fs");
const { fileURLToPath } = await import("node:url");
for (const sheet of ${JSON.stringify(STYLESHEETS)}) {
  const file = fileURLToPath(import.meta.resolve("${NAME}" + sheet.slice(1)));
  assert.match(file, /dist\\/styles\\/[a-z]+\\.css$/, sheet);
  assert.equal(readFileSync(file, "utf8").split("\\n")[0], ${JSON.stringify(LAYER_LINE)}, sheet);
}
`;

/** Fixture C: no DOM, no React to be found, and the geometry is right to the digit. */
const CONSUMER_C_MJS = `
import assert from "node:assert/strict";
import * as math from "${NAME}/patterns/math";
for (const name of ["window", "document", "HTMLElement"]) assert.equal(name in globalThis, false, name);
await assert.rejects(import("react"), { code: "ERR_MODULE_NOT_FOUND" });
await assert.rejects(import("${NAME}/patterns"), { code: "ERR_MODULE_NOT_FOUND" });
assert.deepEqual(Object.keys(math).sort(), ${JSON.stringify(MATH)}.sort());
// The first coordinate is "0.0" and never "-0.0".
assert.equal(math.pt(-0, 0).split(",")[0], "0.0");
assert.equal(math.pt(-0, 0), "0.0,0.0");
assert.equal(math.pt(-0.04, 12.34), "0.0,12.3");
assert.equal(math.monotonePath([]), "");
assert.equal(math.monotonePath([[0, 0], [30, 30]]), "M0.0,0.0C10.0,10.0 20.0,20.0 30.0,30.0");
// Flat at a peak, and a point that is no number is left out.
const path = math.monotonePath([[0, 0], [30, 30], [40, NaN], [60, 0]]);
assert.equal(path.split("C")[2], "40.0,30.0 50.0,10.0 60.0,0.0");
assert.doesNotMatch(path, /NaN|Infinity|-0\\.0/);
assert.deepEqual(math.niceScale(87, 5), { max: 100, step: 20, ticks: [0, 20, 40, 60, 80, 100] });
assert.deepEqual(math.niceScale(NaN), { max: 10, step: 2, ticks: [0, 2, 4, 6, 8, 10] });
assert.deepEqual(math.thresholdMarks([0, 0.5, 0.75, 1, NaN], 200), [{ share: 0.5, at: 100 }, { share: 0.75, at: 150 }]);
const [tall, tiny, none] = math.stackedColumnHeights([[30, 10], [0.001, 0], [0, -5]], 40, 40);
assert.deepEqual(tall, { height: 40, segments: [30, 10] });
assert.deepEqual(tiny, { height: 2, segments: [2, 0] });
assert.deepEqual(none, { height: 0, segments: [0, 0] });
// A gap of float noise closes, the ends of the run are round, and a repeated id gets a key of its own.
const fills = math.resolveMeterSegments("fill", [{ id: "a", x1: 0.3 }, { id: "a", x0: 0.30005, x1: 0.6 }, { id: "b", x0: 0.8, x1: 0.9 }]);
assert.deepEqual(fills.map(({ key, x0, x1, edge }) => [key, x0, x1, edge]), [
  ["fill-a", 0, 0.3, "start"],
  ["fill-a-1", 0.3, 0.6, "end"],
  ["fill-b", 0.8, 0.9, "only"],
]);
assert.deepEqual(math.scrubIndex("ArrowRight", null, 30), { action: "move", index: 0 });
assert.deepEqual(math.scrubIndex("PageDown", 28, 30), { action: "move", index: 29 });
assert.deepEqual(math.scrubIndex("Escape", 3, 30), { action: "clear" });
assert.equal(math.scrubIndex("Tab", 3, 30), null);
`;

const CONSUMER_C_TS = `
import { type FillEdge, monotonePath, type NiceScale, niceScale, resolveMeterSegments, type ScrubResult, scrubIndex, type StackedColumnAlloc, stackedColumnHeights, type ThresholdMark, thresholdMarks } from "${NAME}/patterns/math";
export const path: string = monotonePath([[0, 1], [2, 3]]);
export const scale: NiceScale = niceScale(80);
export const marks: readonly ThresholdMark[] = thresholdMarks([0.8], 100);
export const columns: StackedColumnAlloc[] = stackedColumnHeights([[1, 2]], 3, 40, { minBarPx: 1 });
const [fill] = resolveMeterSegments("fill", [{ id: "a", x1: 0.5, tone: "warn" as const }]);
export const edge: FillEdge | undefined = fill?.edge;
export const tone: "warn" | undefined = fill?.tone;
export const step: ScrubResult = scrubIndex("End", null, 3);
// @ts-expect-error amounts are numbers: a decimal string is converted by its owner
niceScale("80");
`;

/** Fixture A: the tiling package really is missing, and only ./chrome/tiling minds. */
const CONSUMER_A_MJS = `${CONSUMER_MJS}
await assert.rejects(import("${TILING}"), { code: "ERR_MODULE_NOT_FOUND" });
await assert.rejects(import("${MOTION}"), { code: "ERR_MODULE_NOT_FOUND" });
await assert.rejects(import("${NAME}/chrome/tiling"), { code: "ERR_MODULE_NOT_FOUND" });
`;

const CONSUMER_B_MJS = `${CONSUMER_MJS}
const tiling = await import("${NAME}/chrome/tiling");
assert.deepEqual(Object.keys(tiling).sort(), ${JSON.stringify(EXPECTED_TILING["./chrome/tiling"])}.sort());
assert.equal(tiling.createTilingTheme({ prefix: "app-t" }).dragChrome.liftedPane, "lu-t-lifted app-t-lifted");
assert.equal(tiling.computeTilingConfig({ bw: 1, ph: 26, gap: 8 }, { phone: false }).collapsedExtentPx, 28);
const noop = () => {};
assert.match(
  renderToStaticMarkup(
    createElement(tiling.PaneButtons, { title: "Ledger", collapsed: true, maximized: false, onToggleCollapse: noop, onToggleMaximize: noop }),
  ),
  /class="lu-t-btns".*aria-expanded="false".*aria-label="Show Ledger"/,
);
const tilingSheet = readFileSync(fileURLToPath(import.meta.resolve("${NAME}/tiling.css")), "utf8");
assert.equal(tilingSheet.split("\\n")[0], ${JSON.stringify(LAYER_LINE)});
assert.match(tilingSheet, /\\.lu-t-lifted \\{\\s*filter: drop-shadow\\(/);
`;

const CONSUMER_TS = `
import { type MonthGridCell, monthGrid, splitIsoDate } from "${NAME}/dates";
import { createLookStore, type LookState, type LookStore, useLook } from "${NAME}/foundations";
export const cells: readonly MonthGridCell[] = monthGrid(2026, 2);
export const year: number | undefined = splitIsoDate("2026-02-01")?.year;
export const store: LookStore = createLookStore({ defaultTheme: "light", profile: "expressive" });
export const state: LookState = store.getSnapshot();
export const use: () => LookState = () => useLook(store);
// @ts-expect-error a look that does not exist: fails to compile only if the types really resolved
store.setLook("s2-none");
import { type SelectOption, type SelectProps, Select, placePopupRect, type PopupPlacement } from "${NAME}/controls";
export const options: readonly SelectOption<"a" | "b">[] = [{ value: "a", label: "A" }];
export const props: SelectProps<"a" | "b"> = { value: "a", options, onChange: () => {} };
export const select: typeof Select = Select;
export const placed: PopupPlacement = placePopupRect({ x: 0, y: 0, width: 10, height: 10 }, { width: 5, height: 5 }, { width: 100, height: 100 });
import type { DateInputProps, PickerDraftState } from "${NAME}/controls";
export const onDraftChange: DateInputProps["onDraftChange"] = (draft: PickerDraftState) => void draft.valid;
import {
  createTooltipGroup,
  type LookMenuProps,
  placeTooltipRect,
  type SegmentedOption,
  Tooltip,
  type TooltipBreakdownRow,
  type TooltipGroupHandle,
  type TooltipGroupState,
  type TooltipPlacement,
  type TooltipProps,
  tooltipGroupReducer,
  type UseTooltipResult,
  useTooltip,
} from "${NAME}/controls";
export const range: SegmentedOption = { value: "7", label: "7d", "aria-label": "Week", optionProps: { "data-range": 7 } };
export const lookMenu: LookMenuProps = { trigger: "icon", title: "Look", footer: "More" };
export const tooltip: TooltipProps = { content: "Text", side: "left", align: "end", offset: 14, maxWidth: 200, anchorRect: { x: 0, y: 0, width: 0, height: 0 } };
export const TooltipOf: typeof Tooltip = Tooltip;
export const rows: readonly TooltipBreakdownRow[] = [{ swatch: { background: "red", borderColor: "blue" }, label: "A", tone: "danger" }];
export const group: TooltipGroupHandle = createTooltipGroup({ openDelayMs: 100 });
export const next: TooltipGroupState = tooltipGroupReducer({ phase: "idle" }, { type: "focus", id: "a", t: 0 });
export const spot: TooltipPlacement = placeTooltipRect({ x: 0, y: 0, width: 0, height: 0 }, { width: 5, height: 5 }, { width: 100, height: 100 });
export const useTip = (): UseTooltipResult => useTooltip({ group, side: "bottom" });
// @ts-expect-error a tone that does not exist
export const noRow: TooltipBreakdownRow = { label: "A", tone: "loud" };
// @ts-expect-error the kit's own prop
export const noOption: SegmentedOption = { value: "a", label: "A", optionProps: { role: "tab" } };
import {
  CopyButton,
  type CopyButtonProps,
  copyTextToClipboard,
  Drawer,
  type DrawerMode,
  type DrawerProps,
  type DrawerSide,
  FlashLabel,
  type FlashLabelProps,
  isRectClipped,
  Modal,
  type ModalProps,
  type ModalSize,
  Popover,
  type PopoverProps,
  type PopupAlign,
  type PopupRect,
  shouldIgnoreOutsidePointer,
  type UseCopyFlashOptions,
  type UseCopyFlashResult,
  type UsePopupOptions,
  type UsePopupResult,
  useCopyFlash,
} from "${NAME}/controls";
const anchorRef: { current: HTMLButtonElement | null } = { current: null };
const onClose = () => {};
export const popupOptions: UsePopupOptions = { open: true, onClose, popupRef: { current: null }, getAnchorRect: (): PopupRect | null => null, preferSide: "top", offset: { x: 1 }, openGraceMs: 700, outsideIgnore: (target: Node) => target.isConnected, remeasureEvent: ["a", "b"] };
export const isPlaced = (popup: UsePopupResult): boolean => popup.placed;
export const centered: PopupAlign = "center";
export const popover: PopoverProps = { open: true, onClose, anchorRef, align: centered, autoFocus: anchorRef, focusKey: 1, role: "menu", id: "menu", portalContainer: (anchor: HTMLElement) => anchor.parentElement, remeasureEvent: "a", "data-testid": "menu", children: "x" };
export const size: ModalSize = "xl";
export const modal: ModalProps = { open: true, onClose, size, busy: true, initialFocusRef: anchorRef, "aria-label": "Run", "data-testid": "run", children: "x" };
export const side: DrawerSide = "left";
export const mode: DrawerMode = "inline";
export const drawer: DrawerProps = { open: true, onClose, side, mode, portal: false, modal: false, "data-testid": "details", children: "x" };
export const overlays: [typeof Popover, typeof Modal, typeof Drawer] = [Popover, Modal, Drawer];
export const copyButton: CopyButtonProps = { text: () => "x", icon: "i", onCopy: (ok: boolean) => void ok, ref: anchorRef, "data-testid": "copy", "data-row": 7 };
export const flashLabel: FlashLabelProps = { label: "Copy", copied: false, align: "start" };
export const copying: [typeof CopyButton, typeof FlashLabel] = [CopyButton, FlashLabel];
export const copyOptions: UseCopyFlashOptions = { writeText: async () => {}, announce: (message: string) => void message };
export const useFlash = (): UseCopyFlashResult => useCopyFlash(copyOptions);
export const wrote: Promise<boolean> = copyTextToClipboard("x");
export const clipped: boolean = isRectClipped({ x: 0, y: 0, width: 1, height: 1 }, []);
export const ignored: (input: Parameters<typeof shouldIgnoreOutsidePointer>[0]) => boolean = shouldIgnoreOutsidePointer;
// @ts-expect-error a size that does not exist
export const noSize: ModalSize = "huge";
// @ts-expect-error a modal has to be told how it closes
export const noModal: ModalProps = { open: true, children: "x" };
// @ts-expect-error only data-* props pass through
export const noTitle: ModalProps = { open: true, onClose, title: "x", children: "x" };
import { type AnnounceOptions, announce, linkClick, PHONE_MAX_WIDTH_PX, useMediaQuery, usePhone } from "${NAME}/foundations";
export const phoneWidth: 760 = PHONE_MAX_WIDTH_PX;
export const spoken: AnnounceOptions = { politeness: "assertive", clearAfterMs: 500 };
export const say = (): void => announce("Saved", spoken);
export const onLink = linkClick((href: string) => void href);
export const useNarrow = (): boolean => usePhone() || useMediaQuery("(max-width: 1320px)");
import { type ColWidths, type GridColMetrics, type GridColMetricSpec, useGridColMetrics, useHeadWidths } from "${NAME}/blocks";
const cols: readonly GridColMetricSpec<"a" | "b">[] = [{ key: "a", cssVar: "--a" }, { key: "b", minWidth: 60 }];
export const useDrawn = (): ColWidths<"a" | "b"> => useHeadWidths(anchorRef, anchorRef, ["a", "b"], { measureKey: 3 });
export const useMetrics = (): GridColMetrics<"a" | "b"> => useGridColMetrics(anchorRef, anchorRef, cols, "[data-row]", [1, "x"], { remeasureEvent: ["a", "b"] });
import { EnvBadge, type EnvBadgeProps, type EnvBadgeTone } from "${NAME}/chrome";
export const tone: EnvBadgeTone = "preview";
export const badge: EnvBadgeProps = { tone, title: "Sample data", tabIndex: 0, onPointerEnter: () => {} };
export const Badge: typeof EnvBadge = EnvBadge;
// @ts-expect-error a tone that does not exist
export const noTone: EnvBadgeTone = "staging";
import { createTableStore, resolveTableFit, type TableSort, type TableStore, useTableControls, useTableFit } from "${NAME}/blocks";
export const tables: TableStore = createTableStore({ storagePrefix: "smoke:" });
export const sort: TableSort<"a" | "b"> | null = tables.getSnapshot<"a" | "b">("t").sort;
export const minWidth: number = resolveTableFit<"a" | "b">({ width: 300, naturalNeeds: { a: 50 }, order: ["b"], neverDrop: ["a"] }).minWidthPx;
export const useTable = () => {
  const controls = useTableControls<"a" | "b">("t", { store: tables });
  return useTableFit<"a" | "b">({ order: ["b"], neverDrop: ["a"], userWidths: controls.widths, activeResizeCol: controls.activeResizeCol });
};
// @ts-expect-error a column the table does not have
export const wrong = () => useTableFit<"a">({ order: ["z"], neverDrop: [] });
import {
  type KpiCardProps,
  KpiCard,
  type KpiGridProps,
  type MeterFill,
  type MeterGroupProps,
  type MeterMark,
  MeterRow,
  type MeterRowProps,
  type MeterZone,
  type PatternTone,
  type SeriesLegendItem,
  type SeriesLegendProps,
  SeriesSwatch,
  type SeriesSwatchProps,
  type SparkBarBucket,
  type SparkBarsProps,
  type StackedBarProps,
  type StackedBarSegment,
  toggleLegendSeries,
  type UseChartScrubResult,
  useChartScrub,
  useElementWidth,
  type ZonedMeterProps,
} from "${NAME}/patterns";
import { type ColumnBand, columnBandLayout, type MathRect } from "${NAME}/patterns/math";
export const segments: readonly StackedBarSegment[] = [{ id: "a", value: 1, pattern: "stripe", stripeColor: "red" }];
export const zones: readonly MeterZone[] = [{ id: "calm", widthShare: 0.8 }, { id: "over", widthShare: 0.2, tone: "danger" }];
export const marks: readonly MeterMark[] = [{ id: "today", at: 0.4, kind: "elapsed" }];
export const fills: readonly MeterFill[] = [{ id: "spent", x1: 0.4, tone: "warn" }];
export const meter: ZonedMeterProps = { segments: fills, zones, marks, capShare: 0.8, overflow: { share: 0.1 }, stale: true, "aria-label": "Cap" };
export const buckets: readonly SparkBarBucket[] = [{ id: "1", segments, ticks: [{ id: "late" }], dividerBefore: true, muted: true, ariaValueText: "Dec 1" }];
export const spark: SparkBarsProps = { buckets, max: 4, tickBandPx: 3, renderTooltip: (bucket, index) => bucket.id + index };
export const kpi: KpiCardProps = { label: "Spend", value: "$1", detailLabel: "By pool", children: "x" };
export const legendItems: readonly SeriesLegendItem[] = [{ id: "a", label: "A", swatchKind: "dashed" }];
export const legend: SeriesLegendProps = { items: legendItems, hidden: toggleLegendSeries(["a"], new Set(), "a", "solo"), onHiddenChange: (next: Set<string>) => void next.size };
export const bands: ColumnBand[] = columnBandLayout(3, 90, { dividerBefore: new Set([1]) });
export const useScrub = (): UseChartScrubResult => useChartScrub({ count: 3, getLocalRect: (i): MathRect | null => bands[i] ? { ...bands[i], y: 0, height: 8 } : null });
export const useWidth = (): number => useElementWidth(anchorRef);
export const parts: [typeof KpiCard, typeof MeterRow, typeof SeriesSwatch] = [KpiCard, MeterRow, SeriesSwatch];
export const lowMeter: ZonedMeterProps = {
  segments: fills,
  capShare: 0,
  heightPx: 6,
  overflowGapPx: 1,
  overflow: { share: 0.1, tone: "neutral", color: "var(--app-over)", pattern: "solid" },
  marks: [{ id: "today", at: 0.4, className: "app-today" }],
  "data-testid": "cap",
};
export const zeroSpark: SparkBarsProps = { buckets, zeroBarPx: 1, "data-testid": "days" };
export const ownBar: StackedBarProps = { segments, "data-testid": "mix" };
export const ownCard: KpiCardProps = { ...kpi, "data-testid": "spend" };
export const ownSwatch: SeriesSwatchProps = { kind: "line", "data-testid": "key" };
const divRef: { current: HTMLDivElement | null } = { current: null };
export const kpiGrid: KpiGridProps = { children: null, ref: divRef, "data-testid": "grid" };
export const meterGroup: MeterGroupProps = { children: null, ref: divRef, "data-testid": "group" };
export const meterRow: MeterRowProps = { label: "Cap", meter: null, ref: divRef, "data-testid": "row" };
export const hookedLegend: SeriesLegendProps = {
  items: [{ id: "a", label: "A", tooltip: "Seven days", "data-testid": "a" }],
  "data-testid": "legend",
};
// @ts-expect-error data-* takes text, a number or a flag
export const noHook: KpiGridProps = { children: null, "data-app": {} };
// @ts-expect-error a tone that does not exist
export const noPatternTone: PatternTone = "loud";
// @ts-expect-error a mark has a place
export const noMark: MeterMark = { id: "x" };
`;

const CONSUMER_B_TS = `${CONSUMER_TS}
import type { MultiSelectionAction, TilingLayoutConfig, TilingTheme } from "${TILING}";
import { createTilingTheme, groupActionControl, type PaneButtonsProps, tilingConfigFor } from "${NAME}/chrome/tiling";
export const theme: TilingTheme = createTilingTheme({ prefix: "app-t" });
export const config: TilingLayoutConfig = tilingConfigFor(null, { phone: true, phoneMinPaneHeightPx: 220 });
export const action: MultiSelectionAction = { kind: "group" };
export const groupTitle: string | undefined = groupActionControl(action, "Ctrl+G")?.title;
export const hook: PaneButtonsProps["collapseButtonProps"] = { "data-app-toggle": "" };
// @ts-expect-error not a kind the renderer has
groupActionControl({ kind: "merge" });
`;

const tmp = mkdtempSync(join(tmpdir(), "ledger-ui-pack-smoke-"));
try {
  run("pnpm", ["--dir", "packages/ledger-ui", "pack", "--pack-destination", tmp], root);
  const tarballs = readdirSync(tmp).filter((file) => file.endsWith(".tgz"));
  check(tarballs.length === 1, `one tarball expected, found ${tarballs.length}`);
  const tarball = join(tmp, tarballs[0]);

  const unpacked = join(tmp, "unpacked");
  mkdirSync(unpacked);
  run("tar", ["-xzf", tarball, "-C", unpacked], root);
  const files = join(unpacked, "package");
  const text = readFileSync(join(files, "package.json"), "utf8");
  const manifest = JSON.parse(text);
  check(!text.includes("@n-uf/source"), 'the published manifest still has the "@n-uf/source" condition');
  check(
    !text.includes('"workspace:') || !dependsOnWorkspace(manifest),
    "the published manifest has a workspace: range",
  );
  check(!("." in manifest.exports), 'the published manifest exports a root "."');
  check(
    manifest.peerDependencies?.[TILING]?.startsWith(">=") && manifest.peerDependenciesMeta?.[TILING]?.optional === true,
    `${TILING} is not an optional peer with a >= range`,
  );
  check(
    !manifest.dependencies?.[TILING] && !manifest.optionalDependencies?.[TILING],
    `${TILING} is a dependency, so every app would install it`,
  );
  for (const file of readdirSync(join(files, "dist"), { recursive: true })) {
    if (!/\.(js|ts|css)$/.test(file) || /^(chrome\/tiling\/|styles\/tiling\.css$)/.test(file)) continue;
    check(!readFileSync(join(files, "dist", file), "utf8").includes(TILING), `dist/${file} names ${TILING}`);
  }
  const subpaths = Object.keys(manifest.exports).filter((subpath) => subpath !== "./package.json");
  const layers = subpaths.filter((subpath) => !subpath.endsWith(".css"));
  const sheets = subpaths.filter((subpath) => subpath.endsWith(".css"));
  check(same(layers, Object.keys({ ...EXPECTED, ...EXPECTED_TILING })), `unexpected subpaths: ${layers.join(", ")}`);
  check(same(sheets, [...STYLESHEETS, TILING_STYLESHEET]), `unexpected stylesheets: ${sheets.join(", ")}`);
  for (const sheet of sheets) {
    const target = manifest.exports[sheet].default;
    check(target === `./dist/styles${sheet.slice(1)}`, `${sheet} points at ${target}`);
    check(existsSync(join(files, target)), `${sheet} points at a missing file: ${target}`);
    const css = readFileSync(join(files, target), "utf8");
    check(css.split("\n")[0] === LAYER_LINE, `${sheet} does not open with the layer order`);
    check(!/\.s2-|--spent-col/.test(css), `${sheet} has a .s2-* class or --spent-col`);
  }
  for (const subpath of layers) {
    for (const condition of ["types", "import"]) {
      const target = manifest.exports[subpath][condition];
      check(target && existsSync(join(files, target)), `${subpath} "${condition}" points at a missing file: ${target}`);
    }
  }
  for (const file of ["LICENSE", "README.md", "CHANGELOG.md"]) {
    check(existsSync(join(files, file)), `the tarball has no ${file}`);
  }

  // The versions this workspace already installed, so a warm pnpm store needs no download.
  const versions = Object.fromEntries(
    ["react", "react-dom", "@types/react", "@n-uf/placement"].map((name) => [name, installedVersion(name)]),
  );
  const size = readdirSync(files, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).length;
  console.log(`pack-smoke: packed ${manifest.name}@${manifest.version}, ${size} files`);
  const tiling = {
    [TILING]: installedVersion(TILING),
    [MOTION]: installedVersion(MOTION, "apps/web"),
  };
  consume("A", `without ${TILING}`, tarball, versions, CONSUMER_A_MJS, CONSUMER_TS);
  consume(
    "B",
    `with ${TILING}@${tiling[TILING]} and ${MOTION}@${tiling[MOTION]}`,
    tarball,
    { ...versions, ...tiling },
    CONSUMER_B_MJS,
    CONSUMER_B_TS,
  );
  consumeAlone(files);
  console.log("pack-smoke: PASS");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

/** Installs the tarball beside `versions` in a new project, runs `mjs` there and type-checks `ts`. */
function consume(id, what, tarball, versions, mjs, ts) {
  const cold = join(tmp, `consumer-${id.toLowerCase()}`);
  mkdirSync(cold);
  write(cold, "package.json", {
    name: `cold-consumer-${id.toLowerCase()}`,
    private: true,
    type: "module",
    dependencies: { [NAME]: `file:${tarball}`, ...versions },
  });
  write(cold, "tsconfig.json", {
    compilerOptions: { module: "NodeNext", strict: true, noEmit: true, types: [], lib: ["ES2023", "DOM"] },
    include: ["consumer.ts"],
  });
  writeFileSync(join(cold, "consumer.mjs"), mjs);
  writeFileSync(join(cold, "consumer.ts"), ts);
  writeFileSync(join(cold, ".npmrc"), readFileSync(join(root, ".npmrc")));
  run(
    "pnpm",
    ["install", "--ignore-workspace", "--prefer-offline", "--ignore-scripts", "--strict-peer-dependencies"],
    cold,
  );
  run(process.execPath, ["consumer.mjs"], cold);
  // Without skipLibCheck, so an error inside the published .d.ts files counts.
  run(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.json"], cold);
  console.log(`pack-smoke: fixture ${id}, ${what}: imports and types pass`);
}

/** Fixture C: the unpacked files in a project that has nothing else, so an import of React would fail. */
function consumeAlone(files) {
  const cold = join(tmp, "consumer-c");
  const target = join(cold, "node_modules", NAME);
  mkdirSync(target, { recursive: true });
  cpSync(files, target, { recursive: true });
  write(cold, "package.json", { name: "cold-consumer-c", private: true, type: "module" });
  write(cold, "tsconfig.json", {
    compilerOptions: { module: "NodeNext", strict: true, noEmit: true, types: [], lib: ["ES2023"] },
    include: ["consumer.ts"],
  });
  writeFileSync(join(cold, "consumer.mjs"), CONSUMER_C_MJS);
  writeFileSync(join(cold, "consumer.ts"), CONSUMER_C_TS);
  run(process.execPath, ["consumer.mjs"], cold);
  run(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.json"], cold);
  console.log("pack-smoke: fixture C, the package alone: ./patterns/math runs in plain Node with no React and no DOM");
}

function run(command, args, cwd) {
  try {
    execFileSync(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  } catch (error) {
    console.error(`${error.stdout ?? ""}${error.stderr ?? ""}`);
    throw new Error(`pack-smoke: failed: ${command} ${args.join(" ")}`);
  }
}

function check(ok, message) {
  if (!ok) throw new Error(`pack-smoke: ${message}`);
}

function same(a, b) {
  return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
}

function dependsOnWorkspace({ dependencies, peerDependencies, optionalDependencies }) {
  return Object.values({ ...dependencies, ...peerDependencies, ...optionalDependencies }).some((range) =>
    range.startsWith("workspace:"),
  );
}

function installedVersion(name, workspace = "packages/ledger-ui") {
  const file = join(root, workspace, "node_modules", name, "package.json");
  return JSON.parse(readFileSync(file, "utf8")).version;
}

function write(dir, file, json) {
  writeFileSync(join(dir, file), JSON.stringify(json, null, 2));
}
