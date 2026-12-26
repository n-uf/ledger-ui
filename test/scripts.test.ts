import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { localLibLinks, viteLinkConfig } from "../scripts/local-lib-links.mjs";

const repo = resolve(import.meta.dirname, "..");
const webDir = join(repo, "apps/web");
const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tree(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "ledger-ui-test-"));
  temps.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  return dir;
}

describe("local-lib-links", () => {
  it("links nothing by default", () => {
    const links = localLibLinks(webDir, repo, "");
    expect(links).toEqual({ enabled: false, root: repo, entries: {}, packages: [], dedupe: [] });
    expect(viteLinkConfig(links)).toEqual({});
  });

  it("links this library's subpaths to their source, by exact name", () => {
    const links = localLibLinks(webDir, repo, repo);
    const src = join(repo, "packages/ledger-ui/src");
    expect(links.entries).toEqual({
      "@n-uf/ledger-ui/dates": join(src, "dates/index.ts"),
      "@n-uf/ledger-ui/foundations": join(src, "foundations/index.ts"),
      "@n-uf/ledger-ui/controls": join(src, "controls/index.ts"),
      "@n-uf/ledger-ui/chrome": join(src, "chrome/index.ts"),
      "@n-uf/ledger-ui/chrome/tiling": join(src, "chrome/tiling/index.ts"),
      "@n-uf/ledger-ui/blocks": join(src, "blocks/index.ts"),
      "@n-uf/ledger-ui/patterns/math": join(src, "patterns/math.ts"),
      "@n-uf/ledger-ui/patterns": join(src, "patterns/index.ts"),
      "@n-uf/ledger-ui/tokens.css": join(src, "styles/tokens.css"),
      "@n-uf/ledger-ui/surfaces.css": join(src, "styles/surfaces.css"),
      "@n-uf/ledger-ui/controls.css": join(src, "styles/controls.css"),
      "@n-uf/ledger-ui/styles.css": join(src, "styles/styles.css"),
      "@n-uf/ledger-ui/chrome.css": join(src, "styles/chrome.css"),
      "@n-uf/ledger-ui/tiling.css": join(src, "styles/tiling.css"),
      "@n-uf/ledger-ui/blocks.css": join(src, "styles/blocks.css"),
      "@n-uf/ledger-ui/patterns.css": join(src, "styles/patterns.css"),
    });
    expect(links.packages).toEqual(["@n-uf/ledger-ui"]);
    expect(links.dedupe).toEqual(["react", "react-dom", "@n-uf/placement", "@n-uf/motion", "@n-uf/hypr-tiling"]);
    const { alias } = viteLinkConfig(links).resolve!;
    const hits = (id: string) => alias.filter(({ find }) => find.test(id)).length;
    expect(["@n-uf/ledger-ui/dates", "@n-uf/ledger-ui/dates/x", "@n-uf/ledger-ui"].map(hits)).toEqual([1, 0, 0]);
  });

  it("prefers the source condition over built output, and keeps one copy of the shared packages", () => {
    const placement = { name: "@n-uf/placement", exports: { ".": "./src/index.ts", "./built": "./dist/built.js" } };
    const lib = tree({
      "packages/kit/package.json": {
        name: "kit",
        exports: {
          ".": { "@n-uf/source": "./src/a.ts", import: "./src/b.ts" },
          "./gone": { "@n-uf/source": "./src/no.ts" },
        },
      },
      "packages/kit/src/a.ts": "",
      "packages/kit/src/b.ts": "",
    });
    const motion = tree({ "packages/placement/package.json": placement, "packages/placement/src/index.ts": "" });
    const installed = Object.fromEntries(
      ["react", "react-dom", "@n-uf/placement"].map((name) => [`node_modules/${name}/package.json`, { name }]),
    );
    const app = tree({ ...installed, "apps/web/package.json": {} });

    const one = localLibLinks(join(app, "apps/web"), app, lib);
    expect(one.entries).toEqual({ kit: join(lib, "packages/kit/src/a.ts") });
    expect(one.dedupe).toEqual(["react", "react-dom", "@n-uf/placement"]);
    // Linked itself, placement is one copy already, and the installed one must not be brought back.
    const both = localLibLinks(join(app, "apps/web"), app, `${lib}, ${motion}`);
    expect(both.packages).toEqual(["kit", "@n-uf/placement"]);
    expect(both.dedupe).toEqual(["react", "react-dom"]);
    expect(() => localLibLinks(tree({ "package.json": {} }), app, lib)).toThrow("react is not installed");
    expect(() => localLibLinks(app, app, app)).toThrow("has no packages/ folder");
  });
});

describe("calendar-version-bump", () => {
  it.each([
    ["26.12.0", "2026-12-21", "26.12.1"],
    ["26.12.9", "2027-01-02", "27.1.0"],
    ["26.9.3", "2026-12-01", "26.12.0"],
  ])("after %s, on %s, proposes %s", (current, today, next) => {
    const env = { ...process.env, CALENDAR_VERSION_CURRENT: current, CALENDAR_VERSION_TODAY: today };
    const out = execFileSync(process.execPath, ["scripts/calendar-version-bump.mjs", "--dry-run"], { cwd: repo, env });
    expect(out.toString().trim()).toBe(next);
  });
});

describe("consumers-check", () => {
  const call = (...args: string[]) =>
    spawnSync(process.execPath, ["scripts/consumers-check.mjs", ...args], { cwd: repo, encoding: "utf8" });

  it("explains itself, plans without creating anything, and refuses an unknown app", () => {
    expect(call("--help")).toMatchObject({ status: 0, stdout: expect.stringContaining("--dry-run") });
    const plan = call("--dry-run");
    expect(plan).toMatchObject({ status: 0, stdout: expect.stringContaining("dry run, nothing created") });
    expect(plan.stdout).toMatch(/^spendboard: .*\nnuf-ui: /);
    expect(call("--only", "nobody")).toMatchObject({ status: 2 });
    expect(call("--nope")).toMatchObject({ status: 2 });
  });
});
