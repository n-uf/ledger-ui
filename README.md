# ledger-ui

The monorepo of [`@n-uf/ledger-ui`](packages/ledger-ui): shared foundations for dense ledger and console apps in React.

| Folder | What it is |
|---|---|
| `packages/ledger-ui` | The published library. Subpaths only: `./dates`, `./foundations`, `./controls` and four stylesheets. |
| `packages/typescript-config` | Internal TypeScript presets. |
| `apps/web` | The showcase: the live `/library` (`pnpm --filter web dev`). |
| `scripts` | Versioning, packaging, consumer and showcase checks, and live linking. |

`node scripts/qa.mjs` checks the showcase in a headless browser on port 5446: contrast in all 20 look × theme × profile
states, control stability, the popup tree and the zero-scroll shell, with screenshots in `/tmp/ledger-ui-qa/`. It needs
`playwright-core` (installed here, or `PLAYWRIGHT_CORE_PATH`) and a Chromium (`CHROMIUM_PATH`, or the Playwright cache).

## Develop

Node 22.12 or later and pnpm 10.34.7.

```bash
pnpm install
pnpm check
```

`pnpm check` builds, type-checks, lints, tests and packs. `pnpm pack-smoke` alone installs the packed tarball in an empty
project outside this repository and imports it there.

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
