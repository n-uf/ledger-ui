---
name: ledger-ui
description: Use @n-uf/ledger-ui, the shared look, theme and control kit for dense ledger and console apps in React. Trigger when an app installs, imports, themes or upgrades @n-uf/ledger-ui (subpaths ./dates, ./foundations, ./controls, ./chrome, ./chrome/tiling, ./blocks, ./patterns, ./patterns/math, ./tokens.css, ./surfaces.css, ./controls.css, ./styles.css, ./chrome.css, ./tiling.css, ./blocks.css, ./patterns.css), when it needs the look store (createLookStore, LookProvider, useLook, applyInitialLook, getLookBootScript), the five Looks, Light and Dim, the compact or expressive profile, [data-ledger-scope] previews, popups, tooltips (Tooltip, TooltipBreakdown, useTooltip) or a title= attribute to replace, a Popover, Modal, dialog or Drawer, an Escape handler or focus trap to retire, a CopyButton or "Copied" label, usePhone, announce or linkClick, Select, Segmented, Checkbox, DateInput, MonthInput, LookMenu or EnvBadge, @n-uf/hypr-tiling panes in the kit's look (createTilingTheme, PaneButtons, tilingConfigFor), or a data table that fits, sorts or resizes its columns (useTableFit, useTableControls, createTableStore, useHeadWidths, useGridColMetrics), or a small chart: a share bar, cap meter, sparkbars, chart legend, KPI card or chart scrubbing (StackedBar, ZonedMeter, SparkBars, SeriesLegend, KpiCard, useChartScrub, monotonePath, niceScale); when designing or extending the kit (tokens, .lu-* classes, layers, invariant control geometry, nuf-ui or Spendboard parity); or when developing, testing, verifying and releasing a new kit element (qa.mjs, the /library showcase, CalVer releases).
---

# @n-uf/ledger-ui

Shared foundations for dense ledger and console apps in React: five Looks × Light and Dim × two profiles as 59 shared
semantic tokens, `.lu-*` surfaces and controls whose geometry never moves, and a fault-tolerant look store. ESM only, no
root entry, React 19. Source, showcase and this skill: the `ledger-ui` monorepo (`packages/ledger-ui`, `apps/web`,
`skills/ledger-ui/SKILL.md`). The live showcase is `/library`; this file is served at `/SKILL.md` and read at
`/library/skill`.

Pick the workflow that matches the task:

1. **Consume** the package in a host app.
2. **Design & extend** the kit (tokens, layers, rules).
3. **Develop & verify** a new element, then release it.

## 1. Adopt & consume in a host app

```bash
pnpm add @n-uf/ledger-ui @n-uf/placement react react-dom   # pin the exact version, see "Versions"
```

| Import | What it has | Needs |
|---|---|---|
| `@n-uf/ledger-ui/dates` | Pure ISO day and month math (`isValidIsoDate`, `shiftIsoDate`, `shiftMonth`, `monthGrid`) | nothing |
| `@n-uf/ledger-ui/foundations` | Look store, `LookProvider`, `useLook`, `applyInitialLook`, `getLookBootScript`; `usePhone`, `useMediaQuery`, `announce`, `linkClick` | React 19 |
| `@n-uf/ledger-ui/controls` | `usePopup`, `Popover`, `Modal`, `Drawer`, `CopyButton`, `FlashLabel`, `useCopyFlash`, `Tooltip`, `TooltipBreakdown`, `useTooltip`, `Checkbox`, `Segmented`, `Select`, `DateInput`, `MonthInput`, `LookMenu` | React 19, `@n-uf/placement` |
| `@n-uf/ledger-ui/chrome` | `EnvBadge` (`tone`: `proto`, `preview`, `live`; any span attribute or handler) | React 19 |
| `@n-uf/ledger-ui/chrome/tiling` | `createTilingTheme`, `createTilingStripTheme`, `tilingVars`, `tilingInteraction`, `tilingConfigFor`, `PaneButtons`, `PaneGrip` | React 19, `@n-uf/hypr-tiling` (optional peer) |
| `@n-uf/ledger-ui/blocks` | Data tables: `useTableFit`, `createTableStore`, `useTableControls`, `ResizeGrip`, `SortGlyph`, `ResetColumnsButton`, `useHeadWidths`, `useGridColMetrics`, `measureGridColLeast` | React 19 |
| `@n-uf/ledger-ui/patterns` | Small charts: `StackedBar`, `ZonedMeter`, `MeterGroup`, `MeterRow`, `SparkBars`, `SeriesLegend`, `SeriesSwatch`, `KpiGrid`, `KpiCard`, `useChartScrub`, `useElementWidth`, and all of `./patterns/math` | React 19, `@n-uf/placement` |
| `@n-uf/ledger-ui/patterns/math` | Chart geometry on plain numbers: `niceScale`, `linearScale`, `monotonePath`, `barPath`, `stackedColumnHeights`, `resolveMeterSegments`, `thresholdLines`, `spreadLabels`, `columnBandLayout`, `scrubIndex` and more | nothing: no React, no DOM |
| `@n-uf/ledger-ui/{tokens,surfaces,controls,styles}.css` | Flat stylesheets; `styles.css` is all three | nothing |
| `@n-uf/ledger-ui/{chrome,tiling,blocks,patterns}.css` | Opt-in: import each beside its subpath; `styles.css` never includes them | `tokens.css` (`patterns.css` also `controls.css`, for its tooltips) |

