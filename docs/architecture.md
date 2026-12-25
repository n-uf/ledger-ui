# Architecture

**What this page is.** The single-source architecture guide for `@n-uf/ledger-ui`: the canonical glossary, the cross-repo
Tier and internal Layer DAG, the CSS cascade and token model, every core invariant mapped to its executable guard, and
the promotion rubric for deciding whether a new element belongs in the kit or in a host app. Consumer adoption recipes
and step-by-step verification live in [`skills/ledger-ui/SKILL.md`](../skills/ledger-ui/SKILL.md).

## Canonical glossary

| Term | Meaning | Values / Scope |
| --- | --- | --- |
| **Tier** | Cross-repo ownership boundary across the n-uf stack. | **Tier 0** pure engines (`@n-uf/motion`, `@n-uf/placement`, `@n-uf/docking`); **Tier 1** structural shells & logic (`@n-uf/hypr-tiling`, `stem`, `doodl`); **Tier 2** UI kits (**Dossier family** `dynia` / `kavun` / `harbuz` vs. **Ops / Ledger family** `@n-uf/ledger-ui`); **Tier 3** host apps (`Spendboard`, `nuf-ui`). |
| **Layer** | Internal subpath layer inside `@n-uf/ledger-ui`. | `Foundations → Controls → Chrome → Blocks → Patterns`, plus pure `./dates`, pure `./patterns/math`, the tiling leaf `./chrome/tiling`, and private `src/internal/` (shared helpers, never exported). |
| **CSS layer** | Cascade band in the lockstep 7-layer `@layer` order line that opens all eight stylesheets. | `ledger.tokens`, `ledger.profiles`, `ledger.surfaces`, `ledger.controls`, `ledger.chrome`, `ledger.blocks`, `ledger.patterns`. |
| **Look / Theme / Profile** | Visual axes mirrored onto `<html>` and `[data-ledger-scope]`. | **Look** (`data-look`): `s2-paper` \| `s2-cool` \| `s2-ink` \| `s2-air` \| `s2-ice`; **Theme** (`data-theme`): `light` \| `dark`; **Profile** (`data-look-profile`): `compact` (base) \| `expressive` (additive). |
| **Guard / Gate** | Executable check enforcing an architectural or visual invariant. | `packages/ledger-ui/test/boundaries.test.ts`, `scripts/pack-smoke.mjs`, `scripts/qa.mjs`, `scripts/render-diff.mjs`. |

## Cross-repo Tiers

Lower Tiers own mechanics; Tier 2 (`@n-uf/ledger-ui`) owns tokens, surfaces, accessible controls, data-table blocks,
and strict-CSP small charts; Tier 3 host apps own layouts, panes, domain views, brand marks, and app-specific palettes.

| Tier | Packages / Apps | Owns | Knows nothing of |
| --- | --- | --- | --- |
| **Tier 0** | `@n-uf/motion`, `@n-uf/placement`, `@n-uf/docking` | Pure time/springs/gestures, geometry & popup placement, window docking state. | Kit tokens, `.lu-*` surfaces, host domain models. |
| **Tier 1** | `@n-uf/hypr-tiling`, `stem`, `doodl` | Structural shells, tiling layout & drag chrome, canvas/drawing logic. | Kit colors, `.lu-*` skins, host business rules. |
| **Tier 2** | `@n-uf/ledger-ui` (Ops / Ledger family); `dynia`, `kavun`, `harbuz` (Dossier family) | Tokens, `.lu-*` surfaces, controls, overlay stack, tiling skin, table fit, strict-CSP small charts. | App routes, domain nouns, third-party vendor marks, tiling layout controllers. |
| **Tier 3** | `Spendboard`, `nuf-ui` | Product views, `TilingRenderer` layouts & panes, domain palettes (`--v-*`, `--spent-col`), brand marks. | Internal kit helpers (`src/internal/`). |

## Internal Layer DAG & packaging

