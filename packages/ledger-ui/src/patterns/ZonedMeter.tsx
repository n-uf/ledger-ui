"use client";

import { type ReactElement, type ReactNode, type Ref, useId } from "react";
import { ariaOf, type ControlAriaProps, cx, dataPropsOf } from "../internal/dom.ts";
import { clamp01, type FillEdge, type MeterSegmentInput, resolveMeterSegments, semanticKeys } from "./math.ts";
import {
  chartDefs,
  createClips,
  createFills,
  type FillPattern,
  type PatternTone,
  percent,
  segmentRect,
  svgIdBase,
} from "./svg.ts";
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
  /** On the mark's line, `.lu-mark`. */
  readonly className?: string;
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
  /** For the meter's own element. What the kit sets itself (`data-stale`) wins. */
  readonly [key: `data-${string}`]: string | number | boolean | undefined;
  /** Left to right, 0 to 1 on the track. An id that stays the same lets its fill glide to a new width. */
  readonly segments: readonly MeterFill[];
  readonly zones?: readonly MeterZone[];
  readonly marks?: readonly MeterMark[];
  /**
   * The share of the whole width that the 0 to 1 track takes. Default: 1. Less leaves room to draw `overflow`. 0 is a cap
   * of nothing: no track, zones or fills, and `overflow` starts at the left.
   */
  readonly capShare?: number;
  /**
   * What passes the end of the track, in the track's own unit: 0.25 is a quarter of the track past its end. With a
   * `capShare` of 0 there is no track, and it is a share of the whole width. Drawn after a small gap (`overflowGapPx`) and
   * held inside the room `capShare` leaves, so it needs one below 1. Default: a danger hatch.
   */
  readonly overflow?: {
    readonly share: number;
    readonly tone?: PatternTone;
    /** Any CSS color, `var(--…)` included. Wins over `tone`. */
    readonly color?: string;
    readonly pattern?: FillPattern;
  };
  /** Between the track and its overflow, px. Default: `--lu-meter-gap`, which is 2px. */
  readonly overflowGapPx?: number;
  /** Default: 8. */
  readonly heightPx?: number;
  /** The least width of a fill that holds anything, px. Default: 3. */
  readonly minFillPx?: number;
  /** The reading is old: fills lose their color and the track gets an outline. */
  readonly stale?: boolean;
  readonly className?: string;
  readonly ref?: Ref<HTMLDivElement>;
}

/** A meter's height without `heightPx`, px. */
const HEIGHT = 8;
/** The room `overflow` starts after when neither `overflowGapPx` nor `--lu-meter-gap` is set, px. */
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