Layers import one way: `dates ← foundations ← controls ← chrome ← blocks`, and `patterns` takes from `foundations` and
`controls` only, so an app that uses an earlier layer never pulls in a later one.
The package ships no brand, vendor or logo marks: an app draws its own (the showcase keeps its sample pool marks in
`apps/web`), and the kit and its showcase name only n-uf things and generic ones, which a boundaries test holds.

**Stylesheets.** JavaScript never imports CSS: the app imports `@n-uf/ledger-ui/styles.css` itself, once, at its entry.
Every rule lives in an `@layer ledger.*` (the order line opens each file), so the app's own unlayered CSS always wins.
Classes are `.lu-*` only.

- Cascade gotcha: unlayered host element resets such as `.app button { color: inherit; font: inherit; }` beat
  `@layer ledger.controls` (CSS Cascade Level 5: unlayered rules win over layered ones) and can clobber a `<Segmented>`
  active label to 1:1 contrast. Guard the host reset with `:where(:not([class^="lu-"], [class*=" lu-"]))`, or put host
  resets in a lower `@layer` declared before `ledger.controls`. Always wrap `:not(...)` in `:where(...)`: plain
  `:not([class^="lu-"], [class*=" lu-"])` raises specificity from `(0,1,1)` to `(0,2,1)` and overrides unlayered app
  button classes like `.app .btn-primary` `(0,2,0)`, whereas `:where(...)` keeps specificity at `(0,0,0)` so the reset
  stays at `(0,1,1)` while still excluding `.lu-*`.

**Look store.**

```tsx
import { createLookStore, LookProvider, useLook } from "@n-uf/ledger-ui/foundations";

const store = createLookStore({ lookKey: "myapp-look", themeKey: "myapp-theme" });
// <LookProvider store={store}> … const { look, theme, setLook, toggleTheme } = useLook();
```

- Looks: `s2-paper`, `s2-cool`, `s2-ink`, `s2-air`, `s2-ice` (`data-look`). Themes: `light`, `dark` (`data-theme`; follows the
  OS until the user picks, `defaultTheme: "light"` turns that off). Profile: `compact` | `expressive`
  (`data-look-profile`, set by the app, not remembered). The store mirrors all three onto `<html>`.
- Tabs with the same keys stay in step; different keys never interact; blocked storage degrades to in-memory.

**No flash of the wrong look.** Pick one:

- `applyInitialLook({ lookKey, themeKey })`: call it before the first render. Needs no inline script, so it suits
  strict-CSP hosts. Safe on a server (returns defaults, touches nothing).
- `getLookBootScript({ lookKey, themeKey })`: JavaScript source for an inline `<script>` in `<head>`, for HTML painted
  before the bundle runs. A CSP page must allow it by nonce or hash; in SSR React put `suppressHydrationWarning` on
  `<html>`.

**Scoped previews.** Put `data-look`, `data-theme` and `data-look-profile` on any element with `data-ledger-scope` to
show another look inside the page. Popups opened from inside a scope mirror its attributes.

