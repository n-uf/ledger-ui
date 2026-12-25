# @n-uf/ledger-ui

Shared foundations for dense ledger and console apps in React.

> Version numbers are dates (`YY.M.R`), not semantic versions, so any release may break things. Pin an exact version and
> read the [changelog](CHANGELOG.md) before you upgrade.

```bash
pnpm add @n-uf/ledger-ui @n-uf/placement react react-dom
```

The package is ESM only and has no root entry. Import the part you need:

| Import | What it has | Needs |
|---|---|---|
| `@n-uf/ledger-ui/dates` | ISO day and month math | nothing |
| `@n-uf/ledger-ui/foundations` | The look and theme store, media queries, screen reader announcements, link clicks | React 19 |
| `@n-uf/ledger-ui/controls` | Popup engine, Tooltip, Popover, Modal, Drawer, CopyButton, Checkbox, Segmented, Select, DateInput, MonthInput, LookMenu | React 19, `@n-uf/placement` |
| `@n-uf/ledger-ui/chrome` | EnvBadge | React 19 |
| `@n-uf/ledger-ui/chrome/tiling` | The look, buttons and layout numbers of tiling panes | React 19, `@n-uf/hypr-tiling` |
| `@n-uf/ledger-ui/blocks` | Data tables: column fitting, sort and width store, resize grip | React 19 |
| `@n-uf/ledger-ui/patterns` | Small charts: StackedBar, ZonedMeter, SparkBars, SeriesLegend, KpiCard, and chart scrubbing | React 19, `@n-uf/placement` |
| `@n-uf/ledger-ui/patterns/math` | Their geometry: scales, paths, stacks, meters, hit bands, keys | nothing |
| `@n-uf/ledger-ui/styles.css` | Tokens, surfaces and controls (or `tokens.css`, `surfaces.css`, `controls.css` alone) | nothing |
| `@n-uf/ledger-ui/chrome.css`, `tiling.css`, `blocks.css`, `patterns.css` | The styles of those four, not in `styles.css`. `patterns.css` also needs `controls.css` for its tooltips | `tokens.css` |

JavaScript never imports CSS: import the stylesheets yourself, once, at the app's entry. Every rule sits in a
`ledger.*` cascade layer, so your own unlayered CSS always wins. Set `data-look`, `data-theme` and `data-look-profile`
(`compact` or `expressive`) on `<html>` (the look store does it), or on any element with `data-ledger-scope` to show
another look inside the page; popups opened from inside a scope carry its attributes.

## Dates

Days are `"YYYY-MM-DD"` strings and months `"YYYY-MM"`, both in UTC unless a name ends in `Local`.

```ts
import { isValidIsoDate, monthGrid, shiftIsoDate, shiftMonth } from "@n-uf/ledger-ui/dates";

isValidIsoDate("2026-02-31"); // false
shiftIsoDate("2026-12-31", 1); // "2027-01-01"
shiftMonth("2026-12", 1); // "2027-01"
monthGrid(2026, 2).length; // 42, for every month
```

`isValid…` functions return false for bad input and `split…` functions return null. The others throw a `RangeError`, so
check text a user typed before you do math on it.

## Look and theme

A look store holds three settings and mirrors them to attributes on `<html>` for stylesheets to match:

| Setting | Attribute | Values | Remembered |
|---|---|---|---|
| Look | `data-look` | `s2-paper`, `s2-cool`, `s2-ink`, `s2-air`, `s2-ice` | under `lookKey` |
| Theme | `data-theme` | `light`, `dark` | under `themeKey` |
| Profile | `data-look-profile` | `compact`, `expressive` | no, the app sets it |

```tsx
import { createLookStore, LookProvider, useLook } from "@n-uf/ledger-ui/foundations";

const store = createLookStore({ lookKey: "myapp-look", themeKey: "myapp-theme" });

function ThemeButton() {
  const { theme, toggleTheme } = useLook();
  return <button onClick={toggleTheme}>{theme === "dark" ? "Dim" : "Light"}</button>;
}

export function App() {
  return (
    <LookProvider store={store}>
      <ThemeButton />
    </LookProvider>
  );
}
```

- The theme follows the operating system until the user picks one. Pass `defaultTheme: "light"` to turn that off.
- Tabs that use the same keys stay in step. Stores with different keys never affect each other.
- When storage is blocked or full, choices last until the page closes.

