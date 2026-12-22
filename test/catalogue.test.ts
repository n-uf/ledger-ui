// The /library catalogue: five layers in order, one live specimen per part and per exploration, sentence-case titles,
// contiguous groups, and routes that round-trip.
import { describe, expect, it } from "vitest";
import {
  explorationPath,
  LIBRARY_EXPLORATIONS,
  LIBRARY_LAYERS,
  libraryPath,
  libraryPaths,
  libraryRouteOf,
} from "../apps/web/src/catalogue.ts";
import { EXPLORATION_SPECIMENS, SPECIMENS } from "../apps/web/src/specimens/index.ts";

const sentenceCase = (title: string) => /^[A-Z][^A-Z]*$/.test(title.replace(/\b(S42|ISO|UI)\b/g, "x"));

describe("library catalogue", () => {
  it("has the five layers in order, the later three empty", () => {
    expect(LIBRARY_LAYERS.map((layer) => layer.id)).toEqual([
      "foundations",
      "controls",
      "chrome",
      "blocks",
      "patterns",
    ]);
    expect(LIBRARY_LAYERS.slice(2).every((layer) => layer.parts.length === 0)).toBe(true);
    expect(LIBRARY_LAYERS[0]!.parts.map((p) => p.id)).toEqual([
      "tokens-matrix",
      "look-profiles",
      "surfaces-shell",
      "typography",
      "vendor-marks",
    ]);
    expect(LIBRARY_LAYERS[1]!.parts.map((p) => p.id)).toEqual([
      "popup",
      "checkbox",
      "segmented",
      "select",
      "date-input",
      "month-input",
      "look-menu",
    ]);
    expect(LIBRARY_EXPLORATIONS.map((e) => e.id)).toEqual([
      "dark-red-contrast",
      "vendor-mark-silhouettes",
      "toolbar-stability",
    ]);
  });

  it("maps parts and specimens one to one", () => {
    const parts = LIBRARY_LAYERS.flatMap((layer) => layer.parts.map((part) => `${layer.id}/${part.id}`));
    expect(new Set(parts).size).toBe(parts.length);
    expect(Object.keys(SPECIMENS).sort()).toEqual([...parts].sort());
    expect(Object.keys(EXPLORATION_SPECIMENS).sort()).toEqual(LIBRARY_EXPLORATIONS.map((e) => e.id).sort());
  });

  it("titles every layer, part, group and exploration in sentence case", () => {
    const titles = [
      ...LIBRARY_LAYERS.map((layer) => layer.title),
      ...LIBRARY_LAYERS.flatMap((layer) =>
        layer.parts.flatMap((part) => [part.title, ...(part.group ? [part.group] : [])]),
      ),
      ...LIBRARY_EXPLORATIONS.map((e) => e.title),
    ];
    for (const title of titles) expect(sentenceCase(title), title).toBe(true);
  });

  it("keeps each group's parts contiguous", () => {
    for (const layer of LIBRARY_LAYERS) {
      const seen = new Set<string>();
      let previous: string | undefined;
      for (const part of layer.parts) {
        if (part.group !== previous && part.group !== undefined) {
          expect(seen.has(part.group), `${layer.id}: ${part.group}`).toBe(false);
          seen.add(part.group);
        }
        previous = part.group;
      }
    }
  });

  it("routes every path back to its page, with / and /library as the index", () => {
    expect(libraryRouteOf("/").kind).toBe("home");
    expect(libraryRouteOf("/library/").kind).toBe("home");
    for (const layer of LIBRARY_LAYERS) {
      expect(libraryRouteOf(libraryPath(layer.id))).toMatchObject({ kind: "layer", layer });
      for (const part of layer.parts) {
        expect(libraryRouteOf(libraryPath(layer.id, part.id))).toMatchObject({ kind: "part", layer, part });
      }
    }
    for (const exploration of LIBRARY_EXPLORATIONS) {
      expect(libraryRouteOf(explorationPath(exploration.id))).toMatchObject({ kind: "exploration", exploration });
    }
    for (const path of [
      "/nope",
      "/library/controls/nope",
      "/library/explorations/nope",
      "/library/controls/select/x",
    ]) {
      expect(libraryRouteOf(path).kind, path).toBe("missing");
    }
    expect(libraryPaths()).toHaveLength(12 + 3);
  });
});
