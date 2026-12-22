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
| `@n-uf/ledger-ui/foundations` | The look and theme store, vendor marks | React 19 |
| `@n-uf/ledger-ui/controls` | Popup engine, Checkbox, Segmented, Select, DateInput, MonthInput, LookMenu | React 19, `@n-uf/placement` |
| `@n-uf/ledger-ui/styles.css` | Tokens, surfaces and controls (or `tokens.css`, `surfaces.css`, `controls.css` alone) | nothing |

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

This version ships no stylesheet: it sets the attributes, and your CSS reads them.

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

## License

[PolyForm Perimeter 1.0.1](LICENSE).