**Live drafts.** `DateInput` and `MonthInput` call `onDraftChange({ text, valid, dirty })` while someone types: disable
Submit while `!valid`. Enter settles a changed field without submitting the form around it, and submits an unchanged one.

**Tooltips.** `<Tooltip content={…}>` around one element replaces its `title=`: no wrapper, so `<tr>`, `<td>`, SVG `<g>`
and flex children keep their place. `<TooltipBreakdown heading meta rows note>` is the content for figures.

- Remove the `title`: a trigger that keeps one shows two tooltips (development builds warn once per element). Checks that
  select by `[title]` need another hook, such as a `data-*` attribute. Under an ancestor with a `title`, put `title=""` on
  the trigger to silence that one; the kit never adds it.
- Toggle `disabled` and keep `<Tooltip>` mounted: adding or removing the wrapper remounts the trigger and drops its ref.
- Dense 24px rows take `interactive={false}`, so the card never catches the pointer on its way to the next row.
- Rows take `swatch` (a color, `{ background, borderColor }` for a pattern, or an element), `label`, `value`, `detail` and
  `tone` (`muted`, `accent`, `warn`, `danger`). The card is always `--panel`, so a swatch is the color of its mark.
- Timing: 350ms cold, 120ms to cross onto the tooltip, 300ms warm, where the next trigger opens at once.
  `createTooltipGroup({ … })` passed as `group` changes it.
- Triggers nest: the innermost shows, and the outer one opens only when the pointer rests on it.
- Touch never opens one and keyboard focus always does. Nothing may be said only there, and no link or button goes in:
  use `usePopup`. A `disabled` button gets no hover; use `aria-disabled="true"` when it has something to explain.
- Charts: no child, `open`, `anchorRect` (viewport coordinates, 0×0 is fine) and `anchorRef` (the chart, for its scope and
  popup). `offset={14}` clears the cursor. The pointer passes through.
- Escape closes the tooltip before its popup; a popup opening closes the tooltips outside it, except controlled ones.
- An app's own popover or modal with `window` capture listeners runs before the kit: on Escape return early while
  `hasOpenTooltipFor()` (or `hasOpenTooltipFor(element)`), and on a press test `tooltipAnchorOf(event.target) ?? event.target`.
- `--lu-tip-*` are the tokens and `--lu-z-tooltip: 300` the layer. An app with its own tooltip colors deletes them.

**Popovers, modals, drawers.** Every overlay of the kit stands in one stack, so an app has no Escape listener, focus
trap, scrim or `z-index` of its own. Take those out when you move one over.

- `<Popover anchorRef>` for links, buttons and small forms; `usePopup` when you draw the element yourself. `align`,
  `preferSide`, `offset`, `matchWidth`. It goes once its anchor is out of sight (`closeOnAnchorLost`, off in `usePopup`).
- One popover for a whole chart: `getAnchorElement={() => barOf(day)}`, `focusKey={day}`, and `outsideIgnore` for the
  bars. A press on another bar then moves it. For a point, `getAnchorRect`. After a long press set `openGraceMs`.
- `<Modal size="sm|md|lg|xl|full">` draws the panel only: lay out head, body and buttons inside. While something runs
  pass `busy`, and a `focusKey` that changes with each step: a disabled or removed button loses the focus to the page.
- `<Drawer mode={narrow ? "overlay" : "inline"} portal={false}>` keeps its fields, focus and scroll when the window
  changes the mode. Put it in a flex row with `overflow: clip`, set `--lu-drawer-w` (`100%` in a grid column of its own),
  and have no `transform` above it. The overlay is fixed to the window; to keep it under the app's bar give it
  `position: absolute` in your own CSS. For a list whose rows fill the drawer: `modal={false}` and `outsideIgnore`.
- Inline it is no overlay: it takes no focus, and closes on an Escape that nothing else has used, wherever the focus is.
  Hold `mode="inline"` while a modal is open above it: turning into an overlay counts as opening, so it would land on top.
- An overlay on its way out (`--lu-dur-exit`) uses up Escape, and a tooltip goes before any overlay. A check that presses
  Escape twice waits until the first layer has left the page.
- `data-*` props (`data-testid`) go on the surface itself, and on `CopyButton`'s button; the kit's `data-state` and the like
  win. `<Popover>` takes an `id` for the trigger's `aria-controls`.
