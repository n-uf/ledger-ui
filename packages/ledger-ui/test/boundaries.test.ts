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
  "@layer ledger.tokens, ledger.profiles, ledger.surfaces, ledger.controls, ledger.chrome, ledger.blocks, ledger.patterns;";
const CSS_FILES = [
  "blocks.css",
  "chrome.css",
  "controls.css",
  "patterns.css",
  "styles.css",
  "surfaces.css",
  "tiling.css",
  "tokens.css",
];
/** The layers in order: each may import some of the ones before it, never one after it. */
const LAYERS = ["dates", "foundations", "controls", "chrome", "blocks", "patterns"] as const;
/** What the layers share, under all of them. No entry exports it. */
const INTERNAL = "internal";
/** A leaf of the chrome layer with its own entry: the only code that may name the tiling package. */
const TILING_ENTRY = "chrome/tiling";
const TILING_PACKAGE = "@n-uf/hypr-tiling";
const MOTION_PACKAGE = "@n-uf/motion";
const tilingCode = layerCode(TILING_ENTRY);
/** The one file of the patterns layer with its own entry: numbers only, for a server, a worker or a test. */
const MATH_ENTRY = "patterns/math";
const mathFile = join(pkgDir, "src/patterns/math.ts");
const patternsCode = layerCode("patterns");
const dist = join(pkgDir, "dist");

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

  it("exports the six layers, the tiling leaf, the patterns math and the eight flat stylesheets, nothing else", () => {
    const entries = [...LAYERS, TILING_ENTRY, MATH_ENTRY, ...CSS_FILES];
    expect(Object.keys(layers).sort()).toEqual(entries.map((file) => `./${file}`).sort());
    expect(manifest.scripts.build).toContain("cp src/styles/*.css dist/styles/");
  });

  it("type-checks ./dates and ./patterns/math without the DOM library", () => {
    for (const config of ["tsconfig.dates.json", "tsconfig.patterns-math.json"]) {
      expect(manifest.scripts.types).toContain(`tsc -p ${config}`);
      expect(readFileSync(join(pkgDir, config), "utf8")).toContain('"lib": ["ES2023"]');
    }
    expect(readFileSync(join(pkgDir, "tsconfig.patterns-math.json"), "utf8")).toContain('["src/patterns/math.ts"]');
  });

  it("asks for the tiling package only as an optional peer, so an app without panes never installs it", () => {
    expect(manifest.peerDependencies[TILING_PACKAGE]).toBe(">=26.12.13");
    expect(manifest.peerDependenciesMeta).toEqual({ [TILING_PACKAGE]: { optional: true } });
    expect(manifest.devDependencies[TILING_PACKAGE]).toBe(manifest.peerDependencies[TILING_PACKAGE]);
    for (const field of ["dependencies", "optionalDependencies", "bundledDependencies"]) {
      expect(manifest, field).not.toHaveProperty(field);
    }
    expect(readFileSync(join(repo, "package.json"), "utf8")).not.toContain(TILING_PACKAGE);
  });

  it("does not depend on the motion package: the tooltip group's timing is the kit's own", () => {
    for (const field of ["dependencies", "peerDependencies", "optionalDependencies", "devDependencies"]) {
      expect(Object.keys(manifest[field] ?? {}), field).not.toContain(MOTION_PACKAGE);
    }
    for (const file of libCode) expect(importsOf(file).join("\n"), name(file)).not.toContain(MOTION_PACKAGE);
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
    ...files("docs/**/*.md"),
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

describe("architecture doc", () => {
  const archFile = join(repo, "docs/architecture.md");

  it("exists, defines the canonical terms, and cites only repo-relative paths that exist on disk", () => {
    expect(existsSync(archFile), "docs/architecture.md").toBe(true);
    const text = readFileSync(archFile, "utf8");
    for (const term of ["Tier", "Layer", "CSS layer"]) {
      expect(text, `canonical term ${term}`).toContain(term);
    }
    const cited = [
      ...text.matchAll(/`((?:packages|apps|scripts|skills|test|docs)\/[A-Za-z0-9._/-]+\.(?:ts|tsx|css|mjs|json|md))`/g),
    ].map((m) => m[1]!);
    expect(cited.length).toBeGreaterThan(10);
    for (const rel of new Set(cited)) {
      expect(existsSync(join(repo, rel)), `cited path ${rel}`).toBe(true);
    }
  });
});

describe("source", () => {
  it("finds the files it checks", () => {
    expect(datesCode.length).toBeGreaterThan(0);
    expect(code.map(name)).toContain("packages/ledger-ui/src/foundations/store.ts");
    expect(importsOf(join(pkgDir, "src/foundations/react.tsx"))).toEqual(["react", "./look.ts", "./store.ts"]);
  });

  it("imports no stylesheet from the library", () => {
    expect(libCode.length).toBeGreaterThan(0);
    for (const file of libCode) {
      for (const specifier of importsOf(file)) expect(specifier, name(file)).not.toMatch(/\.css(\?|$)/);
    }
    // The app imports stylesheets itself: that is the contract, not an exception.
    expect(importsOf(join(repo, "apps/web/src/main.tsx"))).toEqual(
      expect.arrayContaining(
        ["styles", "chrome", "tiling", "blocks", "patterns"].map((sheet) => `@n-uf/ledger-ui/${sheet}.css`),
      ),
    );
  });

  // Rule 1. A comment counts as well: nothing else in the package has a reason to name it.
  it("names the tiling package only inside src/chrome/tiling", () => {
    expect(tilingCode.length).toBeGreaterThan(0);
    expect(tilingCode.flatMap(importsOf)).toContain(TILING_PACKAGE);
    const others = libCode.filter((file) => !tilingCode.includes(file));
    expect(others.length).toBeGreaterThan(tilingCode.length);
    for (const file of others) expect(readFileSync(file, "utf8"), name(file)).not.toContain(TILING_PACKAGE);
    // The private showcase draws real panes with it, and pins it exactly.
    const web = JSON.parse(readFileSync(join(repo, "apps/web/package.json"), "utf8"));
    expect(web.private).toBe(true);
    expect(web.dependencies[TILING_PACKAGE]).toMatch(/^\d+\.\d+\.\d+$/);
  });

  // Rule 2. A single import from ./chrome or ./blocks would bring the tiling package to every app that uses them.
  it("nothing outside src/chrome/tiling imports it", () => {
    const inside = join(pkgDir, "src", TILING_ENTRY);
    for (const file of libCode.filter((f) => !tilingCode.includes(f))) {
      for (const specifier of importsOf(file)) {
        expect(specifier, name(file)).not.toMatch(/^@n-uf\/ledger-ui(\/|$)/);
        if (specifier.startsWith(".")) {
          expect(resolve(dirname(file), specifier).startsWith(inside), `${name(file)}: ${specifier}`).toBe(false);
        }
      }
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

  // Rule 4.
  it("layers depend one way: internal ← dates ← foundations ← controls ← chrome ← blocks, controls ← patterns", () => {
    // Foundations, chrome and blocks take nothing from controls: it brings react-dom and @n-uf/placement along, and
    // those layers promise to need React alone. Patterns do, for the tooltip, and take nothing from chrome or blocks.
    const allowed: Record<(typeof LAYERS)[number] | typeof INTERNAL, RegExp> = {
      internal: /^(react|\.\/[^/]+)$/,
      dates: /^\.\/[^/]+$/,
      foundations: /^(react|\.\/[^/]+|\.\.\/internal\/[^/]+)$/,
      controls: /^(react|react-dom|@n-uf\/placement\/popup|\.\/[^/]+|\.\.\/(internal|dates|foundations)\/[^/]+)$/,
      chrome: /^(react|\.\/[^/]+|\.\.\/(internal|dates|foundations)\/[^/]+)$/,
      blocks: /^(react|\.\/[^/]+|\.\.\/(internal|dates|foundations|chrome)\/[^/]+)$/,
      patterns: /^(react|\.\/[^/]+|\.\.\/(foundations|controls)\/[^/]+|\.\.\/internal\/dom\.ts)$/,
    };
    for (const layer of [INTERNAL, ...LAYERS] as const) {
      const layerFiles = layerCode(layer).filter((file) => !tilingCode.includes(file));
      expect(layerFiles.length, layer).toBeGreaterThan(0);
      for (const file of layerFiles) {
        for (const specifier of importsOf(file)) expect(specifier, name(file)).toMatch(allowed[layer]);
      }
    }
    for (const file of tilingCode) {
      for (const specifier of importsOf(file)) {
        expect(specifier, name(file)).toMatch(
          /^(react|@n-uf\/hypr-tiling|\.\/[^/]+|\.\.\/[^/.]+\.tsx?|\.\.\/\.\.\/internal\/dom\.ts)$/,
        );
      }
    }
    expect(importsOf(join(pkgDir, "src/internal/dom.ts"))).toEqual([]);
    expect(importsOf(join(pkgDir, "src/controls/parts.tsx"))).toEqual(["react", "../internal/dom.ts"]);
    // Every file of the package belongs to one of the six layers, or to what they share.
    const layered = [INTERNAL, ...LAYERS].reduce((sum, layer) => sum + layerCode(layer).length, 0);
    expect(libCode.length).toBe(layered);
  });

  it("has no import cycle, in the patterns or anywhere else in the package", () => {
    const localImports = (file: string) =>
      importsOf(file)
        .filter((specifier) => specifier.startsWith("."))
        .map((specifier) => resolve(dirname(file), specifier));
    const done = new Set<string>();
    const visit = (file: string, path: readonly string[]): void => {
      expect(path, `cycle: ${[...path, file].map(name).join(" → ")}`).not.toContain(file);
      if (done.has(file)) return;
      for (const target of localImports(file)) visit(target, [...path, file]);
      done.add(file);
    };
    for (const file of libCode) visit(file, []);
    expect(done.size).toBe(libCode.length);
    // Nothing under the patterns knows them: an app without charts never loads one.
    for (const file of libCode.filter((f) => !patternsCode.includes(f))) {
      for (const target of localImports(file)) expect(patternsCode, name(file)).not.toContain(target);
    }
  });

  it("patterns take the tooltip and the announcer from the layers below, and no other package but React", () => {
    expect(patternsCode.length).toBeGreaterThan(5);
    const packages = new Set(patternsCode.flatMap(importsOf).filter((specifier) => !specifier.startsWith(".")));
    expect([...packages]).toEqual(["react"]);
    for (const file of patternsCode) {
      const text = readFileSync(file, "utf8");
      for (const other of [TILING_PACKAGE, MOTION_PACKAGE]) expect(text, name(file)).not.toContain(other);
      expect(importsOf(file).join("\n"), name(file)).not.toMatch(/\/(chrome|blocks)\//);
    }
  });

  it("keeps ./patterns/math free of every import, React and the DOM", () => {
    expect(importsOf(mathFile)).toEqual([]);
    const text = withoutComments(readFileSync(mathFile, "utf8"));
    expect(text).not.toMatch(/\b(import|require)\b/);
    expect(text).not.toMatch(/\b(react|document|window|navigator|HTMLElement|SVGElement|DOMRect|performance)\b/i);
  });

  // A server's HTML with a `style` attribute is blocked under `default-src 'self'`: geometry goes in SVG attributes.
  it("writes no inline style and no style element in the patterns", () => {
    for (const file of patternsCode) {
      const text = withoutComments(readFileSync(file, "utf8"));
      expect(text, name(file)).not.toMatch(/\bstyle\s*[=:]|<style\b|["']style["']|\.style\b|\bCSSProperties\b/);
    }
  });

  it("only controls reaches the overlay engine: nothing under it imports it, and nothing else @n-uf/placement", () => {
    const others = [INTERNAL, "dates", "foundations", "chrome", "blocks"].flatMap(layerCode);
    expect(others.length).toBeGreaterThan(10);
    for (const file of others) {
      for (const specifier of importsOf(file)) {
        expect(specifier, name(file)).not.toMatch(/(^|\/)controls\/|^@n-uf\/placement/);
        if (!tilingCode.includes(file)) expect(specifier, name(file)).not.toContain(TILING_PACKAGE);
      }
    }
  });

  it("keeps what the layers share private: no entry path, and no entry file that exports it", () => {
    expect(JSON.stringify([manifest.exports, manifest.publishConfig.exports])).not.toContain("internal");
    for (const layer of [...LAYERS, TILING_ENTRY]) {
      expect(importsOf(join(pkgDir, "src", layer, "index.ts")).join("\n"), layer).not.toContain("internal/");
    }
  });

  it("no entry re-exports another layer's", () => {
    for (const layer of [...LAYERS, TILING_ENTRY]) {
      const text = readFileSync(join(pkgDir, "src", layer, "index.ts"), "utf8");
      expect(text, layer).not.toMatch(/from\s*["']\.\.\//);
      expect(text, layer).not.toMatch(/export\s*\*/);
    }
  });

  // Rule 3. The types count too: an `import type` left in a .d.ts breaks an app that does not have the package. CI always
  // builds before it tests; without a build here there is nothing to read.
  it.skipIf(!existsSync(dist) && !process.env.CI)("the built files name it only in dist/chrome/tiling", () => {
    const built = globSync("**/*.{js,d.ts}", { cwd: dist });
    for (const entry of [...LAYERS, TILING_ENTRY]) {
      expect(built, entry).toContain(join(entry, "index.js"));
      expect(built, entry).toContain(join(entry, "index.d.ts"));
    }
    for (const type of ["js", "d.ts"]) {
      expect(built).toContain(`${MATH_ENTRY}.${type}`);
      expect(importsOf(join(dist, `${MATH_ENTRY}.${type}`)), type).toEqual([]);
    }
    for (const file of built.filter((f) => !f.startsWith(join(TILING_ENTRY, "/")))) {
      expect(readFileSync(join(dist, file), "utf8"), `dist/${file}`).not.toContain(TILING_PACKAGE);
      expect(importsOf(join(dist, file)).join("\n"), `dist/${file}`).not.toMatch(/\/tiling\//);
    }
  });

  it("injects no stylesheet at run time", () => {
    for (const file of libCode) {
      const text = withoutComments(readFileSync(file, "utf8"));
      expect(text, name(file)).not.toMatch(/createElement\(\s*["']style["']|<style[\s>]|adoptedStyleSheets|insertRule/);
    }
  });

  it("keeps the tooltip model free of React, the DOM and the clock", () => {
    const file = join(pkgDir, "src/controls/tooltip-model.ts");
    expect(importsOf(file)).toEqual(["@n-uf/placement/popup", "./popup-model.ts"]);
    const text = withoutComments(readFileSync(file, "utf8"));
    expect(text).not.toMatch(/\b(document|window|HTMLElement|setTimeout|performance|Date)\b/);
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
  it("are the eight flat files", () => {
    expect(styles.map((file) => file.split("/").pop()).sort()).toEqual(CSS_FILES);
  });

  it("each open with the same seven layers in order and keep every rule inside one of them", () => {
    expect(styles).toHaveLength(8);
    expect(LAYER_LINE.match(/ledger\.\w+/g)).toHaveLength(7);
    for (const file of styles) {
      const css = readFileSync(file, "utf8");
      expect(css.split("\n")[0], name(file)).toBe(LAYER_LINE);
      const statements = topLevel(css);
      expect(statements[0]).toEqual({ prelude: LAYER_LINE.slice(0, -1), block: false });
      for (const { prelude, block } of statements.slice(1)) {
        if (block)
          expect(prelude, name(file)).toMatch(
            /^@layer ledger\.(tokens|profiles|surfaces|controls|chrome|blocks|patterns)$/,
          );
        else expect(prelude, name(file)).toMatch(/^@import "\.\/(tokens|surfaces|controls)\.css"$/);
      }
    }
  });

  it("use !important only in blocks.css, where a host's own rule must not skew a measurement", () => {
    const loud = styles.filter((file) => withoutComments(readFileSync(file, "utf8")).includes("!important"));
    expect(loud.map(name)).toEqual(["packages/ledger-ui/src/styles/blocks.css"]);
  });

  it("keep chrome, tiling, blocks and patterns in their own layers, and move only by the motion tokens", () => {
    for (const [sheet, layer] of [
      ["chrome", "chrome"],
      ["tiling", "chrome"],
      ["blocks", "blocks"],
      ["patterns", "patterns"],
    ]) {
      const css = readFileSync(join(pkgDir, `src/styles/${sheet}.css`), "utf8");
      expect(topLevel(css).slice(1), sheet).toEqual([{ prelude: `@layer ledger.${layer}`, block: true }]);
      // Reduced motion sets the --lu-dur-* tokens to 0: a duration written out would escape it.
      expect(css.replace(/\/\*[\s\S]*?\*\//g, ""), sheet).not.toMatch(/\b\d*\.?\d+m?s\b/);
    }
  });

  it("tiling.css: a title bar of exactly --ph-h, a held pane with a filter shadow, rings only for the keyboard", () => {
    const css = readFileSync(join(pkgDir, "src/styles/tiling.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const rules = [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1]!.trim(), body: m[2]! }));
    const bodyOf = (selector: string) => rules.find((rule) => rule.selector === selector)?.body ?? "";
    expect(bodyOf(".lu-t-head")).toMatch(/box-sizing: border-box;/);
    expect(bodyOf(".lu-t-head")).toMatch(/(^|\s)height: var\(--ph-h\);/);
    const collapsed = rules.filter((rule) => /\.lu-t-collapsed \.lu-t-head/.test(rule.selector));
    expect(collapsed.map((rule) => rule.body.trim())).toEqual(["border-bottom-color: transparent;"]);
    expect(bodyOf(".lu-t-lifted").trim()).toMatch(/^filter: drop-shadow\([^;]*;$/);
    const lifted = rules.filter((rule) => rule.selector.includes(".lu-t-lifted"));
    expect(lifted).toHaveLength(1);
    // Every outline that draws belongs to :focus-visible.
    for (const rule of rules.filter((r) => /outline: (?!0;)/.test(r.body))) {
      expect(rule.selector).toMatch(/:focus-visible$/);
      expect(rule.body).toContain("outline: 2px solid var(--lu-focus-ring);");
    }
  });

  it("styles.css imports tokens, surfaces and controls, in cascade order, and leaves the opt-in four out", () => {
    const css = readFileSync(join(pkgDir, "src/styles/styles.css"), "utf8");
    expect(css.match(/@import/g)).toHaveLength(3);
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
    const env = ["proto", "preview", "live"].flatMap((tone) => [`--lu-env-${tone}-bg`, `--lu-env-${tone}-fg`]);
    for (const token of ["--lu-ctl-bw", "--lu-ctl-line", "--lu-focus-ring", "--lu-z-popup", "--lu-dur-fast"]) {
      expect(names).toContain(token);
    }
    expect(names).toEqual(expect.arrayContaining(["--lu-grip", ...env]));
    // The tooltip's tokens, declared once: every look and theme derives them, none sets its own.
    const tip = {
      "--lu-tip-bg": "var(--panel)",
      "--lu-tip-line": "color-mix(in srgb, var(--mute) 80%, var(--hair2))",
      "--lu-tip-ink": "var(--ink)",
      "--lu-tip-mute": "var(--mute)",
      "--lu-tip-accent": "var(--blue)",
      "--lu-tip-warn": "var(--orange-ink)",
      "--lu-tip-danger": "var(--red)",
      "--lu-tip-shadow": "0 2px 6px color-mix(in srgb, var(--shadow) 55%, transparent), 0 12px 28px -8px var(--shadow)",
      "--lu-tip-max-w": "320px",
      "--lu-z-tooltip": "300",
    };
    for (const [token, value] of Object.entries(tip)) {
      expect(base, token).toContain(`    ${token}: ${value};\n`);
      expect(css.split(`${token}:`), token).toHaveLength(2);
    }
    expect(base).toMatch(/--lu-z-popup: 200;/);
    expect(base).toMatch(/--lu-ease: cubic-bezier\(0\.2, 0, 0, 1\);/);
    const dark = /\[data-ledger-scope\]\[data-theme="dark"\]\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
    expect(dark).toMatch(/--red: #f39a95;/);
    expect(dark).toMatch(/--red-bg: #48282a;/);
    // The badge colors belong to the theme, never to a look.
    for (const token of env) {
      expect(dark, token).toContain(`${token}: #`);
      expect(css.match(new RegExp(`${token}:`, "g")), token).toHaveLength(2);
    }
    // No later rule overrides the dark red.
    expect(css.match(/--red:/g)).toHaveLength(2);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*--lu-dur-med: 0ms/);
  });
});
