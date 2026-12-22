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
const libCode = code.filter((file) => file.startsWith(join(pkgDir, "src/")));
const layerCode = (layer: string) => code.filter((file) => file.startsWith(join(pkgDir, "src", layer, "/")));
const datesCode = layerCode("dates");
const styles = files("packages/ledger-ui/src/styles/*.css");
const LAYER_LINE =
  "@layer ledger.tokens, ledger.profiles, ledger.surfaces, ledger.controls, ledger.chrome, ledger.blocks;";
const CSS_FILES = ["controls.css", "styles.css", "surfaces.css", "tokens.css"];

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
      if (subpath.endsWith(".css")) {
        // A stylesheet ships as itself, copied to dist/styles.
        expect(source).toBe(`./src/styles${subpath.slice(1)}`);
        expect(built).toEqual({ default: `./dist/styles${subpath.slice(1)}` });
        continue;
      }
      // The built files are the source file's own output.
      const stem = source!.replace("./src/", "./dist/").replace(/\.tsx?$/, "");
      expect(built).toEqual({ types: `${stem}.d.ts`, import: `${stem}.js` });
    }
    expect(JSON.stringify(manifest.publishConfig)).not.toContain("@n-uf/source");
  });

  it("exports the three layers and the four flat stylesheets, nothing else", () => {
    expect(Object.keys(layers).sort()).toEqual(
      ["./controls", "./dates", "./foundations", ...CSS_FILES.map((file) => `./${file}`)].sort(),
    );
    expect(manifest.scripts.build).toContain("cp src/styles/*.css dist/styles/");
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

describe("third-party names", () => {
  // The package and its showcase name only n-uf things and generic ones: no real vendor, no real logo.
  const sources = [
    ...files("{packages,apps}/*/src/**/*.{ts,tsx,css}"),
    ...files("skills/ledger-ui/SKILL.md"),
    ...files("scripts/qa.mjs"),
  ];
  const VENDOR = /\b(github|blacksmith|amazon web services|aws|docker|anthropic|openai)\b/i;
  const OCTOCAT = "M12 .297c-6.63";
  const BOAT = /\bboat\b/i;

  it("finds the files it checks", () => {
    expect(sources.length).toBeGreaterThan(20);
  });

  it("holds no third-party vendor name or logo path in the package or the showcase", () => {
    for (const file of sources) {
      const text = readFileSync(file, "utf8");
      expect(VENDOR.exec(text)?.[0], `${name(file)}: vendor name`).toBeUndefined();
      expect(text.includes(OCTOCAT), `${name(file)}: logo path`).toBe(false);
      expect(BOAT.exec(text)?.[0], `${name(file)}: boat`).toBeUndefined();
    }
  });
});

describe("source", () => {
  it("finds the files it checks", () => {
    expect(datesCode.length).toBeGreaterThan(0);
    expect(code.map(name)).toContain("packages/ledger-ui/src/foundations/store.ts");
    expect(importsOf(join(pkgDir, "src/foundations/react.tsx"))).toEqual(["react", "./look.ts", "./store.ts"]);
  });

  it("imports no stylesheet from the library, and no tiling into the published package", () => {
    expect(libCode.length).toBeGreaterThan(0);
    for (const file of libCode) {
      for (const specifier of importsOf(file)) expect(specifier, name(file)).not.toMatch(/\.css(\?|$)/);
    }
    // The app imports stylesheets itself: that is the contract, not an exception.
    expect(importsOf(join(repo, "apps/web/src/main.tsx"))).toContain("@n-uf/ledger-ui/styles.css");
    // @n-uf/ledger-ui never depends on the tiling package: not in its code, tests or manifest, nor at the root.
    const packageFiles = files("packages/ledger-ui/{src,test}/**/*.{ts,tsx}").filter(
      (file) => !file.endsWith("boundaries.test.ts"),
    );
    expect(packageFiles.length).toBeGreaterThan(libCode.length);
    for (const file of packageFiles) {
      for (const specifier of importsOf(file)) {
        expect(specifier, name(file)).not.toMatch(/^@n-uf\/hypr-tiling(\/|$)/);
      }
      expect(readFileSync(file, "utf8"), name(file)).not.toContain("@n-uf/hypr-tiling");
    }
    for (const file of files("{package.json,packages/*/package.json}")) {
      expect(readFileSync(file, "utf8"), name(file)).not.toContain("@n-uf/hypr-tiling");
    }
    // The private showcase may use it, and pins it exactly.
    const web = JSON.parse(readFileSync(join(repo, "apps/web/package.json"), "utf8"));
    expect(web.private).toBe(true);
    expect(web.dependencies["@n-uf/hypr-tiling"]).toMatch(/^\d+\.\d+\.\d+$/);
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

  it("layers depend one way: dates ← foundations ← controls", () => {
    const allowed: Record<string, RegExp> = {
      dates: /^\.\/[^/]+$/,
      foundations: /^(react|\.\/[^/]+)$/,
      controls: /^(react|react-dom|@n-uf\/placement\/popup|\.\/[^/]+|\.\.\/(dates|foundations)\/[^/]+)$/,
    };
    for (const [layer, pattern] of Object.entries(allowed)) {
      const layerFiles = layerCode(layer);
      expect(layerFiles.length, layer).toBeGreaterThan(0);
      for (const file of layerFiles) {
        for (const specifier of importsOf(file)) expect(specifier, name(file)).toMatch(pattern);
      }
    }
    // Every file of the package belongs to one of the three layers.
    expect(libCode.length).toBe(
      layerCode("dates").length + layerCode("foundations").length + layerCode("controls").length,
    );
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

/** The top-level statements of a stylesheet: `@…;` statements and `prelude { … }` blocks, comments removed. */
function topLevel(css: string): { prelude: string; block: boolean }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: { prelude: string; block: boolean }[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") {
      if (depth === 0) out.push({ prelude: text.slice(start, i).trim(), block: true });
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) start = i + 1;
    } else if (ch === ";" && depth === 0) {
      out.push({ prelude: text.slice(start, i).trim(), block: false });
      start = i + 1;
    }
  }
  expect(depth).toBe(0);
  expect(text.slice(start).trim()).toBe("");
  return out;
}

describe("stylesheets", () => {
  it("are the four flat files", () => {
    expect(styles.map((file) => file.split("/").pop()).sort()).toEqual(CSS_FILES);
  });

  it("each open with the layer order and keep every rule inside a ledger.* layer", () => {
    for (const file of styles) {
      const css = readFileSync(file, "utf8");
      expect(css.split("\n")[0], name(file)).toBe(LAYER_LINE);
      const statements = topLevel(css);
      expect(statements[0]).toEqual({ prelude: LAYER_LINE.slice(0, -1), block: false });
      for (const { prelude, block } of statements.slice(1)) {
        if (block)
          expect(prelude, name(file)).toMatch(/^@layer ledger\.(tokens|profiles|surfaces|controls|chrome|blocks)$/);
        else expect(prelude, name(file)).toMatch(/^@import "\.\/(tokens|surfaces|controls)\.css"$/);
      }
    }
  });

  it("styles.css imports the other three, in cascade order", () => {
    const css = readFileSync(join(pkgDir, "src/styles/styles.css"), "utf8");
    expect([...css.matchAll(/@import "\.\/([a-z]+)\.css"/g)].map((m) => m[1])).toEqual([
      "tokens",
      "surfaces",
      "controls",
    ]);
  });

  it("use only .lu-* classes: no unprefixed .btn, .panel, .chip or .lbl, no .s2-* and no --spent-col", () => {
    for (const file of styles) {
      const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(css, name(file)).not.toMatch(/(^|[^\w-])\.(btn|panel|chip|lbl)(?![\w-])/m);
      expect(css, name(file)).not.toMatch(/\.s2-/);
      expect(css, name(file)).not.toContain("--spent-col");
      for (const m of css.matchAll(/(?:^|[^\w-])\.(-?[a-z][\w-]*)/gm)) expect(m[1], name(file)).toMatch(/^lu-/);
    }
  });

  it("scope every token rule to :root and [data-ledger-scope] together", () => {
    const css = readFileSync(join(pkgDir, "src/styles/tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const selectors = [...css.matchAll(/([^{};]+)\{\s*(?:color-scheme|--)/g)].map((m) => m[1]!.trim());
    expect(selectors.length).toBeGreaterThan(10);
    for (const selector of selectors) {
      const parts = selector.split(",").map((s) => s.trim());
      const roots = parts.filter((s) => s.startsWith(":root")).map((s) => s.slice(5));
      const scopes = parts.filter((s) => s.startsWith("[data-ledger-scope]")).map((s) => s.slice(19));
      expect(roots.length, selector).toBeGreaterThan(0);
      expect(roots, selector).toEqual(scopes);
    }
  });

  it("keeps control rims and surfaces on the nuf-ui and Spendboard colors", () => {
    const tokens = readFileSync(join(pkgDir, "src/styles/tokens.css"), "utf8");
    const controls = readFileSync(join(pkgDir, "src/styles/controls.css"), "utf8");
    const surfaces = readFileSync(join(pkgDir, "src/styles/surfaces.css"), "utf8");
    // The warm hairline, not a charcoal outline: hover and focus carry the 3:1 contrast.
    expect(tokens).toMatch(/--lu-ctl-line: var\(--hair2\);/);
    expect(tokens).toMatch(/--lu-ctl-line-hover: var\(--ink2\);/);
    expect(tokens).toMatch(/--lu-focus-ring: var\(--ink2\);/);
    expect(tokens).toMatch(/\[data-ledger-scope\]\[data-theme="dark"\]\s*\{[^}]*--lu-solid-line: var\(--hair2\);/);
    // Segmented sits on the control surface; every control takes the hover tint.
    expect(/\.lu-seg \{[^}]*background: var\(--lu-ctl-bg\);/.test(controls)).toBe(true);
    for (const selector of [
      '.lu-seg-opt:hover:not(:disabled):not([data-state="on"])',
      ".lu-sel:hover:not(:disabled)",
      ".lu-look-btn:hover",
    ]) {
      const at = controls.indexOf(`${selector} {`);
      expect(at, selector).toBeGreaterThan(-1);
      expect(controls.slice(at, controls.indexOf("}", at)), selector).toContain("background: var(--hover);");
    }
    expect(surfaces).toMatch(
      /\.lu-btn:hover:not\(:disabled\):not\(\[data-variant="solid"\]\) \{\s*background: var\(--hover\);/,
    );
  });

  it("declares the shared tokens and the kit's own once in the base block, with a dark red for every dark look", () => {
    const css = readFileSync(join(pkgDir, "src/styles/tokens.css"), "utf8");
    const base = /:root,\s*\[data-ledger-scope\]\s*\{([\s\S]*?)\n {2}\}/.exec(css)?.[1] ?? "";
    const names = [...base.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]!);
    const shared = names.filter((n) => !n.startsWith("--lu-"));
    expect(shared).toHaveLength(59);
    expect(new Set(names).size).toBe(names.length);
    for (const token of ["--lu-ctl-bw", "--lu-ctl-line", "--lu-focus-ring", "--lu-z-popup", "--lu-dur-fast"]) {
      expect(names).toContain(token);
    }
    expect(base).toMatch(/--lu-z-popup: 200;/);
    expect(base).toMatch(/--lu-ease: cubic-bezier\(0\.2, 0, 0, 1\);/);
    const dark = /\[data-ledger-scope\]\[data-theme="dark"\]\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(dark).toMatch(/--red: #f39a95;/);
    expect(dark).toMatch(/--red-bg: #48282a;/);
    // No later rule overrides the dark red.
    expect(css.match(/--red:/g)).toHaveLength(2);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*--lu-dur-med: 0ms/);
  });
});