- `<Popover>` and `usePopup` take `portalContainer`, and `remeasureEvent` for `window` events that move the anchor without
  a scroll or a resize. `usePopup` returns `placed`: false until the first position, while the popup can't take focus.
- Opening moves the focus in and closing moves it back, at once and only if it was inside. Pass `focusReturnRef` when the
  opener is gone by then. Render with `open`, not `{open && …}`, to keep the exit.
- `hasOpenPopupFor` and `isInsidePopupFor` still say whether a popup belongs to an element, as a row that commits on blur
  needs.

**Copying.** `<CopyButton text label onCopy>` says "✓ Copied" in its own width and announces it; a failed write says
nothing, so tell the user from `onCopy`. For an app's own pill: `useCopyFlash()` with `<FlashLabel label copied />`. Both use
`copyTextToClipboard`, which falls back to a copy command on plain HTTP and inside a modal.

**Small helpers.** `usePhone()` (760px or less) and `useMediaQuery(query)` replace `matchMedia` hooks, `announce(message)` a
live region of your own (the kit's is `[data-lu-announcer]`), and `linkClick(navigate)` the modifier-key checks on links.
`chrome.css` has `.lu-foot`, `.lu-foot-sep`, `.lu-foot-end` and `.lu-basis-bar` for a footer strip and its share bar.
Parts with a `gap` between them need `background: transparent` on the bar, or the track fills the gaps.

**High contrast.** The kit's `forced-colors` edges are in `@layer ledger.*`, so an app's unlayered rule beats them: one that
zeroes a border for a look (`s2-air`, say) leaves a panel without any edge there. Put it inside
`@media not (forced-colors: active)`, or give the border back under `@media (forced-colors: active)`. A layer before
`ledger.*` is no way out: there the kit's normal border beats the rule as well.

**Segmented options and the look menu.** An option's `aria-label` names a short label and `optionProps` adds `data-*`, a
class or handlers to its button; the kit's own props win. `LookMenu` has `trigger="icon"` with a `title`, and `footer` for
the app's own settings, which join the dialog's Tab cycle.

**Data tables.** `useTableControls(id)` holds the sort and the user's widths (in a `createTableStore`, shared through
`TableStoreProvider`), and `useTableFit` takes those widths and gives the table its classes, style and column widths.

- Mark each header cell `data-lu-col="<col>"`; put `fit.colClass(col)` on every cell and `<col>` of the column. One kit
  rule hides dropped columns: write no per-column hiding CSS. A row that spans the table uses `colSpan={fit.shown.size}`.
- Pass `activeResizeCol`: it holds the columns still during a drag. Take a grip's `minWidth` from `fit.naturalNeeds[col]`
  (`fit.nameMin` for the name column) and pass the same as `commitWidth(col, width, { minWidth })`.
- `measureKey` stands for the cells' content (a row count, a signature): without it new content is not measured.
- Moving an app's own table over: `classPrefix` keeps its `<prefix>-x-<col>` and `<prefix>-unfit` classes, `storagePrefix`
  or a per-table `storageKey` keeps what people saved. `<prefix>-unfit` is on only until the first measurement, so an
  app's `table-layout: auto; col { width: auto !important }` under it never undoes the widths of a measured table.
  `lu-tbl-unfit` also says a measured table scrolls sideways.
- Narrow columns persist: `createTableStore` clamps saved widths to `16–900`, honoring a positive `spec.minWidth` and
  defaulting to `48` when `spec` is omitted.
- `ResizeGrip`'s `currentWidth` is optional: without it the grip reads the enclosing `th`, `[role="columnheader"]` or
  parent cell width on `pointerdown` / `keydown`. Omitting it also omits `aria-valuenow`, which WAI-ARIA 1.2 requires
  on a focusable separator (axe-core `aria-required-attr`), so pass `currentWidth` where you have it.
- `ResetColumnsButton` takes an optional `title` (rendered only while the button is visible). `SortGlyph` takes an
  optional `hintDir`: `"desc"` hints the first-click direction of a figure or date column.
- A fixed table without `useTableFit`: `useHeadWidths(headRef, roomRef, keys)` for `currentWidth`, as cells are wider than
  their `<col>` where the browser shares out the room. Leave one column without a width, or every drag stretches them all.
  A table of CSS Grid rows: `useGridColMetrics(tableRef, headRef, cols, rowSelector, contentDeps)` for `currentWidth` and
  `minWidth`; `contentDeps` lists what the words in the cells follow.
