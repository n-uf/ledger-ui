# Changelog

All notable changes to `@n-uf/ledger-ui` are documented here.

This package uses calendar-aligned versioning (`YY.M.R`), which cannot signal a SemVer "major" bump. The library is in
active development, and any release may include breaking changes. Read the per-release notes below before upgrading: the
version number alone does not flag them.

## 26.12.5 — 2026-12-25

- **Small charts** (new, opt-in): `@n-uf/ledger-ui/patterns` with `@n-uf/ledger-ui/patterns.css`. No chart library, and
  no `style` attribute or `<style>` element, so a server's HTML shows as it is under `default-src 'self'`.
  - `StackedBar` is parts of a whole, and `ZonedMeter` a gauge against a cap, with zones, marks and what goes over it.
    `MeterGroup` and `MeterRow` put meters under each other on one axis.
  - `SparkBars` are small columns that answer the pointer and the keyboard. `SeriesLegend` hides series or shows one alone,
    and `SeriesSwatch` is its key, for a tooltip too. `KpiGrid` and `KpiCard` keep label, value and chart on common rows.
  - `useChartScrub` and `useElementWidth` are for a chart of your own.
  - Bars and fills glide to a new value with CSS transitions alone: each is a `<rect>`, cut by the `<rect>` of a
    `<clipPath>`. Nothing moves under `prefers-reduced-motion: reduce`.
  - In forced colors the fills keep their colors, which are the data. Edges, marks and the end of a meter's cap take system
    colors, and only a hidden series has a line through its name.
  - A `ZonedMeter` takes `heightPx`, `overflowGapPx`, any `tone` or `color` for its `overflow`, a `className` on a mark, and
    `capShare={0}` for a cap of nothing. `SparkBars` takes `zeroBarPx`, a tick for a value of exactly 0.
  - Every pattern and every item of a legend puts `data-*` props on its own element, where the kit's own win. An item of a
    legend takes a `tooltip`, and `KpiGrid`, `MeterGroup` and `MeterRow` take a `ref` (every pattern except `SeriesSwatch`).
  - Bars, meters and sparkbars ask for no width of their own, so they never widen a table's column. With `chrome.css`,
    `<StackedBar className="lu-basis-bar" size="xs">` is the 56 × 5px share bar of a footer.
- **`@n-uf/ledger-ui/patterns/math`** (new): the same geometry on plain numbers, with no React and no DOM: scales, paths,
  stacked columns, meter segments, threshold lines, label spreading and keyboard steps.
- **Stylesheets**: all eight now open with the same order of seven layers, `ledger.patterns` last, so they can be imported
  in any order. An app that declares the order itself adds `ledger.patterns` after `ledger.blocks`.

## 26.12.4 — 2026-12-25

- **Overlays** (new, in `@n-uf/ledger-ui/controls`):
  - `Popover` hangs links, buttons or a small form from an anchor, `Modal` is a dialog over the page, and `Drawer` is a
    panel at the page's edge or a column beside its content, which can change from one to the other while it is open.
  - They stand in one stack (`OverlayStack`, internal) with popups and tooltips: what opened last is on top, one Escape
    closes one layer, a tooltip first, and focus goes back where it came from. An app needs no Escape listener, focus trap
    or `z-index` of its own.
  - An overlay on its way out uses up Escape for as long as its exit takes (`--lu-dur-exit`), so a held key never closes
    what is under it. A test that presses Escape twice waits for the first overlay to leave.
  - `Popover` takes an `id` for `aria-controls`, a `portalContainer`, and a `remeasureEvent`: events on `window` that place
    it again. `Popover`, `Modal`, `Drawer` and `CopyButton` put `data-*` props on their own element, where the kit's
    `data-state` and the like win.
  - `usePopup` also takes `align="center"`, `preferSide`, `offset`, `getAnchorElement`, `getAnchorRect`,
    `closeOnAnchorLost`, `outsideIgnore`, `openGraceMs` and `remeasureEvent`, and returns `placed`.
