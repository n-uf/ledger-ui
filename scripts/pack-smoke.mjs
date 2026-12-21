// Packs @n-uf/ledger-ui, installs the tarball in an empty project outside this repository, and imports and type-checks
// it there. Linked checkouts run the TypeScript source; this is the check that the published files work without it.
//
// Usage: node scripts/pack-smoke.mjs

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const NAME = "@n-uf/ledger-ui";

/** Every runtime export, by subpath. A name added to or dropped from the public API changes this list. */
const EXPECTED = {
  "./dates": [
    "MONTHS_SHORT",
    "currentMonthLocal",
    "currentMonthUtc",
    "formatIsoMonth",
    "isValidIsoDate",
    "isValidIsoMonth",
    "monthGrid",
    "monthLabel",
    "shiftIsoDate",
    "shiftMonth",
    "splitIsoDate",
    "splitIsoMonth",
    "todayIsoLocal",
    "todayIsoUtc",
  ],
  "./foundations": [
    "LOOK_IDS",
    "LOOK_PROFILE_IDS",
    "LookProvider",
    "THEME_IDS",
    "applyInitialLook",
    "createLookStore",
    "getLookBootScript",
    "isLookId",
    "isLookProfileId",
    "isThemeId",
    "useLook",
  ],
};

const CONSUMER_MJS = `
import assert from "node:assert/strict";
const expected = ${JSON.stringify(EXPECTED)};
for (const [subpath, names] of Object.entries(expected)) {
  const module = await import("${NAME}" + subpath.slice(1));
  assert.deepEqual(Object.keys(module).sort(), [...names].sort(), subpath);
}
const { shiftIsoDate, monthGrid } = await import("${NAME}/dates");
assert.equal(shiftIsoDate("2026-12-31", 1), "2027-01-01");
assert.equal(monthGrid(2026, 2).length, 42);
const { createLookStore } = await import("${NAME}/foundations");
const store = createLookStore({ lookKey: "smoke-look" });
store.setLook("s2-ink");
assert.deepEqual(store.getSnapshot(), { look: "s2-ink", theme: "light", profile: "compact" });
await assert.rejects(import("${NAME}"), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
`;

const CONSUMER_TS = `
import { type MonthGridCell, monthGrid, splitIsoDate } from "${NAME}/dates";
import { createLookStore, type LookState, type LookStore, useLook } from "${NAME}/foundations";
export const cells: readonly MonthGridCell[] = monthGrid(2026, 2);
export const year: number | undefined = splitIsoDate("2026-02-01")?.year;
export const store: LookStore = createLookStore({ defaultTheme: "light", profile: "expressive" });
export const state: LookState = store.getSnapshot();
export const use: () => LookState = () => useLook(store);
// @ts-expect-error a look that does not exist: fails to compile only if the types really resolved
store.setLook("s2-none");
`;

const tmp = mkdtempSync(join(tmpdir(), "ledger-ui-pack-smoke-"));
try {
  run("pnpm", ["--dir", "packages/ledger-ui", "pack", "--pack-destination", tmp], root);
  const tarballs = readdirSync(tmp).filter((file) => file.endsWith(".tgz"));
  check(tarballs.length === 1, `one tarball expected, found ${tarballs.length}`);
  const tarball = join(tmp, tarballs[0]);

  const unpacked = join(tmp, "unpacked");
  mkdirSync(unpacked);
  run("tar", ["-xzf", tarball, "-C", unpacked], root);
  const files = join(unpacked, "package");
  const text = readFileSync(join(files, "package.json"), "utf8");
  const manifest = JSON.parse(text);
  check(!text.includes("@n-uf/source"), 'the published manifest still has the "@n-uf/source" condition');
  check(
    !text.includes('"workspace:') || !dependsOnWorkspace(manifest),
    "the published manifest has a workspace: range",
  );
  check(!("." in manifest.exports), 'the published manifest exports a root "."');
  const layers = Object.keys(manifest.exports).filter((subpath) => subpath !== "./package.json");
  check(same(layers, Object.keys(EXPECTED)), `unexpected subpaths: ${layers.join(", ")}`);
  for (const subpath of layers) {
    for (const condition of ["types", "import"]) {
      const target = manifest.exports[subpath][condition];
      check(target && existsSync(join(files, target)), `${subpath} "${condition}" points at a missing file: ${target}`);
    }
  }
  for (const file of ["LICENSE", "README.md", "CHANGELOG.md"]) {
    check(existsSync(join(files, file)), `the tarball has no ${file}`);
  }

  // The versions this workspace already installed, so a warm pnpm store needs no download.
  const versions = Object.fromEntries(
    ["react", "react-dom", "@types/react", "@n-uf/placement"].map((name) => [name, installedVersion(name)]),
  );
  const cold = join(tmp, "consumer");
  mkdirSync(cold);
  write(cold, "package.json", {
    name: "cold-consumer",
    private: true,
    type: "module",
    dependencies: { [NAME]: `file:${tarball}`, ...versions },
  });
  write(cold, "tsconfig.json", {
    compilerOptions: { module: "NodeNext", strict: true, noEmit: true, types: [], lib: ["ES2023", "DOM"] },
    include: ["consumer.ts"],
  });
  writeFileSync(join(cold, "consumer.mjs"), CONSUMER_MJS);
  writeFileSync(join(cold, "consumer.ts"), CONSUMER_TS);
  writeFileSync(join(cold, ".npmrc"), readFileSync(join(root, ".npmrc")));
  run(
    "pnpm",
    ["install", "--ignore-workspace", "--prefer-offline", "--ignore-scripts", "--strict-peer-dependencies"],
    cold,
  );
  run(process.execPath, ["consumer.mjs"], cold);
  // Without skipLibCheck, so an error inside the published .d.ts files counts.
  run(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.json"], cold);

  const size = readdirSync(files, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).length;
  console.log(
    `pack-smoke: PASS ${manifest.name}@${manifest.version}: ${size} files, ${layers.join(" and ")} import cold`,
  );
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

function run(command, args, cwd) {
  try {
    execFileSync(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  } catch (error) {
    console.error(`${error.stdout ?? ""}${error.stderr ?? ""}`);
    throw new Error(`pack-smoke: failed: ${command} ${args.join(" ")}`);
  }
}

function check(ok, message) {
  if (!ok) throw new Error(`pack-smoke: ${message}`);
}

function same(a, b) {
  return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
}

function dependsOnWorkspace({ dependencies, peerDependencies, optionalDependencies }) {
  return Object.values({ ...dependencies, ...peerDependencies, ...optionalDependencies }).some((range) =>
    range.startsWith("workspace:"),
  );
}

function installedVersion(name) {
  const file = join(root, "packages/ledger-ui/node_modules", name, "package.json");
  return JSON.parse(readFileSync(file, "utf8")).version;
}

function write(dir, file, json) {
  writeFileSync(join(dir, file), JSON.stringify(json, null, 2));
}