Creating the store in the browser sets the attributes at once. If the page paints before your bundle runs, set them
earlier with an inline script in `<head>`, with the same options:

```ts
import { getLookBootScript } from "@n-uf/ledger-ui/foundations";

const script = getLookBootScript({ lookKey: "myapp-look", themeKey: "myapp-theme" });
```

## Tooltips

`Tooltip` gives any one element a tooltip and adds nothing around it: a button, a table row or cell, an SVG group.
`TooltipBreakdown` is content for it: rows of swatch, label, value and detail.

```tsx
import { Tooltip, TooltipBreakdown } from "@n-uf/ledger-ui/controls";

<Tooltip content="Downloads the month as CSV.">
  <button type="button">Export</button>
</Tooltip>;

<Tooltip
  content={
    <TooltipBreakdown
      heading="Dec 21"
      meta="$219.24"
      rows={[
        { swatch: "var(--teal)", label: "Fixed", value: "$148.20", detail: "68%" },
        { swatch: { background: stripes, borderColor: "var(--usage-edge)" }, label: "Usage", value: "$71.04" },
      ]}
      note="Estimated"
    />
  }
>
  <tr tabIndex={0}>…</tr>
</Tooltip>;
```

- The first opens after 350ms, the next one at once; keyboard focus opens it at once too. Touch never does, so say
  nothing in a tooltip that the page does not say elsewhere. Text only: links and buttons belong in a popup.
- Take the element's `title` away, or the browser shows a second tooltip. Development builds warn about it. When an
  element around the trigger has a `title`, put `title=""` on the trigger to keep that one from showing over it. The kit
  never adds it for you.
- Triggers can sit inside a trigger, such as charts in a row: the innermost one shows, and crossing a gap between two
  never flashes the row's.
- On a chart, leave the child out and control it: `open`, `anchorRect={{ x, y, width: 0, height: 0 }}` in viewport
  coordinates, and `anchorRef` for the element whose look it takes. The pointer passes through such a tooltip.
- `side`, `align`, `offset`, `maxWidth`, `interactive`, `disabled` and `group` (`createTooltipGroup`, for other timing)
  are optional. Empty `content` turns it off. `useTooltip` is the same without the component.
- To turn one off for a while, keep `<Tooltip>` mounted and toggle `disabled`. Adding and removing the wrapper remounts
  the trigger, which loses its ref, its focus and its state.
- In dense rows (24px), pass `interactive={false}`: the pointer goes through the card to the next row.
- `side="left"` and `side="right"` go below or above when neither side has the room, as on a phone.
- Escape closes a tooltip before the popup it is in. A popup that opens closes the tooltips outside it.
- A popover or modal of your own that listens on `window` in the capture phase hears Escape and presses before the kit
  does. Let an open tooltip go first with `hasOpenTooltipFor()`, or `hasOpenTooltipFor(element)` for tooltips anchored
  at or inside `element`. `tooltipAnchorOf(event.target)` gives the anchor of the tooltip that was pressed, or null:

```ts
import { hasOpenTooltipFor, tooltipAnchorOf } from "@n-uf/ledger-ui/controls";

const onKeyDown = (event: KeyboardEvent) => {
  if (event.key !== "Escape" || hasOpenTooltipFor()) return;
  close();
};
const onPointerDown = (event: PointerEvent) => {
  const target = tooltipAnchorOf(event.target) ?? event.target;
  if (!(target instanceof Node && panel.contains(target))) close();
};
window.addEventListener("keydown", onKeyDown, true);
window.addEventListener("pointerdown", onPointerDown, true);
```

A controlled tooltip (`open`) with no `onOpenChange`, or whose owner ignores Escape, stays open until that owner closes
it, and `hasOpenTooltipFor` says true until then.

## Popovers, modals and drawers

`Popover` hangs from an anchor and holds what a tooltip can't: links, buttons, a small form. `Modal` is a dialog over the
page. `Drawer` is a panel at its edge, or a column beside its content. Each needs a name (`aria-label` or
`aria-labelledby`).

```tsx
import { Drawer, Modal, Popover } from "@n-uf/ledger-ui/controls";

<Popover open={open} onClose={close} anchorRef={buttonRef} align="center" aria-label="Cap">…</Popover>;

<Modal open={asking} onClose={cancel} busy={saving} initialFocusRef={yesRef} focusKey={step} aria-labelledby="title">
  …
</Modal>;

<Drawer open={row !== null} onClose={closeRow} mode={narrow ? "overlay" : "inline"} portal={false} aria-label="Details">
  …
</Drawer>;
```

