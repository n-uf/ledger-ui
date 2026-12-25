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
| `@n-uf/ledger-ui/foundations` | The look and theme store | React 19 |
| `@n-uf/ledger-ui/controls` | Popup engine, Tooltip, Checkbox, Segmented, Select, DateInput, MonthInput, LookMenu | React 19, `@n-uf/placement` |
| `@n-uf/ledger-ui/chrome` | EnvBadge | React 19 |
| `@n-uf/ledger-ui/chrome/tiling` | The look, buttons and layout numbers of tiling panes | React 19, `@n-uf/hypr-tiling` |
| `@n-uf/ledger-ui/blocks` | Data tables: column fitting, sort and width store, resize grip | React 19 |
| `@n-uf/ledger-ui/styles.css` | Tokens, surfaces and controls (or `tokens.css`, `surfaces.css`, `controls.css` alone) | nothing |
| `@n-uf/ledger-ui/chrome.css`, `tiling.css`, `blocks.css` | The styles of those three, not in `styles.css` | `tokens.css` |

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
