# Changelog

All notable changes to `@n-uf/ledger-ui` are documented here.

This package uses calendar-aligned versioning (`YY.M.R`), which cannot signal a SemVer "major" bump. The library is in
active development, and any release may include breaking changes. Read the per-release notes below before upgrading: the
version number alone does not flag them.

## 26.12.0 — unreleased

First version.

- **`@n-uf/ledger-ui/dates`**: ISO day and month math in UTC, with no React, DOM or locale dependency. Strict validation
  (`2026-02-31` is not a date), day and month shifts, and a Monday-first month grid that always has 42 cells.
- **`@n-uf/ledger-ui/foundations`**: `createLookStore`, `LookProvider` and `useLook` keep a look, a theme and a profile in
  step across the page, its tabs and the operating system, and keep working when browser storage fails.
  `applyInitialLook` and `getLookBootScript` set them before the first paint.