- A dense `useTableFit` table in a half-width pane can overlay `.lu-sg` inside the existing `th` padding with unlayered
  CSS, which wins over `@layer ledger.blocks`: no width tax and no shift.
- `useTableFit` and `measureGridColLeast` measure correctly under a host's reduced-motion rule such as
  `* { transition-duration: 0.01ms !important }`, and keep what is yours: `transitionend` on cell descendants, inline
  transition longhands and the horizontal `scrollLeft`.

**Small charts.** `./patterns` with `./patterns.css`: no chart library, no inline `style` in the markup, so a server's HTML
passes `default-src 'self'`.

- `StackedBar` is parts of a whole, `ZonedMeter` a gauge from 0 to 1 against a cap. What passes the cap goes in
  `overflow`, and needs `capShare` below 1 for the room (0: no track, only what goes over). Buttons go in `MeterRow`'s
  `action`, never inside the meter.
- `ZonedMeter` also takes `heightPx` (8), `overflowGapPx` (2), `overflow.tone` or `overflow.color`, and a `className` on a
  mark. Its fills are solid SVG shapes, so a CSS `background` shimmer for an active hold does not paint on them: use
  `pattern: "hatch"`, or animate `opacity` from the segment's `className` and stop it for reduced motion.
- `data-*` goes through on every pattern and legend item (the kit's own win). A legend item's `tooltip` can toggle
  between absent and present without remounting the item.
- Bars, meters and sparkbars ask for no width (`contain: inline-size`): in a box that sizes to its content, set one.
- Every part, zone, mark and bucket has an `id` with no figure in it: a stable id is what lets a change animate.
- Colors: a `tone` follows the look and reads at 3:1 on every zone; `color` takes any CSS color and is the app's to check.
  An app's own palette stays in the app, passed as `color`.
- `SparkBars` keeps `tickBandPx` free for ticks, so a tick that comes moves no bar. `max` fixes the scale. With
  `renderTooltip` or `onActiveIndexChange` it is a Tab stop, so give it an `aria-label` and each bucket an `ariaValueText`.
  `zeroBarPx` marks a `value` of exactly 0, never a missing one.
- `scrubIndex` goes through time: PageUp is 7 steps back, PageDown 7 on, on purpose the other way round from an ARIA slider.
- `SeriesLegend` is controlled: `hidden` and `onHiddenChange`. Set a hidden series' values to 0 and keep the scale from
  all of them (`seriesPeak`); don't take the series out, or its shapes cannot shrink.
- `KpiCard`'s details scroll when the card is shorter than they are, so bound the grid's height or `.lu-kpi-detail`'s.
  Lines of cards have no gap of their own: give the cards a `margin-bottom` where they wrap.
- A chart of your own: `useElementWidth(ref)` for its width, `./patterns/math` for its shapes, `useChartScrub` for pointer
  and keys, and `<Tooltip open anchorRef anchorRect interactive={false}>`. On a `role="slider"` leave `getAnnouncement` out:
  its `aria-valuetext` is read already.
- Set `--lu-chart-bg` where a chart stands on anything but `--panel`: marks and gaps are cut out of that color.
- The shapes are SVG attributes, the weakest rule there is: a host's `svg { width: … }` or `rect { fill: … }` overrides them.
- `./patterns/math` takes and gives numbers for drawing. Decimal strings, currencies and tick texts stay in the app.

**Tiling panes.** `./chrome/tiling` and `./tiling.css` draw `@n-uf/hypr-tiling` panes; the app keeps its own
`TilingRenderer`, layouts and `renderTile`.

- `createTilingTheme({ prefix: "app-t" })` puts `lu-t-<slot> app-t-<slot>` in every renderer slot, so an app moving over
  keeps its own class hooks. On its panes the app writes the kit's classes: `lu-t-pane` with `lu-t-surf` (or `lu-t-bare`
  for one without a title bar), the states `lu-t-collapsed`, `-maximized`, `-grouped`, `-held`, `-picked`, the title bar
  `lu-t-head`, the body `lu-t-bodybox`, and `lu-t-toast` on the `statusContainer`.