- All of them, with popups and tooltips, stand in one stack: whatever opened last is on top, and one Escape closes one
  layer, a tooltip first. Don't listen for Escape yourself. A press outside closes popovers, and a click on a scrim closes
  a dialog once nothing stands on it.
- An overlay on its way out (`--lu-dur-exit`, 110ms) uses up Escape, so a held key never closes what is under it. A test
  that presses Escape twice waits for the first overlay to leave.
- Focus moves in when one opens and back when it closes (`focusReturnRef`, `restoreFocus`). A new `focusKey` moves it in
  again, for a dialog whose next step takes the focused button away.
- `busy` makes Escape and presses outside wait. You can still close it yourself.
- Render them with `open`, not `{open && <Modal …>}`, or they leave without their exit.
- A popover closes once its anchor has scrolled out of sight (`closeOnAnchorLost`). `getAnchorElement` with `focusKey`
  moves one popover along the bars of a chart, and `getAnchorRect` hangs it from a point.
- A popover's `id` is for `aria-controls` on its trigger, and `portalContainer` mounts it somewhere else than the body.
  `remeasureEvent` names events on `window` that place it again, for an anchor that moves without a scroll or a resize.
  `usePopup` takes the last two as well, and its result says in `placed` whether the popup has its first position yet.
- `data-*` props (a `data-testid`, a hook for your CSS) go on the popover, dialog or drawer itself, and on a
  `CopyButton`'s button. The kit's own, such as `data-state`, win.
- A drawer with `portal={false}` stays where it is rendered when `mode` changes, so its fields, focus and scroll stay
  too. Its row needs `overflow: clip` for the slide, and no ancestor with a `transform`. Set its width with
  `--lu-drawer-w`. Without a scrim (`modal={false}`, or inline) the page beside it stays live: name the rows that fill it
  in `outsideIgnore`. An inline drawer closes on an Escape nothing else has used, wherever the focus is.
- Keep a drawer inline while a modal is open above it: one that turns into an overlay then counts as opened last, and
  lands on top of the modal.

## Copying

```tsx
import { CopyButton, FlashLabel, useCopyFlash } from "@n-uf/ledger-ui/controls";

<CopyButton text={token} label="Copy token" onCopy={(ok) => ok || setError("The browser refused.")} />;
```

It says "✓ Copied" in its own place, as wide as the longer label, and tells screen readers. A write that failed says
nothing, so show it from `onCopy`. `useCopyFlash` and `FlashLabel` do the same for an element of your own, and
`copyTextToClipboard` also works on plain HTTP and inside a modal.

## Small helpers

`@n-uf/ledger-ui/foundations` also has `usePhone()` (760px or less) and `useMediaQuery(query)`, both safe on a server,
`announce(message)` for screen readers, and `linkClick(navigate)`: an `onClick` for real links that leaves new tabs,
downloads and other sites to the browser.

`@n-uf/ledger-ui/chrome.css` has `.lu-foot` for a footer strip and `.lu-basis-bar` for a small share bar in it. For parts
with gaps between them, give the bar `background: transparent` and a `gap`, or its track shows through.

## Segmented and look menu

- A `Segmented` option takes an `aria-label` for a short label ("7d", "Last 7 days") and `optionProps` for its button:
  `data-*` hooks, a class, handlers. What the kit sets itself (role, state, focus order, click) cannot be replaced.
- `LookMenu` takes `trigger="icon"` for a square palette button (give it a `title`), and a `footer` for an app's own
  settings under the theme switch.

## Data tables

`useTableFit` drops optional columns, in the order you give, until the rest fits its container; `useTableControls` keeps
the sort and the widths someone dragged. Import `@n-uf/ledger-ui/blocks.css` too.

```tsx
import { createTableStore, ResizeGrip, useTableControls, useTableFit } from "@n-uf/ledger-ui/blocks";

const tables = createTableStore({ storagePrefix: "myapp-tbl:" });

function Costs({ rows }) {
  const t = useTableControls("costs", { store: tables });
  const fit = useTableFit({
    order: ["change", "note"], // note drops first
    neverDrop: ["spend"],
    nameCol: "name", // takes the room that is left
    userWidths: t.widths,
    activeResizeCol: t.activeResizeCol,
    measureKey: rows.length,
  });
  // <div ref={fit.wrapRef}><table ref={fit.tableRef} className={fit.cls} style={fit.style}> …
  // <th data-lu-col="spend" className={fit.colClass("spend")}>, and the same colClass on every cell and <col>
}
```

