"use client";

import { type ReactElement, type ReactNode, type Ref, useId, useRef } from "react";
import { Tooltip } from "../controls/Tooltip.tsx";
import { ariaOf, type ControlAriaProps, cx, dataPropsOf } from "../internal/dom.ts";
import { clamp, columnBandLayout, hitIndexAtX, semanticKeys, stackedColumnHeights } from "./math.ts";
import { chartDefs, createFills, type FillPattern, type PatternTone, percent, svgIdBase } from "./svg.ts";
import { useChartScrub } from "./useChartScrub.ts";
import { useBothRefs, useElementWidth, useOwnRef } from "./useElementWidth.ts";

export interface SparkBarSegment {
  readonly id: string;
  readonly value: number;
  readonly tone?: PatternTone;
  /** Any CSS color, `var(--…)` included. Wins over `tone`. */
  readonly color?: string;
  readonly pattern?: FillPattern;
  readonly className?: string;
}

export interface SparkBarTick {
  readonly id: string;
  readonly tone?: PatternTone;
  readonly color?: string;
  readonly className?: string;
}

export interface SparkBarBucket {
  readonly id: string;
  /** A bar of one part. `segments` replaces it. */
  readonly value?: number;
  /** From the baseline up. */
  readonly segments?: readonly SparkBarSegment[];
  /** Marks under the bar, side by side, in the band `tickBandPx` keeps. */
  readonly ticks?: readonly SparkBarTick[];
  /** A wider gap with a line in it before this bar: a new month, a reset. */
  readonly dividerBefore?: boolean;
  /** Lighter: provisional, not final. */
  readonly muted?: boolean;
  /** The bucket in words, spoken when the keyboard gets to it. */
  readonly ariaValueText?: string;
}

export interface SparkBarsProps extends ControlAriaProps {
  /** For the chart's own element. */
  readonly [key: `data-${string}`]: string | number | boolean | undefined;
  readonly buckets: readonly SparkBarBucket[];
  /** The amount a full bar stands for. Default, and at least: the largest bucket. */
  readonly max?: number;
  /** The whole chart, ticks included, px. Default: 32. */
  readonly height?: number;
  /** Between bars, px. Default: 2. */
  readonly gapPx?: number;
  /** Of a bar's top corners, px. Default: 1.5. */
  readonly barRadius?: number;
  /** The least height of a bar that holds anything, px. Default: 2. */
  readonly minBarPx?: number;
  /**
   * The height of a quiet tick on the baseline for a `value` of exactly 0, px. Default: 0, which draws none. A bucket with
   * no `value` stays empty: nothing is known of it.
   */
  readonly zeroBarPx?: number;
  /** The least height of each part of a bar, where the bar has the room, px. Default: 2. */
  readonly minSegmentPx?: number;
  /** The height kept under the bars for `ticks`, whether there are any or not, px. Default: 0, which draws none. */
  readonly tickBandPx?: number;
  /** A tooltip for the bucket under the pointer or the keyboard. With it the chart is a Tab stop. */
  readonly renderTooltip?: (bucket: SparkBarBucket, index: number) => ReactNode;
  /** With it, too, the chart is a Tab stop. */
  readonly onActiveIndexChange?: (index: number | null) => void;
  readonly className?: string;
  readonly ref?: Ref<HTMLDivElement>;
}

/** Between the bars' baseline and the ticks, px. */
const TICK_GAP = 1;

const orZero = (v: number): number => (Number.isFinite(v) && v > 0 ? v : 0);

function partsOf(bucket: SparkBarBucket): readonly SparkBarSegment[] {
  return bucket.segments ?? [{ id: "value", value: bucket.value ?? 0 }];
}

/**
 * A row of small columns, a day or an hour each. Every column answers the pointer over its full height, one with nothing
 * in it too. With `renderTooltip` or `onActiveIndexChange` it also answers the arrow, Page, Home and End keys.
 */