/** `clip` cuts the outline of a ghost at its reading. The other kinds have none. */
function Mark(props: { mark: MeterMark; x: number; height: number; clip: string | undefined }): ReactElement {
  const { mark, x, height, clip } = props;
  const kind = mark.kind ?? "threshold";
  const line = { x1: 0, x2: 0, y1: -OVERHANG[kind], y2: height + OVERHANG[kind] };
  return (
    <>
      {clip ? (
        <g className="lu-mark-span" data-tone={mark.tone} clipPath={clip}>
          {[0.5, height - 0.5].map((y, i) => (
            <line
              key={i === 0 ? "top" : "bottom"}
              className="lu-mark-ink"
              x1={0}
              x2="100%"
              y1={y}
              y2={y}
              strokeWidth={1}
              strokeDasharray="3 2"
            />
          ))}
        </g>
      ) : null}
      {/* Drawn around x = 0 of a viewport that only carries the place: its x runs as a transition, a line's does not. */}
      <svg
        className={cx("lu-mark", mark.className)}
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
  const { capShare, heightPx, overflowGapPx } = props;
  const height = heightPx !== undefined && Number.isFinite(heightPx) && heightPx > 0 ? heightPx : HEIGHT;
  const radius = height / 2;
  const cap = capShare !== undefined && Number.isFinite(capShare) ? clamp01(capShare) : 1;
  const runway = 1 - cap;
  // With room past it, the end of the track is square: it says exactly where the cap is.
  const roundEnd = runway === 0;
  const minFill = Number.isFinite(minFillPx) && minFillPx > 0 ? minFillPx : 0;
  const hasCustomGap = overflowGapPx !== undefined && Number.isFinite(overflowGapPx) && overflowGapPx >= 0;
  const overflowGap = hasCustomGap ? overflowGapPx : OVERFLOW_GAP;

  const idBase = svgIdBase(useId());
  const { defs, paints } = createFills(idBase, [
    ...segments,
    // Painted with no overflow too: it shrinks in its color.
    ...(runway > 0
      ? [{ tone: overflow?.tone ?? "danger", color: overflow?.color, pattern: overflow?.pattern ?? "hatch" }]
      : []),
  ]);
  const fills = cap > 0 ? resolveMeterSegments("fill", segments, { trackPx: width * cap, minPx: minFill }) : [];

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

  // With no track there is nothing to be in the unit of, and nothing to keep a gap from.
  const past = overflow && overflow.share > 0 ? (cap > 0 ? overflow.share * cap : clamp01(overflow.share)) : 0;
  const pastFloor = past > 0 ? (minFill + (cap > 0 ? overflowGap : 0)) / width : 0;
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

  // Every shape before the markup: the clips they collect come first in it. All of them are laid out on the whole width, so
  // a `capShare` that changes moves each with its own transition.
  const clips = createClips(idBase);
  const track =
    cap > 0
      ? segmentRect(clips, {
          key: "track",
          x0: 0,
          x1: cap,
          edge: edgeOf(true, roundEnd),
          radius,
          className: "lu-track",
        })
      : null;
  const zoneRects =
    cap > 0
      ? bands.map(({ zone, key, x0, x1 }) =>
          segmentRect(clips, {
            key,
            x0: x0 * cap,
            x1: x1 * cap,
            edge: edgeOf(x0 <= AT_END, roundEnd && x1 >= 1 - AT_END),
            radius,
            className: cx("lu-zone", `lu-zone-${zone.tone ?? "neutral"}`, zone.className),
          }),
        )
      : [];
  const fillRects = fills.map((fill, i) => {
    const atCap = !roundEnd && fill.x1 >= 1 - AT_END;
    return segmentRect(clips, {
      key: fill.key,
      x0: fill.x0 * cap,
      x1: fill.x1 * cap,
      edge: atCap ? edgeOf(fill.edge === "only" || fill.edge === "start", false) : fill.edge,
      radius,
      paint: paints[i]!,
      className: fill.className,
      under: Math.min(0.5 / width, (1 - fill.x1) * cap),
    });
  });
  const pastRect =
    runway > 0
      ? segmentRect(clips, {
          key: "past",
          x0: cap,
          x1: cap + pastWidth,
          edge: cap > 0 ? "end" : "only",
          radius,
          paint: paints[segments.length]!,
          className: "lu-meter-past",
        })
      : null;
  const markShapes = drawnMarks.map(({ mark, key }) => {
    const x = clamp01(mark.at) * cap;
    const clip = mark.kind === "ghost" ? clips.add(key, 0, x) : undefined;
    return <Mark key={key} mark={mark} x={x} height={height} clip={clip} />;
  });

  const named = Boolean(props["aria-label"] || props["aria-labelledby"]);
  return (
    <div
      ref={attach}
      role={named ? "img" : undefined}
      className={cx("lu-meter", className)}
      {...dataPropsOf(props)}
      data-stale={stale ? "" : undefined}
      {...ariaOf(props)}
    >
      <svg className="lu-chart" width="100%" height={height} aria-hidden="true" focusable="false">
        {chartDefs(defs, clips.defs)}
        <g className="lu-meter-cap">
          {track}
          {zoneRects}
          <g className="lu-meter-fills">{fillRects}</g>
        </g>
        {pastRect ? (
          <g className="lu-meter-fills">
            {pastRect}
            {pastWidth > 0 && cap > 0 ? (
              <rect
                className="lu-meter-gap"
                data-custom-gap={hasCustomGap || runway * width < overflowGap ? "" : undefined}
                x={percent(cap)}
                // Never past the end of the chart, whose overflow shows.
                width={Math.min(overflowGap, runway * width)}
                height="100%"
              />
            ) : null}
          </g>
        ) : null}
        {runway > 0 && cap > 0 ? (
          // Seen in forced colors only, where the track and the room past it are the same color.
          <rect className="lu-meter-cap-edge" x={percent(cap)} y={0} width={1} height="100%" />
        ) : null}
        {markShapes}
      </svg>
    </div>
  );
}

export interface MeterGroupProps {
  readonly [key: `data-${string}`]: string | number | boolean | undefined;
  readonly children: ReactNode;
  readonly className?: string;
  readonly ref?: Ref<HTMLDivElement>;
}

/** Meters under each other on one axis: every `MeterRow` in it shares the same three columns. */
export function MeterGroup(props: MeterGroupProps): ReactElement {
  const { children, className, ref } = props;
  return (
    <div ref={ref} className={cx("lu-meters", className)} {...dataPropsOf(props)}>
      {children}
    </div>
  );
}

export interface MeterRowProps {
  readonly [key: `data-${string}`]: string | number | boolean | undefined;
  readonly label: ReactNode;
  /** A `ZonedMeter`. */
  readonly meter: ReactNode;
  readonly figure?: ReactNode;
  /** A button or link, next to the figure and outside the meter's image. */
  readonly action?: ReactNode;
  readonly className?: string;
  readonly ref?: Ref<HTMLDivElement>;
}

/** A label, its meter, and at the right its figure and what can be done about it. */
export function MeterRow(props: MeterRowProps): ReactElement {
  const { label, meter, figure, action, className, ref } = props;
  return (
    <div ref={ref} className={cx("lu-meter-row", className)} {...dataPropsOf(props)}>
      <span className="lu-meter-label">{label}</span>
      <div className="lu-meter-cell">{meter}</div>
      <div className="lu-meter-end">
        {figure === undefined || figure === null ? null : <span className="lu-meter-figure">{figure}</span>}
        {action}
      </div>
    </div>
  );
}
