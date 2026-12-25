"use client";

import { type ReactElement, type ReactNode, type Ref, useId } from "react";
import { ariaOf, type ControlAriaProps, cx } from "../internal/dom.ts";
import { clamp01, type FillEdge, type MeterSegmentInput, resolveMeterSegments, semanticKeys } from "./math.ts";
import { createFills, type FillPattern, type PatternTone, percent, segmentViewport, svgIdBase } from "./svg.ts";
import { useElementWidth, useOwnRef } from "./useElementWidth.ts";

export interface MeterZone {
  readonly id: string;
  /** Its share of the track, left to right. */
  readonly widthShare: number;
  readonly tone?: "neutral" | "warn" | "danger" | "tint";
  readonly className?: string;
}

export interface MeterMark {
  readonly id: string;
  /** 0 to 1 on the track. A mark outside it is not drawn; an `elapsed` or `ghost` one stops at its end. */
  readonly at: number;
  /**
   * `threshold` (default) is a line as tall as the bar, `divider` a dashed one a little taller, `elapsed` the tallest.
   * `ghost` is the outline of a second reading, from the start to `at`.
   */
  readonly kind?: "threshold" | "divider" | "elapsed" | "ghost";
  readonly tone?: "neutral" | "danger";
}

export interface MeterFill extends MeterSegmentInput {
  readonly tone?: PatternTone;
  /** Any CSS color, `var(--…)` included. Wins over `tone`. */
  readonly color?: string;
  readonly stripeColor?: string;
  readonly pattern?: FillPattern;
  readonly className?: string;
}

export interface ZonedMeterProps extends ControlAriaProps {
  /** Left to right, 0 to 1 on the track. An id that stays the same lets its fill glide to a new width. */
  readonly segments: readonly MeterFill[];
  readonly zones?: readonly MeterZone[];
  readonly marks?: readonly MeterMark[];
  /** The share of the whole width that the 0 to 1 track takes. Default: 1. Less leaves room to draw `overflow`. */
  readonly capShare?: number;
  /**
   * What passes the end of the track, in the track's own unit: 0.25 is a quarter of the track past its end. Drawn after a
   * small gap (`--lu-meter-gap`, default 2px) and held inside the room `capShare` leaves, so it needs one below 1.
   */
  readonly overflow?: { readonly share: number; readonly tone?: "warn" | "danger"; readonly pattern?: FillPattern };
  /** The least width of a fill that holds anything, px. Default: 3. */
  readonly minFillPx?: number;
  /** The reading is old: fills lose their color and the track gets an outline. */
  readonly stale?: boolean;
  readonly className?: string;
  readonly ref?: Ref<HTMLDivElement>;
}

/** The height patterns.css gives a meter, px. */
const HEIGHT = 8;
const RADIUS = HEIGHT / 2;
/** The room `overflow` starts after when `--lu-meter-gap` is not set, px. */
const OVERFLOW_GAP = 2;
/** How far a mark runs past the bar, px, in the order they are painted: the later one is on top. */
const OVERHANG = { ghost: 0, divider: 2, threshold: 0, elapsed: 3 } as const;
const PAINT_ORDER = Object.keys(OVERHANG);
/** This close to an end of the track is that end. */
const AT_END = 1e-4;

function edgeOf(roundStart: boolean, roundEnd: boolean): FillEdge {
  if (roundStart) return roundEnd ? "only" : "start";
  return roundEnd ? "end" : "mid";
}

function Mark(props: { mark: MeterMark; x: number }): ReactElement {
  const { mark, x } = props;
  const kind = mark.kind ?? "threshold";
  const line = { x1: 0, x2: 0, y1: -OVERHANG[kind], y2: HEIGHT + OVERHANG[kind] };
  return (
    <>
      {kind === "ghost" ? (
        <svg
          className="lu-seg-vp lu-mark-span"
          data-tone={mark.tone}
          x={0}
          width={percent(x)}
          height="100%"
          aria-hidden="true"
        >
          <line className="lu-mark-ink" x1={0} x2="100%" y1={0.5} y2={0.5} strokeWidth={1} strokeDasharray="3 2" />
          <line
            className="lu-mark-ink"
            x1={0}
            x2="100%"
            y1={HEIGHT - 0.5}
            y2={HEIGHT - 0.5}
            strokeWidth={1}
            strokeDasharray="3 2"
          />
        </svg>
      ) : null}
      {/* Drawn around x = 0 of a viewport that only carries the place: its x runs as a transition, a line's does not. */}
      <svg
        className="lu-mark"
        data-kind={kind}
        data-tone={mark.tone}
        x={percent(x)}
        width={1}
        height="100%"
        overflow="visible"
        aria-hidden="true"
      >
        <line className="lu-mark-halo" {...line} strokeWidth={3} />
        <line
          className="lu-mark-ink"
          {...line}
          strokeWidth={1}
          strokeDasharray={kind === "divider" ? "2 2" : undefined}
        />
      </svg>
    </>
  );
}

/**
 * A gauge from 0 to 1: fills over zones, with marks that read on any fill. It is one image to a screen reader, so give it
 * an `aria-label` with its figures, and put what can be pressed beside it (`MeterRow`'s `action`).
 */