```mermaid
flowchart LR
  internal["src/internal/ (private)"]
  dates["./dates (pure)"]
  foundations["./foundations"]
  controls["./controls"]
  chrome["./chrome"]
  tiling["./chrome/tiling (optional @n-uf/hypr-tiling)"]
  blocks["./blocks"]
  patterns["./patterns"]
  math["./patterns/math (pure)"]
  internal --> foundations
  internal --> controls
  internal --> chrome
  internal --> blocks
  internal --> patterns
  dates --> controls
  dates --> chrome
  dates --> blocks
  foundations --> controls
  foundations --> chrome
  foundations --> blocks
  foundations --> patterns
  controls --> patterns
  chrome --> tiling
  chrome --> blocks
  math --> patterns
```

- **No root `"."` export.** Every Layer is its own subpath so an app importing an earlier Layer never pulls in a later
  Layer's dependencies. `"@n-uf/source"` comes first in root `exports` (for live linking via `scripts/local-lib-links.mjs`)
  and is absent from `publishConfig.exports`.
- **One-way Layer imports.** `dates ← foundations ← controls ← chrome ← blocks`, and `foundations, controls ← patterns`.
  `src/internal/` sits beneath all Layers and is never exported or re-exported. Foundations, Chrome, and Blocks need React
  alone and never import `controls`, which brings `react-dom` and `@n-uf/placement`.
- **Isolated optional peer.** `@n-uf/hypr-tiling` (`>=26.12.13`) is an optional peer named exclusively inside
  `./chrome/tiling`; nothing else in the package—including `./chrome`, `./blocks`, and every other `.d.ts`—may name or
  import it.
- **Zero motion or docking dependencies.** `@n-uf/ledger-ui` has no dependency on `@n-uf/motion` or `@n-uf/docking`.
- **Zero CSS imports from TS/TSX.** Host apps import stylesheets directly so cascade order never depends on a bundler.
  All eight stylesheets open with the identical 7-layer `@layer` order line, keep every rule inside a `ledger.*` band,
  and use `.lu-*` classes only.

| Subpath | Layer / Kind | Allowed internal imports | Runtime peers |
| --- | --- | --- | --- |
| `./dates` | Pure calendar math | `./*` only (no React, no DOM) | none |
| `./foundations` | Foundations | `internal/*` | `react` |
| `./controls` | Controls | `internal/*`, `dates/*`, `foundations/*` | `react`, `react-dom`, `@n-uf/placement` |
| `./chrome` | Chrome | `internal/*`, `dates/*`, `foundations/*` | `react` |
| `./chrome/tiling` | Chrome leaf | `internal/dom.ts`, `chrome/*` | `react`, `@n-uf/hypr-tiling` (optional) |
| `./blocks` | Blocks | `internal/*`, `dates/*`, `foundations/*`, `chrome/*` | `react` |
| `./patterns` | Patterns | `internal/dom.ts`, `foundations/*`, `controls/*` | `react`, `@n-uf/placement` |
| `./patterns/math` | Pure chart math | none (no React, no DOM) | none |
| `./{tokens,surfaces,controls,styles}.css` | Base CSS layers | `styles.css` imports `tokens`, `surfaces`, `controls` | none |
| `./{chrome,tiling,blocks,patterns}.css` | Opt-in CSS layers | `ledger.chrome`, `ledger.blocks`, `ledger.patterns` | `tokens.css` (`patterns.css` + `controls.css`) |

## CSS cascade, tokens & runtime invariants

- **Tokens & scopes.** `packages/ledger-ui/src/styles/tokens.css` declares 59 shared semantic tokens plus `--lu-*`
  control, focus, tooltip, grip, badge, z-index, and motion tokens once in the base block, mirroring every rule across
  `:root` and `[data-ledger-scope]`. `compact` is the base; `expressive` is additive.
- **Unlayered host wins.** Every kit rule sits inside `@layer ledger.*`, so unlayered host CSS wins over the kit. Host
  element resets must guard `.lu-*` with `:where(:not([class^="lu-"], [class*=" lu-"]))` to preserve `(0,1,1)` specificity.
