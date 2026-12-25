// How every pattern paints without a `style` attribute or a `<style>` element: geometry and colors are SVG attributes,
// tones are `data-tone` rules in patterns.css, and hatches are SVG `<pattern>`s, which forced colors leave alone.

import { createElement, type ReactElement } from "react";
import { cx } from "../internal/dom.ts";
import type { FillEdge } from "./math.ts";

/** A fill's meaning. The colors follow the look and theme; `color` on a mark takes any CSS color instead. */
export type PatternTone = "accent" | "ok" | "warn" | "danger" | "neutral" | "ink" | "muted";

/** `hatch` is lines of the color over whatever is behind; `stripe` is a second color over the first. */
export type FillPattern = "solid" | "hatch" | "stripe";

export interface FillSpec {
  readonly tone?: PatternTone | undefined;
  readonly color?: string | undefined;
  readonly stripeColor?: string | undefined;
  readonly pattern?: FillPattern | undefined;
}

/** The attributes that color one `.lu-fill` shape. */
export interface FillPaint {
  readonly fill?: string;
  readonly "data-tone"?: PatternTone;
}

/** The side of a pattern's tile, and the width of its line: half the tile for a hatch, a third for a stripe. */
const TILE = 6;
const HATCH_LINE = 3;
const STRIPE_LINE = 2;

/** An id for `url(#…)`, from `useId()`: its colons and guillemets do not work there. */
export function svgIdBase(reactId: string): string {
  return `lu-${reactId.replace(/[^A-Za-z0-9_-]/g, "")}`;
}

/** A share as a percentage attribute, with no exponent and no float noise. */
export function percent(share: number): string {
  return `${Number((share * 100).toFixed(4))}%`;
}

function solidPaint({ color, tone }: FillSpec, fallback: PatternTone): FillPaint {
  return color ? { fill: color } : { "data-tone": tone ?? fallback };
}

function patternElement(id: string, spec: FillSpec, fallback: PatternTone): ReactElement {
  const paint = solidPaint(spec, fallback);
  const lines =
    spec.pattern === "stripe"
      ? [
          createElement("rect", { key: "base", className: "lu-fill", width: TILE, height: TILE, ...paint }),
          createElement("rect", {
            key: "line",
            className: spec.stripeColor ? undefined : "lu-fill-gap",
            width: STRIPE_LINE,
            height: TILE,
            fill: spec.stripeColor,
          }),
        ]
      : createElement("rect", { className: "lu-fill", width: HATCH_LINE, height: TILE, ...paint });
  return createElement(
    "pattern",
    { key: id, id, width: TILE, height: TILE, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
    lines,
  );
}

export interface Fills {
  /** The `<defs>` the paints point at, null when every fill is solid. */
  readonly defs: ReactElement | null;
  /** One paint per spec, in order. */
  readonly paints: readonly FillPaint[];
}

/** Paints for a list of fills. Fills that look the same share one `<pattern>`. `idBase` comes from `svgIdBase`. */
export function createFills(idBase: string, specs: readonly FillSpec[], fallback: PatternTone = "accent"): Fills {
  const patterns = new Map<string, ReactElement>();
  const ids = new Map<string, string>();
  const paints = specs.map((spec): FillPaint => {
    if (spec.pattern !== "hatch" && spec.pattern !== "stripe") return solidPaint(spec, fallback);
    const look = JSON.stringify([
      spec.pattern,
      spec.color || (spec.tone ?? fallback),
      Boolean(spec.color),
      spec.pattern === "stripe" ? spec.stripeColor : null,
    ]);
    let id = ids.get(look);
    if (id === undefined) {
      id = `${idBase}-p${ids.size}`;
      ids.set(look, id);
      patterns.set(id, patternElement(id, spec, fallback));
    }
    return { fill: `url(#${id})` };
  });
  return { defs: patterns.size > 0 ? createElement("defs", null, [...patterns.values()]) : null, paints };
}

export interface SegmentViewportOptions {
  readonly key: string;
  /** Shares of the parent viewport's width. */
  readonly x0: number;
  readonly x1: number;
  readonly edge: FillEdge;
  /** The cap's radius, px: half the bar's height. */
  readonly radius: number;
  readonly paint?: FillPaint;
  /** On the shape that is painted. */
  readonly className?: string | undefined;
  /** How far it runs on under a segment that touches it, as a share: two edges on half a pixel would show the track. */
  readonly under?: number;
}

/**
 * One stretch of a horizontal bar. A nested `<svg>` cuts it, so its `x` and `width` run as CSS transitions in every
 * browser (a `<clipPath>` does not), and a shape twice as wide keeps one end round and the other square.
 */
export function segmentViewport(options: SegmentViewportOptions): ReactElement {
  const { key, x0, x1, edge, radius, paint, className, under = 0 } = options;
  const touches = x1 > x0 && (edge === "start" || edge === "mid");
  const half = edge === "start" || edge === "end";
  return createElement(
    "svg",
    {
      key,
      className: "lu-seg-vp",
      "data-edge": edge,
      x: percent(x0),
      y: 0,
      width: percent(Math.min(1, x1 + (touches ? under : 0)) - x0),
      height: "100%",
    },
    createElement("rect", {
      className: cx("lu-fill", className),
      x: edge === "end" ? "-100%" : 0,
      width: half ? "200%" : "100%",
      height: "100%",
      rx: edge === "mid" ? 0 : radius,
      ...paint,
    }),
  );
}