- `tilingConfigFor(host, { phone })` reads `--bw`, `--ph-h` and `--gap` from the host: call it again when the look or the
  profile changes, or a collapsed pane is off by the difference.
- Wire `PaneButtons` straight to the `renderTile` args. `onToggleCollapse` must reach the renderer also when
  `canToggleCollapse` is false: the button is `aria-disabled`, never `disabled`, and the renderer then says what is short.
- Pass `chromeFocusOutline="native"`: the default removes the focus rings `tiling.css` draws.
- The renderer's structural CSS sits in `@layer base`. React puts it first in `<head>`, so the kit wins; an app that
  declares its own layer order names `base` before the `ledger.*` layers.

**Live source while developing the kit.** `LOCAL_LIB_REPOS=/path/to/ledger-ui pnpm dev` links the app to the package's
TypeScript source (the `@n-uf/source` export condition) for hot reload, without touching `package.json` or the lockfile.
`node scripts/consumers-check.mjs --help` type-checks consuming apps against a checkout.

**Versions.** Calendar versions `YY.M.R`, not SemVer: any release may break. Pin an exact version (`"26.12.2"`), read
the changelog before upgrading, and in a range on another calendar-versioned package use `>=26.12.17`, never
`^26.12.17` (January is `27.1.0`, which a caret refuses). Lockfiles resolve `@n-uf/*` from `registry.npmjs.org` only.

## 2. Design & extend

**Where code lives.** The kit has five layers, in order: **Foundations → Controls → Chrome → Blocks → Patterns**.
Patterns build on foundations and controls alone, never on chrome or blocks. Lower tiers own the concepts and the kit keeps only wiring:
`@n-uf/motion` (how things move), `@n-uf/placement` (where things fit), `@n-uf/hypr-tiling` (tiling panes). Only
`src/chrome/tiling` may name `@n-uf/hypr-tiling`, and nothing else in the package imports that folder, so an app without
panes never needs the package. Search the lower tiers before writing placement, motion or tiling code here.

**Tokens.** 59 shared semantic tokens (`--paper`, `--panel`, `--tint`, `--hair`, `--hair2`, `--ink`, `--ink2`, `--mute`,
`--panel-line`, `--r-panel`, `--r-ctl`, `--ph-h`, …) across 5 Looks × 2 Themes × 2 Profiles, plus `--lu-*` control,
focus, popup and motion tokens (`--lu-focus-ring`, `--lu-dur-fast`, `--lu-ease`, `--lu-z-popup: 200`), the `--lu-tip-*` card, `--lu-grip` and the
`--lu-env-*` badge colors. Every token added since the 59 is `--lu-*`. `compact` is the
base (one set of metrics for every look); `expressive` is additive (fonts, radii and borders follow the look). Add a
token to every Look × Theme, never one. No `.s2-*` classes and no `--spent-col`.

**Invariant geometry.** No state change (hover, open, dirty, invalid, selected, toggled label) moves a control or its
neighbours by more than 0.5px: reserve width for label swaps (`Copy` / `Copied`), keep font-weight and border width
constant, keep `Segmented` segments equal width, never put volatile counts inside left-aligned buttons, and put
contextual banners below controls.

**Overlays.** `controls/overlay-stack.ts` is the one place that knows which overlay is on top, which one opened from which,
what an Escape closes, where focus goes and when the page's scroll is locked. `controls/overlay.ts` is its React half
(`useOverlay`) with the page's other listeners: a press outside, Tab, focus leaving a trap. A new overlay uses that hook
and `usePresence`; it never adds a listener, a `z-index` or a timer of its own.

- Slots: the scrim is at `--lu-z-popup` (200) `+ 2n`, the surface one above it, tooltips above the highest slot and never
  under `--lu-z-tooltip` (300). A slot can rise while an overlay is open, so read it from `useOverlay`.
- Escape goes to the top overlay only. One that is busy or on its way out swallows it, so a held key closes one layer.
- An overlay leaves the stack when its element leaves the page, not when `open` turns false.
- `role="dialog"` in a portal, never `<dialog>.showModal()`: that silences live regions and covers the kit's popups.
- The viewport clamps the box, scope attributes are mirrored into the portal, and `prefers-reduced-motion: reduce` zeroes
  the motion tokens. Every visible transition is animated with those tokens.