- **Single overlay stack & pure tooltips.** `packages/ledger-ui/src/controls/overlay-stack.ts` and
  `packages/ledger-ui/src/controls/overlay.ts` own z-order (`--lu-z-popup: 200` + `2n`), containment, Escape, focus
  return, and scroll lock using `role="dialog"` in a portal (never `<dialog>.showModal()`).
  `packages/ledger-ui/src/controls/tooltip-model.ts` holds tooltip timing and nesting as a pure, clock-free reducer
  (`--lu-z-tooltip: 300`) asked before overlays on Escape.
- **Strict-CSP small charts.** `./patterns` writes zero inline `style` attributes or `<style>` tags; geometry goes in
  SVG attributes via `packages/ledger-ui/src/patterns/svg.ts`, and animated bar fills use `<rect>` clipped by
  `<clipPath><rect>` (never animated nested `<svg>` widths). Pure geometry lives in `packages/ledger-ui/src/patterns/math.ts`.
- **Tiling skin rules.** `packages/ledger-ui/src/styles/tiling.css` sets `.lu-t-head` to `--ph-h`, uses
  `filter: drop-shadow(...)` on `.lu-t-lifted` (never `box-shadow`), keeps `dragChrome.dropTarget` empty, and draws focus
  rings only on `:focus-visible`.

## Invariants & enforcing guards

Every architectural rule is backed by an executable guard. Change a rule only alongside its guard.

| Invariant | What it guarantees | Enforcing guard(s) |
| --- | --- | --- |
| **Packaging & Layer DAG** | No root entry, `@n-uf/source` dev-only, acyclic one-way Layer imports, zero CSS imports from TS/TSX, `./dates` and `./patterns/math` compile without DOM, `@n-uf/hypr-tiling` isolated to `./chrome/tiling`, zero `@n-uf/motion` dep, tarball smoke install with and without tiling plus plain-Node math import. | `packages/ledger-ui/test/boundaries.test.ts`, `scripts/pack-smoke.mjs`, `packages/ledger-ui/tsconfig.dates.json`, `packages/ledger-ui/tsconfig.patterns-math.json` |
| **Vendor-free & `.lu-*` namespace** | Zero third-party vendor names or logo paths in package, showcase, skill, QA, and docs; `.lu-*` classes only, no `.s2-*`, no `--spent-col`; every cited architecture path exists on disk. | `packages/ledger-ui/test/boundaries.test.ts` |
| **Look store & strict-CSP boot** | 59 shared tokens + `--lu-*` tokens declared once and mirrored on `:root` and `[data-ledger-scope]`; cross-tab sync, storage fallback, and flash-free boot via `applyInitialLook` or `getLookBootScript`. | `packages/ledger-ui/test/look-store.test.ts`, `packages/ledger-ui/test/boundaries.test.ts`, `scripts/qa.mjs` |
| **Single `OverlayStack` & pure tooltip reducer** | One stack owns z-order, containment, Escape, focus return, and scroll lock; tooltip timing and nesting live in a pure, clock-free reducer asked before overlays on Escape. | `packages/ledger-ui/src/controls/overlay-stack.ts`, `packages/ledger-ui/src/controls/tooltip-model.ts`, `packages/ledger-ui/test/overlay-stack.test.ts`, `packages/ledger-ui/test/tooltip-model.test.ts`, `scripts/qa.mjs` |
| **Geometry, `5×2` contrast, `forced-colors` & motion** | State changes move controls `<= 0.5px`; `>= 4.5:1` text and `>= 3:1` interactive edge/chart contrast across all 20 Look × Theme × Profile states; `@media (forced-colors: active)` edges with `0` `!important` in component sheets (`!important` only in `packages/ledger-ui/src/styles/blocks.css` for measurement); `prefers-reduced-motion` zeroes `--lu-dur-*` tokens. | `packages/ledger-ui/test/patterns-ui.test.tsx`, `packages/ledger-ui/test/boundaries.test.ts`, `scripts/qa.mjs` |
| **Data-table fit, store & controls** | Persisted column widths, natural-need measurement without clobbering host transitions or `scrollLeft`, responsive column dropping, and accessible resize grips. | `packages/ledger-ui/test/table-fit.test.ts`, `packages/ledger-ui/test/table-store.test.ts`, `packages/ledger-ui/test/table-controls.test.tsx`, `scripts/qa.mjs` |
| **Strict-CSP small charts & SVG clips** | Zero inline `style` or `<style>` in `./patterns`; geometry in SVG attributes; bar fills use `<rect>` cut by `<clipPath><rect>` with finite pure math and keyboard scrubbing. | `packages/ledger-ui/src/patterns/svg.ts`, `packages/ledger-ui/test/patterns-math.test.ts`, `packages/ledger-ui/test/patterns-ui.test.tsx`, `test/pattern-pages.test.ts`, `scripts/qa.mjs` |
| **Consumer visual parity gate** | Paired before/after PNG + DOM geometry/style diff on frozen deterministic fixtures (`0` unexplained diffs, `0` unused ledger entries) before publishing consumer-visible changes. | `scripts/render-diff.mjs`, `scripts/render-diff.test.mjs` |