export function SparkBars(props: SparkBarsProps): ReactElement {
  const { buckets, max = 0, height: asked = 32, gapPx = 2, barRadius = 1.5, minBarPx = 2, minSegmentPx = 2 } = props;
  const { renderTooltip, onActiveIndexChange, className, ref } = props;
  const [root, attach] = useOwnRef(ref);
  const width = useElementWidth(root);
  const height = orZero(asked);
  const radius = orZero(barRadius);
  const tickBand = Math.min(orZero(props.tickBandPx ?? 0), height);
  const plotH = Math.max(0, height - (tickBand > 0 ? tickBand + TICK_GAP : 0));
  const zeroBar = Math.min(orZero(props.zeroBarPx ?? 0), plotH);
  const interactive = Boolean(renderTooltip || onActiveIndexChange) && buckets.length > 0;

  const dividers = new Set(buckets.flatMap((bucket, i) => (bucket.dividerBefore && i > 0 ? [i] : [])));
  const bands = columnBandLayout(buckets.length, width, { gap: gapPx, dividerBefore: dividers });
  const columns = stackedColumnHeights(
    buckets.map((bucket) => partsOf(bucket).map((part) => part.value)),
    max,
    plotH,
    { minBarPx, minSegmentPx },
  );
  const keys = semanticKeys(
    "bar",
    buckets.map((bucket) => bucket.id),
  );
  const idBase = svgIdBase(useId());
  const { defs, paints } = createFills(idBase, buckets.flatMap(partsOf));
  /** One for all the bars: the top part of each runs on past the baseline. */
  const plotClip = `${idBase}-c0`;
  /** Laid out in px, drawn in shares: a server's HTML and a resized pane are right before the next measurement. */
  const across = (px: number): string => percent(px / width);

  const { surfaceRef, activeIndex, anchorRect, clear, surfaceProps } = useChartScrub({
    count: interactive ? buckets.length : 0,
    getLocalRect: (i) => {
      const band = bands[i];
      return band ? { x: band.x, y: 0, width: band.width, height } : null;
    },
    resolveIndexFromPoint: (x) => hitIndexAtX(bands, clamp(x, 0, width)),
    getAnnouncement: (i) => buckets[i]?.ariaValueText ?? "",
    onActiveIndexChange,
  });
  const attachBoth = useBothRefs(attach, surfaceRef);

  // The cursor fades out where it was.
  const lastActive = useRef(0);
  if (activeIndex !== null) lastActive.current = activeIndex;
  const cursor = bands[Math.min(lastActive.current, bands.length - 1)];

  const named = Boolean(props["aria-label"] || props["aria-labelledby"]);
  let firstPaint = 0;
  const chart = (
    <div
      ref={attachBoth}
      // An image takes no arrow keys from a screen reader; an application passes them on.
      role={interactive ? "application" : named ? "img" : undefined}
      className={cx("lu-spark", className)}
      {...dataPropsOf(props)}
      {...ariaOf(props)}
      {...(interactive ? surfaceProps : {})}
    >
      <svg className="lu-chart" width="100%" height={height} aria-hidden="true" focusable="false">
        {chartDefs(defs, [
          <clipPath key="plot" id={plotClip}>
            <rect x={0} y={0} width="100%" height={plotH} />
          </clipPath>,
        ])}
        {interactive && cursor ? (
          <rect
            className="lu-spark-cursor"
            data-active={activeIndex === null ? undefined : ""}
            x={across(cursor.hitX0)}
            width={across(cursor.hitX1 - cursor.hitX0)}
            height={height}
          />
        ) : null}
        {buckets.map((bucket, i) => {
          const band = bands[i]!;
          const column = columns[i]!;
          const parts = partsOf(bucket);
          const partKeys = semanticKeys(
            "part",
            parts.map((part) => part.id),
          );
          const paintAt = firstPaint;
          firstPaint += parts.length;
          const topPart = column.segments.findLastIndex((h) => h > 0);
          let below = 0;
          const shapes = parts.map((part, k) => {
            const h = column.segments[k]!;
            below += h;
            const isTop = k === topPart;
            return (
              <rect
                key={partKeys[k]}
                className={cx("lu-fill", part.className)}
                x={across(band.x)}
                width={across(band.width)}
                // Not above the plot by a rounding error, which would cut a hair off the top.
                y={Math.max(0, plotH - below)}
                // The top one runs on under the next: only its upper corners show as round.
                height={isTop ? h + radius : h}
                rx={isTop ? radius : 0}
                {...paints[paintAt + k]}
              />
            );
          });
          const ticks = tickBand > 0 ? (bucket.ticks ?? []) : [];
          const tickKeys = semanticKeys(
            "tick",
            ticks.map((tick) => tick.id),
          );
          return (
            <g
              key={keys[i]}
              data-active={i === activeIndex ? "" : undefined}
              data-muted={bucket.muted ? "" : undefined}
            >
              {dividers.has(i) ? (
                <line
                  className="lu-spark-divider"
                  x1={across((bands[i - 1]!.x + bands[i - 1]!.width + band.x) / 2)}
                  x2={across((bands[i - 1]!.x + bands[i - 1]!.width + band.x) / 2)}
                  y1={0}
                  y2={height}
                  strokeWidth={1}
                />
              ) : null}
              <g className="lu-spark-bar" clipPath={`url(#${plotClip})`}>
                {/* Top first, so the parts under it cover where it runs on. */}
                {shapes.toReversed()}
                {zeroBar > 0 && !bucket.segments && bucket.value === 0 ? (
                  <rect
                    className="lu-fill lu-spark-zero"
                    data-tone="muted"
                    x={across(band.x)}
                    width={across(band.width)}
                    y={plotH - zeroBar}
                    height={zeroBar}
                  />
                ) : null}
              </g>
              {ticks.map((tick, k) => (
                <rect
                  key={tickKeys[k]}
                  className={cx("lu-fill", "lu-spark-tick", tick.className)}
                  x={across(band.x + (k * band.width) / ticks.length)}
                  y={height - tickBand}
                  width={across(band.width / ticks.length)}
                  height={tickBand}
                  {...(tick.color ? { fill: tick.color } : { "data-tone": tick.tone ?? "danger" })}
                />
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );

  const active = activeIndex === null ? undefined : buckets[activeIndex];
  return (
    <>
      {chart}
      {renderTooltip ? (
        <Tooltip
          content={active ? renderTooltip(active, activeIndex!) : null}
          open={activeIndex !== null}
          onOpenChange={(open) => {
            if (!open) clear();
          }}
          anchorRef={root}
          anchorRect={anchorRect}
          interactive={false}
        />
      ) : null}
    </>
  );
}