**Shared helpers.** `src/internal/` holds what several layers need (`cx`, Tab stops, clipping, presence). No entry exports
it, and foundations, chrome and blocks never import from `controls`.

**Forced colors.** Each component sheet ends with a `@media (forced-colors: active)` block. Whatever a fill, a shadow or a
color says must also be said there by an edge in a system color, at the widths the element already has. No `!important`.
In `patterns.css` the fills are the data: they keep their colors (`forced-color-adjust: none`), and what frames them does not.

**Patterns.** `src/patterns/math.ts` has no import and no DOM name, and every function takes any number and gives a finite
one. Components write geometry as SVG attributes and tones as `data-tone`, never a `style`. A bar's fill is a
`<rect class="lu-seg-vp">` cut by the `<rect class="lu-seg-clip">` of a `<clipPath>`, both with the same transition of `x` and
`width`. Never a nested `<svg>` with a width that changes: Chromium computes it to `auto` and does not animate it. Keep the
clip on every edge, as an edge changes while the bar moves. A new tone or zone color keeps every fill at 3:1 on every zone
and a muted bar at 3:1 on `--panel`, in every Look × Theme.

**Tooltips.** `tooltip-model.ts` holds the timing and nesting rules as a pure reducer: change a rule there, with its
property test, never in the component. Tooltips are not in the overlay stack, but its one Escape listener asks them
first; adding a second listener brings back the registration-order bug. The edge is
`--lu-tip-line` (80% `--mute`, 20% `--hair2`), at least 3.5:1 on `--panel` and `--paper`: `--lu-ctl-line` is far below 3:1.

