// The Patterns pages and the charts drawn with them, as a server renders them: they render at all, the kit's part has no
// inline style, and the hooks scripts/qa.mjs reads are there.
import { type ComponentType, createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LIBRARY_LAYERS } from "../apps/web/src/catalogue.ts";
import { summarize } from "../apps/web/src/specimens/dashboard-model.ts";
import { Daily, Kpis, PoolsPane } from "../apps/web/src/specimens/dashboard-panes.tsx";
import { EXPLORATION_SPECIMENS, SPECIMENS } from "../apps/web/src/specimens/index.ts";
import { HISTORY_DAYS } from "../apps/web/src/specimens/ledger-data.ts";

const render = (page: ComponentType): string => renderToStaticMarkup(createElement(page));
const count = (html: string, pattern: RegExp): number => (html.match(pattern) ?? []).length;

const HOOKS: Readonly<Record<string, readonly string[]>> = {
  "stacked-bar": ["sb-pools", "sb-fills", "sb-least", "sb-foot"],
  "zoned-meter": ["zm-pools", "zm-seams", "zm-tones", "zm-raised"],
  "spark-bars": ["sp-daily", "sp-plain", "sp-own", "sp-active"],
  "series-legend": ["sl-pools", "sl-kinds", "sl-tip"],
  "kpi-grid": [],
};

describe("pattern pages", () => {
  const parts = LIBRARY_LAYERS.find((layer) => layer.id === "patterns")!.parts.map((part) => part.id);

  it("have one hook list each", () => {
    expect(Object.keys(HOOKS).sort()).toEqual([...parts].sort());
  });

  it.each(Object.entries(HOOKS))("%s renders with no inline style and with its hooks", (part, hooks) => {
    const html = render(SPECIMENS[`patterns/${part}`]!);
    expect(html).toContain(`data-specimen="${part}"`);
    for (const hook of hooks) expect(html).toContain(`data-testid="${hook}"`);
    // The knob bar is not a pattern: a Segmented places its thumb with a style of its own.
    const stage = html.slice(html.indexOf('class="lab-stage'));
    expect(stage).not.toMatch(/\sstyle=|<style/);
    expect(stage).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("draws seven tones on four zones, and one day with nothing in it", () => {
    const tones = render(SPECIMENS["patterns/zoned-meter"]!).split('data-testid="zm-tones"')[1]!;
    expect(count(tones, /class="lu-meter"/g)).toBe(7);
    expect(count(tones, /lu-zone-danger/g)).toBe(7);
    const daily = render(SPECIMENS["patterns/spark-bars"]!)
      .split('data-testid="sp-daily"')[1]!
      .split("data-testid")[0]!;
    const bars = [...daily.matchAll(/<g class="lu-spark-bar"[^>]*>(.*?)<\/g>/g)].map((m) => m[1]!);
    expect(bars).toHaveLength(30);
    expect(bars.filter((bar) => count(bar, /<rect /g) === count(bar, / height="0"/g))).toHaveLength(1);
    expect(count(daily, /data-muted=""/g)).toBe(2);
    expect(count(daily, /lu-spark-divider/g)).toBe(1);
  });
});

describe("charts on the patterns", () => {
  it("the exploration keeps the hooks it had, and draws its bars and meters with the kit", () => {
    const html = render(EXPLORATION_SPECIMENS.charts!);
    expect(count(html, /class="lab-chart-plot"/g)).toBe(1);
    expect(count(html, /class="lab-spark-plot"/g)).toBe(4);
    expect(count(html, /role="slider"/g)).toBe(5);
    expect(count(html, /class="lab-meter"/g)).toBe(6);
    for (const part of ["head", "track", "pace"])
      expect(count(html, new RegExp(`class="lab-meter-${part}"`, "g"))).toBe(6);
    for (const zone of ["watch", "over"]) expect(count(html, new RegExp(`data-zone="${zone}"`, "g"))).toBe(3);
    expect(count(html, /class="lu-meter"/g)).toBe(6);
    expect(count(html, /class="lu-spark"/g)).toBe(4);
    expect(count(html, /class="lab-line"/g)).toBe(3);
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it("the dashboard's panes render theirs", () => {
    const filters = { pools: ["burst", "edge"], days: 7, end: HISTORY_DAYS - 1, estimates: true } as const;
    const pane = (element: ReactElement): string => renderToStaticMarkup(element);
    const kpis = pane(createElement(Kpis, { filters, summary: summarize(filters) }));
    expect(count(kpis, /class="lu-spark lab-micro-plot"/g)).toBe(4);
    expect(count(kpis, /class="lu-bar lab-mixbar"/g)).toBe(1);
    const pools = pane(createElement(PoolsPane, { filters }));
    expect(count(pools, /class="lu-meter"/g)).toBe(2);
    expect(count(pools, /class="lu-bar lab-mixbar"/g)).toBe(3);
    expect(pane(createElement(Daily, { filters }))).toContain('class="lab-dsc-plot"');
    expect(kpis + pools).not.toMatch(/NaN|Infinity/);
  });
});
