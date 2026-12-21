import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const pkgDir = resolve(import.meta.dirname, "..");
const repo = resolve(pkgDir, "../..");
const manifest = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
const { "./package.json": _, ...layers } = manifest.exports as Record<string, Record<string, string>>;

const files = (pattern: string) =>
  globSync(pattern, { cwd: repo, exclude: (path) => /(^|\/)(node_modules|dist)$/.test(String(path)) }).map((f) =>
    join(repo, f),
  );
const code = files("{packages,apps}/*/src/**/*.{ts,tsx}");
const datesCode = code.filter((file) => file.startsWith(join(pkgDir, "src/dates")));

/** Every module a file names: static and dynamic imports, re-exports and bare imports. */
const importsOf = (file: string) =>
  [...readFileSync(file, "utf8").matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g)].map((m) => m[1]!);
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const name = (file: string) => relative(repo, file);

describe("package manifest", () => {
  it("has no root entry, and publishes the subpaths it develops with", () => {
    expect(Object.keys(manifest.exports)).not.toContain(".");
    expect(Object.keys(manifest.publishConfig.exports)).toEqual(Object.keys(manifest.exports));
    for (const field of ["main", "module", "types", "browser"]) expect(manifest).not.toHaveProperty(field);
  });

  it("offers the source first while developing and never once published", () => {
    for (const [subpath, entry] of Object.entries(layers)) {
      const { "@n-uf/source": source, ...built } = entry;
      expect(Object.keys(entry)[0]).toBe("@n-uf/source");
      expect(existsSync(join(pkgDir, source!)), `${subpath}: ${source}`).toBe(true);
      expect(manifest.publishConfig.exports[subpath]).toEqual(built);
      // The built files are the source file's own output.
      const stem = source!.replace("./src/", "./dist/").replace(/\.tsx?$/, "");
      expect(built).toEqual({ types: `${stem}.d.ts`, import: `${stem}.js` });
    }
    expect(JSON.stringify(manifest.publishConfig)).not.toContain("@n-uf/source");
  });

  it("accepts next year's calendar versions and points at no registry but npmjs", () => {
    expect(manifest.peerDependencies["@n-uf/placement"]).toMatch(/^>=\d+\.\d+\.\d+$/);
    expect(manifest.publishConfig).not.toHaveProperty("registry");
    expect(readFileSync(join(repo, ".npmrc"), "utf8")).not.toMatch(/^[^#]*npm\.pkg\.github\.com/m);
    expect(readFileSync(join(repo, "pnpm-lock.yaml"), "utf8")).not.toContain("npm.pkg.github.com");
  });

  it("keeps stylesheets when a bundler drops unused modules", () => {
    expect(manifest.sideEffects).toEqual(["**/*.css"]);
  });
});

describe("source", () => {
  it("finds the files it checks", () => {
    expect(datesCode.length).toBeGreaterThan(0);
    expect(code.map(name)).toContain("packages/ledger-ui/src/foundations/store.ts");
    expect(importsOf(join(pkgDir, "src/foundations/react.tsx"))).toEqual(["react", "./look.ts", "./store.ts"]);
  });

  it("imports no stylesheet and no tiling", () => {
    for (const file of code) {
      for (const specifier of importsOf(file)) {
        expect(specifier, name(file)).not.toMatch(/\.css(\?|$)/);
        expect(specifier, name(file)).not.toMatch(/^@n-uf\/hypr-tiling(\/|$)/);
      }
    }
    for (const file of files("{package.json,packages/*/package.json,apps/*/package.json}")) {
      expect(readFileSync(file, "utf8"), name(file)).not.toContain("@n-uf/hypr-tiling");
    }
  });

  it("names real files in relative imports, inside the package", () => {
    for (const file of code.filter((f) => f.startsWith(pkgDir))) {
      for (const specifier of importsOf(file).filter((s) => s.startsWith("."))) {
        const target = resolve(dirname(file), specifier);
        expect(existsSync(target), `${name(file)}: ${specifier}`).toBe(true);
        expect(target.startsWith(join(pkgDir, "src/"))).toBe(true);
      }
    }
  });

  it("keeps ./dates free of React, the DOM and the other layers", () => {
    for (const file of datesCode) {
      for (const specifier of importsOf(file)) expect(specifier, name(file)).toMatch(/^\.\/[^/]+$/);
      expect(withoutComments(readFileSync(file, "utf8")), name(file)).not.toMatch(
        /\b(react|react-dom|document|window|navigator|localStorage)\b/i,
      );
    }
  });
});
