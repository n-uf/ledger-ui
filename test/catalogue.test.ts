// The /library catalogue: five layers in order, one live specimen per part and per exploration, sentence-case titles,
// contiguous groups, and routes that round-trip.
import { describe, expect, it } from "vitest";
import {
  explorationPath,
  LIBRARY_EXPLORATIONS,
  LIBRARY_LAYERS,
  LIBRARY_SKILL,
  libraryPath,
  libraryPaths,
  libraryRouteOf,
  librarySearchEntries,
  QUICK_JUMP_IDS,
  SKILL_PATH,
  searchLibrary,
} from "../apps/web/src/catalogue.ts";
import { EXPLORATION_SPECIMENS, SPECIMENS } from "../apps/web/src/specimens/index.ts";

/** An acronym counts as a word: a capital at the start of the title, small letters after it. */
const sentenceCase = (title: string) =>
  /^[A-Z][^A-Z]*$/.test(title.replace(/\b(S42|ISO|UI|KPI)\b/g, (_, __, at: number) => (at === 0 ? "X" : "x")));

describe("library catalogue", () => {
  it("has the five layers in order", () => {
    expect(LIBRARY_LAYERS.map((layer) => layer.id)).toEqual([
      "foundations",
      "controls",
      "chrome",
      "blocks",
      "patterns",
    ]);
    expect(LIBRARY_LAYERS.slice(2).map((layer) => layer.parts.map((p) => p.id))).toEqual([
      ["env-badge", "tiling-chrome"],
      ["data-table", "column-widths"],
      ["stacked-bar", "zoned-meter", "spark-bars", "series-legend", "kpi-grid"],
    ]);
    expect(LIBRARY_LAYERS[0]!.parts.map((p) => p.id)).toEqual([
      "tokens-matrix",
      "look-profiles",
      "surfaces-shell",
      "typography",
    ]);
    expect(LIBRARY_LAYERS[1]!.parts.map((p) => p.id)).toEqual([
      "popup",
      "tooltip",
      "popover",
      "modal",
      "drawer",
      "copy-button",
      "checkbox",
      "segmented",
      "select",
      "date-input",
      "month-input",
      "look-menu",
    ]);
    expect(LIBRARY_EXPLORATIONS.map((e) => e.id)).toEqual([
      "dark-red-contrast",
      "toolbar-stability",
      "charts",
      "tiling-dashboard",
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
    expect(libraryPaths()).toHaveLength(1 + 25 + 4);
  });

  it("routes the agent skill page beside the five kit layers, not inside them", () => {
    expect(SKILL_PATH).toBe("/library/skill");
    expect(libraryRouteOf(SKILL_PATH).kind).toBe("skill");
    expect(libraryRouteOf("/library/skill/").kind).toBe("skill");
    expect(libraryRouteOf("/library/skill/x").kind).toBe("missing");
    expect(LIBRARY_LAYERS.map((layer) => layer.id)).not.toContain("skill");
    expect(libraryPaths()).toContain(SKILL_PATH);
    expect(sentenceCase(LIBRARY_SKILL.title)).toBe(true);
  });
});

describe("library search", () => {
  const entries = librarySearchEntries();

  it("indexes the overview, every layer, group, part and exploration, each with a page that exists", () => {
    const kinds = (kind: string) => entries.filter((entry) => entry.kind === kind).length;
    const groups = new Set(LIBRARY_LAYERS.flatMap((l) => l.parts.map((p) => `${l.id}/${p.group}`)));
    expect(kinds("page")).toBe(2);
    expect(kinds("layer")).toBe(LIBRARY_LAYERS.length);
    expect(kinds("group")).toBe(groups.size);
    expect(kinds("part")).toBe(LIBRARY_LAYERS.flatMap((l) => l.parts).length);
    expect(kinds("exploration")).toBe(LIBRARY_EXPLORATIONS.length);
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
    for (const entry of entries) expect(libraryRouteOf(entry.href).kind, entry.href).not.toBe("missing");
  });

  it("offers the quick jumps for an empty query", () => {
    const quick = searchLibrary(entries, "   ");
    expect(quick.length).toBeGreaterThanOrEqual(5);
    expect(quick.every((entry) => QUICK_JUMP_IDS.includes(entry.id))).toBe(true);
    expect(quick[0]?.title).toBe("Overview");
  });

  it("ranks a title match first and needs every word", () => {
    expect(searchLibrary(entries, "date")[0]?.title).toBe("Date input");
    expect(searchLibrary(entries, "Month inp")[0]?.title).toBe("Month input");
    expect(searchLibrary(entries, "choice").map((e) => e.title)).toEqual(
      expect.arrayContaining(["Choice", "Checkbox", "Segmented", "Select"]),
    );
    expect(searchLibrary(entries, "select nothing-like-this")).toEqual([]);
    expect(searchLibrary(entries, "zzz")).toEqual([]);
    expect(searchLibrary(entries, "toolbar")[0]?.kind).toBe("exploration");
    expect(searchLibrary(entries, "badge")[0]?.href).toBe("/library/chrome/env-badge");
    expect(searchLibrary(entries, "table")[0]?.href).toBe("/library/blocks/data-table");
    expect(searchLibrary(entries, "tooltip")[0]?.href).toBe("/library/controls/tooltip");
    expect(searchLibrary(entries, "charts")[0]?.href).toBe("/library/explorations/charts");
    expect(searchLibrary(entries, "legend")[0]?.href).toBe("/library/patterns/series-legend");
    expect(searchLibrary(entries, "meter")[0]?.href).toBe("/library/patterns/zoned-meter");
    expect(
      searchLibrary(entries, "tiling")
        .slice(0, 2)
        .map((e) => e.href),
    ).toEqual(["/library/chrome/tiling-chrome", "/library/explorations/tiling-dashboard"]);
    expect(searchLibrary(entries, "").map((e) => e.id)).toEqual(QUICK_JUMP_IDS);
  });

  it("finds the agent skill by skill, agent, design, develop and consume", () => {
    for (const word of ["skill", "agent", "design", "develop", "consume"]) {
      expect(
        searchLibrary(entries, word).map((e) => e.href),
        word,
      ).toContain(SKILL_PATH);
    }
    expect(searchLibrary(entries, "agent skill")[0]?.href).toBe(SKILL_PATH);
  });
});