- Every column in `order` and `neverDrop` needs a header cell with `data-lu-col`. The container has no padding.
- A grip's limits come from the fit: `t.commitWidth(col, width, { minWidth: fit.naturalNeeds[col] })`, and
  `fit.nameMin` for the name column. A width at or below the limit goes back to automatic.
- Name the same table in `<ResetColumnsButton tableId="costs" store={tables} />` anywhere on the page to reset it from
  there. Its optional `title` is the tooltip while the button shows.
- `ResizeGrip`'s `currentWidth` is optional: without it the grip reads the header cell, but has no `aria-valuenow`. A
  focusable separator requires one (WAI-ARIA 1.2; axe-core `aria-required-attr`), so pass it where you can.
- `SortGlyph`'s optional `hintDir` is the way the faint hover mark points on an unsorted column (default `"asc"`).
- Without `useTableFit`, `useHeadWidths(headRef, roomRef, keys)` gives the width each header cell is drawn at, which is
  what a grip should start from when the browser shares out the room. For a table of CSS Grid rows,
  `useGridColMetrics(tableRef, headRef, cols, rowSelector, contentDeps)` gives the least each column needs as well.
  Neither scrolls the page nor leaves a style behind.

## Small charts

Bars, meters, sparkbars, legends and KPI cards, in SVG on the kit's tokens. Import `@n-uf/ledger-ui/patterns.css` too.

```tsx
import { KpiCard, KpiGrid, MeterGroup, MeterRow, SeriesLegend, SparkBars, StackedBar, ZonedMeter } from "@n-uf/ledger-ui/patterns";

<KpiGrid>
  <KpiCard label="Spend" meta="Dec" value="$1,204" visual={<SparkBars aria-label="Daily spend" buckets={days} />}>
    {/* scrolls by itself, and fades while there is more */}
  </KpiCard>
</KpiGrid>;

<MeterGroup>
  <MeterRow
    label="Fleet"
    meter={
      <ZonedMeter
        aria-label="Fleet: 104% of its cap"
        capShare={0.8} // the track; the rest of the width is for the overflow
        segments={[{ id: "spent", x1: 1, tone: "danger" }]}
        overflow={{ share: 0.04 }}
        zones={[{ id: "calm", widthShare: 0.8 }, { id: "near", widthShare: 0.2, tone: "warn" }]}
        marks={[{ id: "today", at: 0.68, kind: "elapsed" }]}
      />
    }
    figure="104%"
    action={<button type="button">Raise</button>}
  />
</MeterGroup>;

<StackedBar aria-label="Basis" segments={[{ id: "posted", value: 212 }, { id: "estimate", value: 64, pattern: "hatch" }]} />;

<SeriesLegend items={pools} hidden={hidden} onHiddenChange={setHidden} />;
```

- Amounts are plain numbers, for drawing only. Keep money as you have it, and format figures yourself.
- Give each part an `id` that stays while its value changes: it then glides to its new width.
- A part takes a `tone` (`accent`, `ok`, `warn`, `danger`, `neutral`, `ink`, `muted`), which follows the look, or any CSS
  `color`. `pattern: "hatch"` and `"stripe"` also read without color.
- Every meter, bar and chart is one image to a screen reader, so name it with its figures. What can be pressed goes in a
  `MeterRow`'s `action`, beside the image.
- `SparkBars` with `renderTooltip` or `onActiveIndexChange` is a Tab stop: arrow, Page, Home and End keys go through it,
  Escape lets go, and each step says its bucket's `ariaValueText`. A bucket with nothing in it answers too.
- A `SeriesLegend` hides a series on a click and shows it alone with Alt or Command. Keep the scale from every series
  (`seriesPeak`), hidden ones too, and nothing else moves. Without `onHiddenChange` it is only text.
- An item of a legend takes a `tooltip`. Pass null, not undefined, while it has none, and its button stays the same element.
- `useChartScrub` does the pointer and the keys for a chart of your own: spread its `surfaceProps`, and pass its
  `anchorRect` to a `<Tooltip interactive={false}>`. `useElementWidth(ref)` gives the width to lay it out in.
