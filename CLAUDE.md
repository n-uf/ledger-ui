pnpm monorepo: the library `@n-uf/ledger-ui` (`packages/ledger-ui`) and its showcase (`apps/web`). See README.md.

## Package contract

`packages/ledger-ui/test/boundaries.test.ts` and `scripts/pack-smoke.mjs` hold these.

- No root `"."` export. Every layer is its own subpath (`./dates`, `./foundations`, `./controls`, `./chrome`,
  `./blocks`), so a later layer's dependencies never reach an app that uses an earlier one. Layers import one way:
  `dates ← foundations ← controls ← chrome ← blocks`. What several layers share is in `src/internal/`, which no entry
  exports. `./foundations`, `./chrome` and `./blocks` need React alone, so none of them imports from `controls`, which
  brings `react-dom` and `@n-uf/placement`.
- `./chrome/tiling` is a leaf: the only code that names `@n-uf/hypr-tiling` (an optional peer, `>=26.12.13`), and nothing
  else in the package imports it, `./chrome` and `./blocks` included. No other built file, `.d.ts` included, may name it.
- Stylesheets are flat subpaths (`./tokens.css`, `./surfaces.css`, `./controls.css`, `./styles.css`, and the opt-in
  `./chrome.css`, `./tiling.css` and `./blocks.css`, which `styles.css` never includes). Each opens with the `@layer ledger.*` order line
  and keeps every rule inside a `ledger.*` layer; classes are `.lu-*` only, with no `.s2-*` and no `--spent-col`.
- `"@n-uf/source"` comes first in each entry of the root `exports` (live linking reads it) and is absent from
  `publishConfig.exports`, which replaces `exports` in the tarball.
- No `.ts` or `.tsx` file imports `.css`. Apps import stylesheets themselves, so cascade order never depends on a bundler.
- `./dates` is pure: no React, no DOM, no import from another layer.
- No layout component (`<Tiles>`): an app keeps its own renderer, layouts and panes. The private showcase (`apps/web`)
  pins `@n-uf/hypr-tiling` to an exact version.
- Relative imports inside `src` name the real file (`./iso.ts`); the build rewrites them to `.js`.

## Versions and registries

- Calendar versions `YY.M.R`. Never hand-type one: run `pnpm version:bump`. Never publish from a laptop.
- A range on another calendar-versioned package is `>=26.12.17`, never `^26.12.17`: January is `27.1.0`, which a caret
  refuses.
- Lockfiles, here and in the consuming apps, resolve `@n-uf/*` from `https://registry.npmjs.org/` only. GitHub Packages
  is a mirror and needs a token even for public packages, so never set `publishConfig.registry` to it.

## Working here

- Local checks (fast & targeted only): `pnpm types`, `pnpm lint`, single Vitest file, `--smoke`/single-case visual check
  against `:5445`, and Mac-vs-Mac `render-diff.mjs`. Run one heavy local job at a time.
- Remote `nuf` burst (`$0/min`, `requires.capabilities: ["free-only"]`, pool `gh-nuf-carrier-public-actions-2cpu`,
  `/opt/projects/.nuf/nuf`, `--by hub-ledger-ui`): `full`, `qa-smoke`, `qa`. Push the commit to `origin` first, run
  `--dry-run --json`, then `job submit` + a single background `job follow`. Note that Linux `ubuntu-24.04` fonts differ
  from macOS, so never diff Linux snapshots against macOS baselines.
- Never use `git stash`: other sessions share the checkout.
- Change source with an editor, not with `sed` or a scripted rewrite.
- One logical change per commit.
