pnpm monorepo: the library `@n-uf/ledger-ui` (`packages/ledger-ui`) and its showcase (`apps/web`). See `README.md` and
`docs/architecture.md` (canonical glossary, Tier/Layer DAG, invariants → guards, and Build Local → Add vs. Skip rubric).

## Package contract

`packages/ledger-ui/test/boundaries.test.ts` and `scripts/pack-smoke.mjs` hold these (full matrix in `docs/architecture.md`):

- No root `"."` export; subpath Layers only (`./dates`, `./foundations`, `./controls`, `./chrome`, `./chrome/tiling`,
  `./blocks`, `./patterns`, `./patterns/math`). One-way imports: `dates ← foundations ← controls ← chrome ← blocks` and
  `foundations, controls ← patterns`; shared helpers stay private in `src/internal/`.
- `./dates` and `./patterns/math` are pure (no React, no DOM); `./patterns` writes zero inline `style` or `<style>`.
- `./chrome/tiling` is the sole leaf that names optional peer `@n-uf/hypr-tiling` (`>=26.12.13`); zero `@n-uf/motion`
  or `@n-uf/docking` dependencies; no layout god-component (`<Tiles>`).
- Eight flat stylesheets open with the same 7-band `@layer ledger.*` order line; `.lu-*` classes only (no `.s2-*`, no
  `--spent-col`); zero `.css` imports from `.ts`/`.tsx`; relative `src` imports name real files (`.ts`/`.tsx`).
- `"@n-uf/source"` comes first in root `exports` (live linking) and is absent from `publishConfig.exports`.

## Versions and registries

- Calendar versions `YY.M.R`. Never hand-type one: run `pnpm version:bump`. Never publish from a laptop.
- A range on another calendar-versioned package is `>=26.12.17`, never `^26.12.17` (January is `27.1.0`, which a caret
  refuses).
- Lockfiles, here and in consuming apps, resolve `@n-uf/*` from `https://registry.npmjs.org/` only. GitHub Packages is a
  mirror and needs a token even for public packages, so never set `publishConfig.registry` to it.

## Working here

- Local checks (fast & targeted only): `pnpm types`, `pnpm lint`, single Vitest file, `--smoke`/single-case visual check
  against `:5445`, and Mac-vs-Mac `render-diff.mjs`. Run one heavy local job at a time.
- Remote `nuf` burst (`$0/min`, `requires.capabilities: ["free-only"]`, pool `gh-nuf-carrier-public-actions-2cpu`,
  `/opt/projects/.nuf/nuf`, `--by hub-ledger-ui`): declared `nuf.yaml` sets are `quick`, `full`, `qa-smoke`, `qa`,
  `qa-core`, `qa-widgets`, and `qa-shots`. Run full Chromium QA sharded (`qa-core`, `qa-widgets`, `qa-shots`) on the
  `$0` `free-only` pool `gh-nuf-carrier-public-actions-2cpu`. Push the commit to `origin` first, run `--dry-run --json`,
  then `job submit` + a single background `job follow`. Linux `ubuntu-24.04` fonts differ from macOS, so never diff
  Linux snapshots against macOS baselines.
- Never use `git stash`: other sessions share the checkout.
- Change source with an editor, not with `sed` or a scripted rewrite.
- One logical change per commit.