- PageUp and PageDown go through time as the arrows do: PageUp a week (7 steps) back, PageDown a week on. That is on
  purpose, and the other way round from a `role="slider"`, where PageUp raises the value.
- A `ZonedMeter` is 8px high; `heightPx` gives a second, quieter one another height, marks and round ends with it. Its
  `overflow` takes any `tone` or a `color`, and `overflowGapPx` sets its gap. `capShare={0}` is a cap of nothing: there is no
  track, and `overflow.share` is then a share of the whole width.
- A meter's fill is a solid SVG shape: a CSS `background`, such as the moving gradient of a shimmer, does not paint on it.
  For a hold that is still active use `pattern: "hatch"`, or animate the `opacity` of a segment's own `className`, and stop
  that under `prefers-reduced-motion: reduce`.
- `SparkBars` leaves a bucket of nothing empty. `zeroBarPx={1}` draws a quiet tick for a `value` of exactly 0, so that it
  reads apart from a bucket with no `value`, of which nothing is known.
- Every pattern, and every item of a legend, puts `data-*` props on its own element, where the kit's own attributes win. All
  but `SeriesSwatch` take a `ref`, and a meter's mark takes a `className`.
- No `style` attribute and no `<style>` element, so a server's HTML shows as it is under `default-src 'self'`.
- A bar, meter or sparkbars fill the width they are given and ask for none, so they never widen a table's column. Give the
  column, or a box that sizes to its content, a width.
- `--lu-chart-bg` is the ground that marks are cut out of (default `--panel`): set it where a chart sits on another color.
  `--lu-kpi-min` is the least width of a KPI card, and `--lu-meter-gap` the gap before a meter's overflow where it has no
  `overflowGapPx`.

`@n-uf/ledger-ui/patterns/math` has the same geometry without React or a browser, for a server, a worker or a test:

```ts
import { monotonePath, niceScale, scrubIndex } from "@n-uf/ledger-ui/patterns/math";

niceScale(87, 5); // { max: 100, step: 20, ticks: [0, 20, 40, 60, 80, 100] }
monotonePath([[0, 0], [30, 30]]); // "M0.0,0.0C10.0,10.0 20.0,20.0 30.0,30.0"
scrubIndex("PageDown", 28, 30); // { action: "move", index: 29 }
```

Its functions accept any number: not-a-number and infinite amounts count as nothing, and no path holds `NaN`.

## High contrast

With `forced-colors: active` the stylesheets draw in system colors what a fill or a shadow says otherwise: chosen
options, checked boxes, invalid fields, panel and dialog edges, resize grips. The patterns keep the colors of their fills,
which are the data, and frame them in system colors. Your own fills need the same.

These rules are in `@layer ledger.*`, so any unlayered rule of yours wins over them. One that takes a border away for a
look (`[data-look="s2-air"] .lu-panel { border: 0 }`) also takes the edge away here. Put it inside
`@media not (forced-colors: active)`, or give the border back under `@media (forced-colors: active)`.

## Tiling panes

`@n-uf/ledger-ui/chrome/tiling` draws [`@n-uf/hypr-tiling`](https://hypr-tiling.n-uf.com/) panes in the kit's look. Add
the package yourself (`pnpm add @n-uf/hypr-tiling`; it is an optional peer dependency) and import
`@n-uf/ledger-ui/tiling.css`.

```tsx
import { createTilingTheme, tilingConfigFor, tilingInteraction, tilingVars } from "@n-uf/ledger-ui/chrome/tiling";

const theme = createTilingTheme({ prefix: "app-t" }); // each slot: "lu-t-head app-t-head"

// <div ref={setHost} className="lu-t-host" style={tilingVars()}>
//   <TilingRenderer theme={theme} config={tilingConfigFor(host, { phone })} interaction={tilingInteraction(phone)}
//     chromeFocusOutline="native" renderTile={…} … />
```

- In `renderTile`, give the pane `lu-t-pane lu-t-surf` and its states (`lu-t-collapsed`, `lu-t-maximized`, `lu-t-grouped`,
  `lu-t-held`, `lu-t-picked`), the title bar `lu-t-head`, the body `lu-t-bodybox`, and put `<PaneButtons>` in the bar.
- Set `chromeFocusOutline="native"`: by default the renderer removes the focus rings the stylesheet draws.
- Call `tilingConfigFor` again when the look or the profile changes: a collapsed pane is as tall as `--ph-h` and two borders.

## License

[PolyForm Perimeter 1.0.1](LICENSE).
