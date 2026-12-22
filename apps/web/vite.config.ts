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

export default defineConfig({
  root: appDir,
  plugins: [lookBoot(), react()],
  // The library from its TypeScript source, as a linked consumer sees it; one React and one popup registry.
  resolve: {
    conditions: ["@n-uf/source", "module", "browser", "development|production"],
    dedupe: ["react", "react-dom", "@n-uf/placement", "@n-uf/motion", "@n-uf/hypr-tiling"],
  },
  appType: "spa",
  build: { outDir: "dist", emptyOutDir: true },
});