- **Copying** (new, in `@n-uf/ledger-ui/controls`): `CopyButton` says "✓ Copied" in its own width and tells screen readers.
  `useCopyFlash`, `FlashLabel` and `copyTextToClipboard`, which also works on plain HTTP, are its parts.
- **`@n-uf/ledger-ui/foundations`**: `useMediaQuery` and `usePhone`, both safe on a server; `announce` and
  `clearAnnouncement` for screen readers; `linkClick` and `isPlainLeftClick` for links an app handles itself.
- **`chrome.css`**: `.lu-foot`, `.lu-foot-sep` and `.lu-foot-end` for a footer strip, and `.lu-basis-bar` for its share bar.
- **`@n-uf/ledger-ui/blocks`**: `useHeadWidths` gives the width each header cell is drawn at, and `useGridColMetrics` the
  same for a table of CSS Grid rows, with the least width each column needs.
- **High contrast**: with `forced-colors: active` all five component stylesheets (`surfaces.css`, `controls.css`,
  `chrome.css`, `tiling.css`, `blocks.css`) draw in system colors what a fill or a shadow says otherwise. An app's unlayered
  rule that takes a border away also takes it away there: see the README.
- **Tooltips**: one that slides sideways onto a flat trigger goes below or above it instead, and one with an `anchorRect`
  of `null` waits for a rect rather than hanging from `anchorRef`.

## 26.12.3 — 2026-12-25

- **Tooltips** (new, in `@n-uf/ledger-ui/controls`):
  - `Tooltip` gives any one element a tooltip without a wrapper (table rows and cells and SVG groups included), and
    `useTooltip` does the same as a hook. Hover opens it after 350ms and the next one at once, keyboard focus opens it at
    once, touch never does. Triggers can nest, and Escape closes a tooltip before the popup it is in.
  - `TooltipBreakdown` is content for figures: rows of swatch, label, value and detail. A long value wraps and leaves the
    label its room, and `textContent` keeps the cells of a row apart with a space.
  - `createTooltipGroup` and the `group` prop (its type is `TooltipGroupHandle`) give a set of triggers its own timing.
  - `side="left"` and `side="right"` go below or above when neither side has the room, as on a phone, instead of covering
    the trigger.
  - `hasOpenTooltipFor` and `tooltipAnchorOf` are for a popover or modal of an app's own that listens on `window` in the
    capture phase: let the tooltip take Escape first, and count a press on its card as one on its anchor.
  - `placeTooltipRect`, `tooltipGroupReducer`, `tooltipGroupDeadline` and `resolveDeepestTrigger` are the pure rules
    behind them. Tokens: `--lu-tip-*` and `--lu-z-tooltip`.
- **`Segmented`**: an option takes an `aria-label` for a short label, and `optionProps` for `data-*` attributes, a class
  or handlers on its button.
- **`LookMenu`**: `trigger="icon"` is a square palette button (give it a `title`), and `footer` holds an app's own settings
  under the theme switch.
- **`EnvBadge`** passes every other span attribute and handler on to its pill, so it can be a `Tooltip`'s child.

## 26.12.2 — 2026-12-22

- **`@n-uf/ledger-ui/chrome`** and `./chrome.css` (new, opt-in): `EnvBadge`, the solid pill that names an environment, in
  three tones (`proto`, `preview`, `live`).