## Build Local → Add vs. Skip (Rule of Two)

When a Tier 3 host app needs a UI element that is not yet in `@n-uf/ledger-ui`:

1. **Check Tier 0–1 first.** `@n-uf/motion` owns motion, `@n-uf/placement` owns geometry and popups, `@n-uf/docking` owns
   docking, and `@n-uf/hypr-tiling` owns tiling panes. Never re-implement lower-Tier mechanics in Tier 2 or Tier 3.
2. **Build local in Tier 3 first.** Never block a product feature on a kit release. Compose shipped `.lu-*` primitives
   and semantic tokens (`--paper`, `--panel`, `--hair`, `--hair2`, `--ink`, `--ink2`, `--mute`, `--r-*`, `--lu-dur-*`,
   `--lu-ease`) under an app-local class prefix (never `.lu-*`), guard unlayered host resets with
   `:where(:not([class^="lu-"], [class*=" lu-"]))`, and verify across all 5 Looks × Light/Dim.
3. **Add (promote) to `@n-uf/ledger-ui` only when all four gates pass:**
   - **Rule of Two:** needed by both consuming apps (or fills a clear foundational gap in a shipped Layer). Do not
     pre-extract single-app experiments.
   - **Domain-agnostic & vendor-free:** zero product nouns (no billing cycles, vCPU, e-stop, readers) and zero
     third-party vendor names or marks.
   - **Non-trivial invariant worth centralizing:** ARIA/keyboard rules, overlay-stack focus/containment, `<= 0.5px`
     geometry stability, `5×2` contrast parity, or resize/fit math that would drift if copied twice.
   - **Full graduation bar:** Council 2-round gate (for new public concepts or subpaths) → pure logic + unit/property
     tests → `/library` live specimen (`apps/web/src/catalogue.ts`) + `scripts/qa.mjs` checks → cross-family review →
     `LOCAL_LIB_REPOS` consumer verification (`scripts/consumers-check.mjs`) + `scripts/render-diff.mjs` → wave-boundary
     CalVer release.
4. **Skip (keep in Tier 3 permanently):** product-domain views and widgets (app headers, footers, settings, domain
   analytics), app-specific tiling layout controllers (`Tiles`, `GuardrailsTiles`, `MetricsTiles` — never a
   god-component `<Tiles>`), third-party marks and app-specific palettes (`--v-*`, `--spent-col`, `--cat-*`), and thin
   15–30 line tokenized CSS compositions where a generic component adds more prop surface than value.

## Councils

- **Tier 2 (`@n-uf/ledger-ui`):** consult `Ledger UI · Council` before introducing a new public subpath, Layer contract,
  token axis, or cross-app pattern.
- **Tier 0–1 (engines & tiling):** consult `Motion & placement (libraries + lab) · Council` when a question touches
  `@n-uf/motion`, `@n-uf/placement`, `@n-uf/docking`, or `@n-uf/hypr-tiling` ownership.
