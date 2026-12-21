# ledger-ui

The monorepo of [`@n-uf/ledger-ui`](packages/ledger-ui): shared foundations for dense ledger and console apps in React.

| Folder | What it is |
|---|---|
| `packages/ledger-ui` | The published library. Subpaths only: `./dates`, `./foundations`. |
| `packages/typescript-config` | Internal TypeScript presets. |
| `apps/web` | The showcase (a placeholder for now). |
| `scripts` | Versioning, packaging and consumer checks, and live linking. |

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
