# Changelog

All notable changes to `@n-uf/ledger-ui` are documented here.

This package uses calendar-aligned versioning (`YY.M.R`), which cannot signal a SemVer "major" bump. The library is in
active development, and any release may include breaking changes. Read the per-release notes below before upgrading: the
version number alone does not flag them.

## 26.12.0 — 2026-12-21

First version.

- **`@n-uf/ledger-ui/dates`**: ISO day and month math in UTC, with no React, DOM or locale dependency. Strict validation
  (`2026-02-31` is not a date), day and month shifts, and a Monday-first month grid that always has 42 cells.
- **`@n-uf/ledger-ui/foundations`**: `createLookStore`, `LookProvider` and `useLook` keep a look, a theme and a profile in
  step across the page, its tabs and the operating system, and keep working when browser storage fails.
  `applyInitialLook` and `getLookBootScript` set them before the first paint. `VENDOR_SVG_PATHS` holds the shared 24×24
  marks for `github`, `blacksmith`, `boat` and `local`.
- **Stylesheets** `./tokens.css`, `./surfaces.css`, `./controls.css` and `./styles.css` (all three): the 59 shared tokens
  for five looks × Light and Dim on `:root` and any `[data-ledger-scope]`, a `compact` base and an additive `expressive`
  profile (`data-look-profile`), `--lu-*` control, focus, popup and motion tokens, and `.lu-*` surface and control
  classes. Every rule sits in a `ledger.*` cascade layer, below an app's own CSS.
- **`@n-uf/ledger-ui/controls`**: `usePopup` (one tree of open popups: leaf-only Escape, outside press, viewport clamp,
  scope mirroring, reduced motion), `Checkbox`, `Segmented`, `Select`, `DateInput`, `MonthInput` and `LookMenu`, each
  with invariant geometry (no state moves it or its neighbours by more than 0.5px), and their keyboard rules as pure
  functions.
