import { defineConfig } from "vitest/config";

// Tests import the package by its public subpaths, and the "@n-uf/source" condition points those at src, the same way a
// linked consumer sees it. The built output has its own check: scripts/pack-smoke.mjs.
const conditions = ["@n-uf/source"];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    include: ["packages/*/test/**/*.test.ts", "packages/*/test/**/*.test.tsx", "test/**/*.test.ts"],
    testTimeout: 30_000,
  },
});