export function ZonedMeter(props: ZonedMeterProps): ReactElement {
  const { segments, zones = [], marks = [], overflow, minFillPx = 3, stale = false, className, ref } = props;
  const [root, attach] = useOwnRef(ref);
  const width = useElementWidth(root);
  const cap = clamp01(props.capShare ?? 1) || 1;
  const runway = 1 - cap;
  // With room past it, the end of the track is square: it says exactly where the cap is.
  const roundEnd = runway === 0;
  const minFill = Number.isFinite(minFillPx) && minFillPx > 0 ? minFillPx : 0;

  const { defs, paints } = createFills(svgIdBase(useId()), [
    ...segments,
    // Painted with no overflow too: it shrinks in its color.
    ...(runway > 0 ? [{ tone: overflow?.tone ?? "danger", pattern: overflow?.pattern ?? "hatch" }] : []),
  ]);
  const fills = resolveMeterSegments("fill", segments, { trackPx: width * cap, minPx: minFill });

  const zoneKeys = semanticKeys(
    "zone",
    zones.map((zone) => zone.id),
  );
  let zoneEnd = 0;
  const bands = zones.map((zone, i) => {
    const x0 = zoneEnd;
    zoneEnd = clamp01(x0 + clamp01(zone.widthShare));
    return { zone, key: zoneKeys[i]!, x0, x1: zoneEnd };
  });

  const past = overflow && overflow.share > 0 ? overflow.share * cap : 0;
  const pastFloor = past > 0 ? (minFill + OVERFLOW_GAP) / width : 0;
  const pastWidth = Math.min(runway, Math.max(past, pastFloor));

  const markKeys = semanticKeys(
    "mark",
    marks.map((mark) => mark.id),
  );
  const drawnMarks = marks
    .map((mark, i) => ({ mark, key: markKeys[i]!, order: PAINT_ORDER.indexOf(mark.kind ?? "threshold") }))
    .filter(({ mark }) =>
      mark.kind === "elapsed" || mark.kind === "ghost" ? !Number.isNaN(mark.at) : mark.at >= 0 && mark.at <= 1,
    )
    .sort((a, b) => a.order - b.order);

  const named = Boolean(props["aria-label"] || props["aria-labelledby"]);
  const under = 0.5 / width;
  return (
    <div
      ref={attach}
      role={named ? "img" : undefined}
      className={cx("lu-meter", className)}
      data-stale={stale ? "" : undefined}
      {...ariaOf(props)}
    >
      <svg className="lu-chart" width="100%" height="100%" aria-hidden="true" focusable="false">
        {defs}
        <svg className="lu-seg-vp lu-meter-cap" x={0} width={percent(cap)} height="100%" aria-hidden="true">
          {segmentViewport({
            key: "track",
            x0: 0,
            x1: 1,
            edge: edgeOf(true, roundEnd),
            radius: RADIUS,
            className: "lu-track",
          })}
          {bands.map(({ zone, key, x0, x1 }) =>
            segmentViewport({
              key,
              x0,
              x1,
              edge: edgeOf(x0 <= AT_END, roundEnd && x1 >= 1 - AT_END),
              radius: RADIUS,
              className: cx("lu-zone", `lu-zone-${zone.tone ?? "neutral"}`, zone.className),
            }),
          )}
          <g className="lu-meter-fills">
            {fills.map((fill, i) => {
              const atCap = !roundEnd && fill.x1 >= 1 - AT_END;
              return segmentViewport({
                key: fill.key,
                x0: fill.x0,
                x1: fill.x1,
                edge: atCap ? edgeOf(fill.edge === "only" || fill.edge === "start", false) : fill.edge,
                radius: RADIUS,
                paint: paints[i]!,
                className: fill.className,
                under: atCap ? 0 : under / cap,
              });
            })}
          </g>
        </svg>
        {runway > 0 ? (
          <g className="lu-meter-fills">
            {segmentViewport({
              key: "past",
              x0: cap,
              x1: cap + pastWidth,
              edge: "end",
              radius: RADIUS,
              paint: paints[segments.length]!,
              className: "lu-meter-past",
            })}
            {pastWidth > 0 ? (
              <rect className="lu-meter-gap" x={percent(cap)} width={OVERFLOW_GAP} height="100%" />
            ) : null}
          </g>
        ) : null}
        {drawnMarks.map(({ mark, key }) => (
          <Mark key={key} mark={mark} x={clamp01(mark.at) * cap} />
        ))}
      </svg>
    </div>
  );
}

export interface MeterGroupProps {
  readonly children: ReactNode;
  readonly className?: string;
}

/** Meters under each other on one axis: every `MeterRow` in it shares the same three columns. */
export function MeterGroup({ children, className }: MeterGroupProps): ReactElement {
  return <div className={cx("lu-meters", className)}>{children}</div>;
}

export interface MeterRowProps {
  readonly label: ReactNode;
  /** A `ZonedMeter`. */
  readonly meter: ReactNode;
  readonly figure?: ReactNode;
  /** A button or link, next to the figure and outside the meter's image. */
  readonly action?: ReactNode;
  readonly className?: string;
}

/** A label, its meter, and at the right its figure and what can be done about it. */
export function MeterRow({ label, meter, figure, action, className }: MeterRowProps): ReactElement {
  return (
    <div className={cx("lu-meter-row", className)}>
      <span className="lu-meter-label">{label}</span>
      <div className="lu-meter-cell">{meter}</div>
      <div className="lu-meter-end">
        {figure === undefined || figure === null ? null : <span className="lu-meter-figure">{figure}</span>}
        {action}
      </div>
    </div>
  );
}
