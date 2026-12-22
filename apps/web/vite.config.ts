import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { getLookBootScript } from "../../packages/ledger-ui/src/foundations/initial.ts";

const appDir = fileURLToPath(new URL(".", import.meta.url));

// The same keys as src/lab.ts. The profile is the showcase's own setting, so it gets one more line.
const LOOK = { lookKey: "ledger-lab-look", themeKey: "ledger-lab-theme", defaultTheme: "system" } as const;
const PROFILE_BOOT =
  'try{var p=localStorage.getItem("ledger-lab-profile");' +
  'if(p==="compact"||p==="expressive")document.documentElement.setAttribute("data-look-profile",p)}catch(e){}';

/** Sets look, theme and profile on <html> in <head>, before the first paint: no flash of the wrong theme. */
function lookBoot(): Plugin {
  return {
    name: "ledger-look-boot",
    transformIndexHtml: () => [
      { tag: "script", children: `${getLookBootScript(LOOK)}${PROFILE_BOOT}`, injectTo: "head-prepend" },
    ],
  };
}

const SKILL_FILE = fileURLToPath(new URL("../../skills/ledger-ui/SKILL.md", import.meta.url));
const SKILL_TYPE = "text/markdown; charset=utf-8";

/**
 * Serves the agent skill raw at /SKILL.md in dev and preview, and emits it into the build output. The one source is
 * skills/ledger-ui/SKILL.md: the /library/skill page imports the same file, so no copy lives in the app.
 */
function skillAsset(): Plugin {
  const serve = (
    req: { url?: string },
    res: { setHeader(name: string, value: string): void; end(body: string): void },
    next: () => void,
  ): void => {
    if ((req.url ?? "").split("?")[0] !== "/SKILL.md") {
      next();
      return;
    }
    res.setHeader("Content-Type", SKILL_TYPE);
    res.setHeader("Cache-Control", "no-cache");
    res.end(readFileSync(SKILL_FILE, "utf8"));
  };
  return {
    name: "ledger-skill-asset",
    configureServer: (server) => void server.middlewares.use(serve),
    configurePreviewServer: (server) => void server.middlewares.use(serve),
    generateBundle() {
      this.addWatchFile(SKILL_FILE);
      this.emitFile({ type: "asset", fileName: "SKILL.md", source: readFileSync(SKILL_FILE, "utf8") });
    },
  };
}

export default defineConfig({
  root: appDir,
  plugins: [lookBoot(), skillAsset(), react()],
  // The library from its TypeScript source, as a linked consumer sees it; one React and one popup registry.
  resolve: {
    conditions: ["@n-uf/source", "module", "browser", "development|production"],
    dedupe: ["react", "react-dom", "@n-uf/placement", "@n-uf/motion", "@n-uf/hypr-tiling"],
  },
  appType: "spa",
  build: { outDir: "dist", emptyOutDir: true },
});
