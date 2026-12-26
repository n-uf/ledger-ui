import fs from "node:fs";
import path from "node:path";

/**
 * Opt-in live linking of libraries that live in other repositories, for hot reload.
 *
 * Off by default: package.json and the lockfile keep registry versions, so CI and deploys are unaffected. To develop a
 * library live, point LOCAL_LIB_REPOS at one or more sibling checkouts (comma-separated):
 *
 *   LOCAL_LIB_REPOS=/path/to/ledger-ui pnpm dev
 *
 * Every package under <repo>/packages/* that ships TypeScript source is linked to that source, one exact entry per
 * subpath of its "exports" map, so linking follows exactly what the package publishes. An entry counts as source when it
 * has an "@n-uf/source" condition, or when its "default"/"import" target already points into ./src/.
 *
 * In a Vite app:
 *
 *   const links = localLibLinks(appDir, repoRoot);
 *   export default defineConfig(mergeConfig(viteLinkConfig(links), { plugins: [react()] }));
 */

const SOURCE = "@n-uf/source";
/** One copy each, the app's: a second React breaks hooks, a second placement splits popup state, a second @n-uf/motion splits runtime state, a second tiling its panes. */
const SINGLETONS = ["react", "react-dom", "@n-uf/placement", "@n-uf/motion", "@n-uf/hypr-tiling"];
const REQUIRED = new Set(["react", "react-dom"]);

export function localLibLinks(appDir, monorepoRoot, repos = process.env.LOCAL_LIB_REPOS ?? "") {
  const checkouts = repos
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((p) => path.resolve(p));

  if (checkouts.length === 0) {
    return { enabled: false, root: monorepoRoot, entries: {}, packages: [], dedupe: [] };
  }

  const entries = {};
  const packages = [];

  for (const repo of checkouts) {
    const pkgsDir = path.join(repo, "packages");
    if (!fs.existsSync(pkgsDir)) throw new Error(`LOCAL_LIB_REPOS: ${repo} has no packages/ folder`);
    for (const folder of fs.readdirSync(pkgsDir).sort()) {
      const pkgDir = path.join(pkgsDir, folder);
      const manifest = path.join(pkgDir, "package.json");
      if (!fs.existsSync(manifest)) continue;
      const pkg = JSON.parse(fs.readFileSync(manifest, "utf8"));
      if (!pkg.name) continue;

      let linked = 0;
      for (const [subpath, target] of Object.entries(pkg.exports ?? {})) {
        const file = sourceFile(target);
        if (!file || !fs.existsSync(path.join(pkgDir, file))) continue;
        entries[subpath === "." ? pkg.name : `${pkg.name}${subpath.slice(1)}`] = path.join(pkgDir, file);
        linked++;
      }
      if (linked > 0) packages.push(pkg.name);
    }
  }

  // A singleton that is itself linked is already one copy: every import of it goes to the linked source.
  const dedupe = SINGLETONS.filter((name) => {
    if (packages.includes(name)) return false;
    if (installedFrom(appDir, name)) return true;
    if (REQUIRED.has(name)) throw new Error(`LOCAL_LIB_REPOS: ${name} is not installed for ${appDir}`);
    return false;
  });

  return {
    enabled: true,
    root: [path.resolve(monorepoRoot), ...checkouts].reduce(commonAncestor),
    entries,
    packages,
    dedupe,
  };
}

/** The Vite settings for a set of links; empty when nothing is linked. */
export function viteLinkConfig(links) {
  if (!links.enabled) return {};
  return {
    resolve: {
      // Exact matches only: a plain string alias would also catch every deeper path under it.
      alias: Object.entries(links.entries).map(([specifier, replacement]) => ({
        find: new RegExp(`^${specifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
        replacement,
      })),
      dedupe: [...links.dedupe],
    },
    server: { fs: { allow: [links.root] } },
  };
}

/** The source file an "exports" entry stands for, or null when the entry only ships built output. */
function sourceFile(target) {
  if (typeof target === "string") return target.startsWith("./src/") ? target : null;
  if (!target || typeof target !== "object") return null;
  if (typeof target[SOURCE] === "string") return target[SOURCE];
  const file = target.default ?? target.import;
  return typeof file === "string" && file.startsWith("./src/") ? file : null;
}

function installedFrom(dir, name) {
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, "node_modules", name, "package.json"))) return true;
    if (at === path.dirname(at)) return false;
  }
}

function commonAncestor(a, b) {
  const pa = a.split(path.sep);
  const pb = b.split(path.sep);
  let i = 0;
  while (i < pa.length && i < pb.length && pa[i] === pb[i]) i++;
  return pa.slice(0, i).join(path.sep) || path.sep;
}
