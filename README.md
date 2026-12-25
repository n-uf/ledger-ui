# ledger-ui

The monorepo of [`@n-uf/ledger-ui`](packages/ledger-ui): shared foundations for dense ledger and console apps in React.

| Folder | What it is |
|---|---|
| `docs/architecture.md` | Canonical architecture guide: glossary (Tier, Layer, CSS layer, Look/Theme/Profile, Guard/Gate), Layer DAG, invariants → guards, and Build Local → Add vs. Skip rubric. |
| `packages/ledger-ui` | The published library. Subpaths only: `./dates`, `./foundations`, `./controls`, `./chrome`, `./chrome/tiling`, `./blocks`, `./patterns`, `./patterns/math` and eight stylesheets. |
| `packages/typescript-config` | Internal TypeScript presets. |
| `apps/web` | The showcase: the live `/library` (`pnpm --filter web dev`). |
| `scripts` | Versioning, packaging, consumer and showcase checks, and live linking. |

For the package's Tier/Layer boundaries, invariants, and enforcing guards, read [`docs/architecture.md`](docs/architecture.md).

`node scripts/qa.mjs` checks the showcase in a headless browser on port 5446: contrast in all 20 look × theme × profile
states, control stability, the popup tree, the patterns, forced colors and the zero-scroll shell, with screenshots in `/tmp/ledger-ui-qa/`. It needs
`playwright-core` (installed here, or `PLAYWRIGHT_CORE_PATH`) and a Chromium (`CHROMIUM_PATH`, or the Playwright cache).

`node scripts/render-diff.mjs <before-dir> <after-dir> --out <dir>` compares two such folders: every pixel, and the boxes,
styles, table columns and overflow of the shots that have a JSON snapshot beside them. The head of the script lists its
options; `node --test scripts/render-diff.test.mjs` tests it.

## Agent skill

[`skills/ledger-ui/SKILL.md`](skills/ledger-ui/SKILL.md) is the skill an AI coding agent loads to use, extend and verify
this kit: adopt it in a host app, design and extend it, develop and verify a new element. The showcase reads it live at
`/library/skill` (a playbook view, the raw file and a one-click copy) and serves the same file raw at `/SKILL.md`.
Install it by copying or symlinking the folder into the agent's skills directory, for example
`ln -s "$PWD/skills/ledger-ui" ~/.claude/skills/ledger-ui`.

## Develop

Node 22.12 or later and pnpm 10.34.7.

```bash
pnpm install
pnpm check
```

`pnpm check` builds, type-checks, lints, tests and packs. `pnpm pack-smoke` alone installs the packed tarball in two empty
projects outside this repository, one without `@n-uf/hypr-tiling` and one with it, and imports it there; a third has the
package alone, and runs `./patterns/math` in plain Node.

## Use the live source in an app

`scripts/local-lib-links.mjs` points an app at the TypeScript source of a sibling checkout, so edits hot-reload without a
release. It is off unless `LOCAL_LIB_REPOS` is set:

```bash
LOCAL_LIB_REPOS=/path/to/ledger-ui pnpm dev
```

`node scripts/consumers-check.mjs --help` explains the check that type-checks the consuming apps against this checkout.

## Versions and releases

Versions are calendar versions, `YY.M.R`, not SemVer. A release PR runs `pnpm version:bump` and adds a
[changelog](packages/ledger-ui/CHANGELOG.md) entry; merging it to `main` publishes through
`.github/workflows/release.yml`.

## License

[PolyForm Perimeter 1.0.1](LICENSE).