- **`@n-uf/ledger-ui/chrome/tiling`** and `./tiling.css` (new, opt-in): the kit's look for `@n-uf/hypr-tiling` panes.
  `createTilingTheme` (each slot also under an app's own class prefix), `createTilingStripTheme`, `tilingVars`,
  `tilingInteraction`, `tilingConfigFor` (layout numbers from the host's tokens), `PaneButtons`, `PaneGrip`, their icons
  and the pure rules behind them. `@n-uf/hypr-tiling` (`>=26.12.13`) is an optional peer dependency: only this subpath
  needs it.
- **`@n-uf/ledger-ui/blocks`** and `./blocks.css` (new, opt-in): the parts of a dense data table. `useTableFit` drops
  optional columns in order until the rest fits; `createTableStore` and `useTableControls` keep each table's sort and
  column widths in step across the page and its tabs; `ResizeGrip`, `SortGlyph` and `ResetColumnsButton`;
  `measureGridColLeast` for tables built from CSS Grid rows.
- **`DateInput` and `MonthInput`**: `onDraftChange` reports `{ text, valid, dirty }` while someone types
  (`stepPickerDraft` and `classifyPickerDraft` are its rules). A text that could not be committed gets a red border and
  `aria-invalid`.
- **Changed**: Enter in an unchanged date or month field now submits an enclosing form; it used to do nothing. In a
  changed field it still commits or reverts first, without submitting. Escape reverts a changed field. A value the owner
  refuses no longer stays in the field. Spaces around a date are dropped as it is typed or pasted.
- **Tokens**: `--lu-grip` and `--lu-env-{proto,preview,live}-{bg,fg}`.
- **Data tables, polished while the two consuming apps adopted them**:
  - Saved column widths are kept from `16` to `900`, so a narrow column persists; a column without a `spec` still clears
    at the default `48`.
  - Measuring holds under a host's near-zero reduced-motion `transition-duration`, and keeps `transitionend` on cell
    descendants, inline transition longhands and the horizontal `scrollLeft`.
  - `ResizeGrip`'s `currentWidth` is optional. Without it there is no `aria-valuenow`, which WAI-ARIA 1.2 requires on a
    focusable separator (axe-core `aria-required-attr`), so pass it where you have it.
  - `ResetColumnsButton` takes a `title`; `SortGlyph` takes a `hintDir`.
- **Agent skill (`skills/ledger-ui/SKILL.md`)**: data-table notes and a mandatory consumer before/after render-diff gate,
  run with `scripts/render-diff.mjs` (in the repository only, not in the package).

## 26.12.1 — 2026-12-22

Validation release for npm OIDC trusted publishing and SLSA v1 provenance. No runtime or stylesheet changes from
`26.12.0`.

- **Agent skill (`skills/ledger-ui/SKILL.md`)**: fixed the CSS Cascade Level 5 host reset guard to
  `:where(:not([class^="lu-"], [class*=" lu-"]))` (specificity `(0,1,1)` instead of `(0,2,1)`, caught during Spendboard
  adoption) and added the "Build local → Add vs. Skip" governance rubric.
- **Showcase (`apps/web`, unpublished)**: polished `Tiling dashboard` (`Demo` solid amber badge, calm light pool toggle
  chips, legible `CapMeter` amber watch & 45° red hatched over-cap zones, height-filling `Pools & 30d` daily chart,
  4-pane `Rollups` split with stacked `Daily spend` + `Workload breakdown`, balanced 3-pane `Fleet` workspace).

## 26.12.0 — 2026-12-21

First version.

- **`@n-uf/ledger-ui/dates`**: ISO day and month math in UTC, with no React, DOM or locale dependency. Strict validation
  (`2026-02-31` is not a date), day and month shifts, and a Monday-first month grid that always has 42 cells.
- **`@n-uf/ledger-ui/foundations`**: `createLookStore`, `LookProvider` and `useLook` keep a look, a theme and a profile in
  step across the page, its tabs and the operating system, and keep working when browser storage fails.
  `applyInitialLook` and `getLookBootScript` set them before the first paint. The package ships no brand or vendor marks:
  those stay in the app.
- **Stylesheets** `./tokens.css`, `./surfaces.css`, `./controls.css` and `./styles.css` (all three): the 59 shared tokens
  for five looks × Light and Dim on `:root` and any `[data-ledger-scope]`, a `compact` base and an additive `expressive`
  profile (`data-look-profile`), `--lu-*` control, focus, popup and motion tokens, and `.lu-*` surface and control
  classes. Every rule sits in a `ledger.*` cascade layer, below an app's own CSS.
- **`@n-uf/ledger-ui/controls`**: `usePopup` (one tree of open popups: leaf-only Escape, outside press, viewport clamp,
  scope mirroring, reduced motion), `Checkbox`, `Segmented`, `Select`, `DateInput`, `MonthInput` and `LookMenu`, each
  with invariant geometry (no state moves it or its neighbours by more than 0.5px), and their keyboard rules as pure
  functions.