**Tiling integration.** Tiling panes come from `@n-uf/hypr-tiling` (docs and demos: https://hypr-tiling.n-uf.com/); the
kit only dresses them. `createTilingTheme` and `tiling.css` hold these rules, and an app's own theme needs them too:

- `dragChrome.liftedPane` uses `filter: drop-shadow(...)`, never `box-shadow`: hypr-tiling folds a lifted pane to its
  title bar with a `clip-path` on the pane, so a shadow on the unclipped wrapper draws an empty rectangle under the bar.
- `dragChrome.dropTarget` is empty, so only the snap preview marks the target.
- `renderTile` never dims `args.isDragSource` itself: the library owns `dragChrome.sourcePane`, and dimming the pane
  washes out the lifted bar. This one is always the app's to keep.

**Look parity with nuf-ui and Spendboard.** Chrome sits bare on `--paper`; panes are `--panel` cards with a calm
`--panel-line` border (never a black focus frame: keyboard focus draws only `outline: 2px solid var(--lu-focus-ring)`
inside the edge); control rims use `--hair2`; a pane header is one 26px row (`--ph-h`) with an uppercase label left, a
quiet tabular summary right and hover-revealed 20px icon actions; tables are dense with a sticky 24px `--tint` header.
Contrast: 4.5:1 for text, 3:1 for interactive edges, in every Look × Theme × Profile.

### Elements not in the kit (Build local → Add vs. Skip)

1. **Check lower tiers first.** `@n-uf/motion` owns motion, `@n-uf/placement` owns geometry and popups, and
   `@n-uf/hypr-tiling` owns tiling and workspaces. Never re-implement lower-tier mechanics in an app or in
   `@n-uf/ledger-ui`.
2. **Build local on kit tokens first.** Never block a feature waiting for a kit release. Compose shipped kit primitives
   (`.lu-panel`, `.lu-btn`, `.lu-chip`, `usePopup`, `<Segmented>`, `<Select>`) and consume only semantic tokens
   (`--paper`, `--panel`, `--hair`, `--hair2`, `--ink`, `--ink2`, `--mute`, `--r-*`, `--lu-dur-*`, `--lu-ease`). Use an
   app-local class prefix (never `.lu-*`), keep host resets guarded with `:where(:not([class^="lu-"], [class*=" lu-"]))`,
   and verify across all 5 Looks × Light/Dim.
3. **When to add (promote) to `@n-uf/ledger-ui`** — require all four gates:
   - **Rule of Two:** needed by both consuming apps (or fills an obvious foundational gap in a shipped layer). Do not
     pre-extract single-app experiments.
   - **Domain-agnostic contract:** zero product nouns (no billing cycles, vCPU, e-stop, readers) and zero third-party
     vendor names or logos.
   - **Non-trivial invariant worth centralizing:** ARIA/keyboard rules, popup-tree focus/stacking, `<= 0.5px` geometry
     stability, `5×2` contrast parity, or resize/fit math that would drift if copied twice.
   - **Full graduation bar:** Council 2-round gate for new public concepts/subpaths → pure logic + unit/property tests →
     `/library` live specimen + `qa.mjs` checks → cross-family review → `LOCAL_LIB_REPOS` consumer verification →
     wave-boundary release.
4. **When to skip (keep app-local permanently):** product-domain views and widgets (app headers, footers, settings,
   domain analytics), app-specific tiling layout controllers (`Tiles`, `GuardrailsTiles`, `MetricsTiles` — never a
   god-component `<Tiles>`), third-party marks and app-specific palettes (`--v-*`, `--spent-col`, `--cat-*`), and thin
   15–30 line tokenized CSS compositions where a generic component adds more prop surface than value.

## 3. Develop & verify new elements

1. **Pure logic first**: keyboard rules, placement and state machines as pure functions in `src/<layer>/`, tested without
   a DOM (`vitest`, `fast-check` for properties).
2. **React control**: roles, names, ARIA and keyboard (Arrow, Home, End, Enter, Space, Escape, typeahead where it
   applies); all CSS in `src/styles/*.css` inside `@layer ledger.*`, `.lu-*` classes, tokens only.
3. **Package tests**: unit and property tests, `packages/ledger-ui/test/boundaries.test.ts` (layer direction, no `.css`
   imports from TS, `@n-uf/source` first in `exports`, hypr-tiling only in `src/chrome/tiling`) and
   `scripts/pack-smoke.mjs` (packs the tarball, installs it in two empty projects, without and with hypr-tiling, and
   imports every subpath; then runs `./patterns/math` in plain Node with no React installed).
4. **Showcase**: a `/library` catalogue entry (`apps/web/src/catalogue.ts`, sentence-case title, one live specimen in
   `apps/web/src/specimens/`) with knobs on `window.__LEDGER_LAB__` (`setState`, `setKnobs`, `applyPreset`, `navigate`).
5. **Verify headless**: `node scripts/qa.mjs` builds the showcase into `apps/web/dist-qa`, serves it on port 5446 and
   checks contrast and scope fidelity in all 20 Look × Theme × Profile states, control stability (≤ 0.5px), the popup
   tree, tooltips with a real pointer and a real touch, popovers, modals, drawers and the clipboard with real keys, what
   measuring a table leaves behind, the patterns (contrast, seams, scrubbing, legends), forced colors, the zero-scroll shell and zero console errors, with screenshots at
   1440×900, 1024×768, 1280×560 and 390×844 in `/tmp/ledger-ui-qa/`. `QA_PORT` and `OUT_DIR` move both, for a run beside
   another checkout's. Look at the screenshots; passing checks do not establish visual quality.
6. **Consumer render-diff gate** (mandatory before publishing anything a consuming app renders):
   - Capture baselines BEFORE editing consumer code, from frozen deterministic fixtures, never live moving data (e.g.
     Spendboard `board:busy`, `nuf-ui` `--fixture`).
   - After the change, capture the same shots, each after fonts load and animations settle, and compare the paired
     `before/` and `after/` folders (PNG + DOM geometry and style JSON):
     `node scripts/render-diff.mjs <before> <after> --out <out> --px-tolerance 2 --rect-tolerance 0.5 --allow <ledger.json> --fail-on-diff`
   - Require `0` unexplained diffs and `0` unused ledger entries (the summary lists unused ones; `--fail-on-diff` does
     not fail on them), a Signed Delta Ledger that justifies every intentional change, and a visual inspection of the
     generated `side-by-side/` PNGs by both the consumer hub and the kit hub.
7. **Gate**: `pnpm check` (build, types, lint, test, pack-smoke), one heavy run at a time; a review by a different model
   family than the author; one logical change per commit.
8. **Release**: `pnpm version:bump` (never hand-type a version), add a changelog entry, merge to `main`; the release
   workflow publishes to npm. Never publish from a laptop.
