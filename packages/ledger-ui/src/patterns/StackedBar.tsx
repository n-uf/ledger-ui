"use client";

import { type ReactElement, type ReactNode, type Ref, useId } from "react";
import { Tooltip } from "../controls/Tooltip.tsx";
import { ariaOf, type ControlAriaProps, cx, dataPropsOf } from "../internal/dom.ts";
import { clamp, clamp01, resolveMeterSegments } from "./math.ts";
import {
  chartDefs,
  createClips,
  createFills,
  type FillPattern,
  type PatternTone,
  segmentRect,
  svgIdBase,
} from "./svg.ts";
import { useChartScrub } from "./useChartScrub.ts";
import { useBothRefs, useElementWidth, useOwnRef } from "./useElementWidth.ts";

export interface StackedBarSegment {
  /** Stays the same while the value changes, so the segment glides to its new width. */
  readonly id: string;
  /** Not a positive number: no width. */
  readonly value: number;
  readonly tone?: PatternTone;
  /** Any CSS color, `var(--…)` included. Wins over `tone`. */
  readonly color?: string;
  /** The second color of `pattern: "stripe"`. */
  readonly stripeColor?: string;
  readonly pattern?: FillPattern;
  readonly className?: string;
  /** The segment in words. All of them together describe the bar to a screen reader. */
  readonly ariaValueText?: string;
}

export interface StackedBarProps extends ControlAriaProps {
  /** For the bar's own element. What the kit sets itself (`data-size`) wins. */
  readonly [key: `data-${string}`]: string | number | boolean | undefined;
  readonly segments: readonly StackedBarSegment[];
  /** What the full width stands for. Default, and at least: the sum of the segments. More leaves a quiet track. */
  readonly total?: number;
  /** 5, 8 or 10px high. Default: "sm". */
  readonly size?: "xs" | "sm" | "md";
  /** Between segments, px. Default: 0. */
  readonly gapPx?: number;
  /** The least width of a segment that holds anything, px. Default: 0. */
  readonly minSegmentPx?: number;
  /** A tooltip per segment, for the pointer. What only it says belongs in `ariaValueText` too. */
  readonly renderTooltip?: (segment: StackedBarSegment, index: number) => ReactNode;
  /** One tooltip for the whole bar. `renderTooltip` replaces it. */
  readonly tooltip?: ReactNode;
  readonly className?: string;
  readonly ref?: Ref<HTMLDivElement>;
}

/** The heights patterns.css gives each size, px: a round cap needs half of one as a number. */
const HEIGHT = { xs: 5, sm: 8, md: 10 } as const;

interface Span {
  readonly key: string;
  readonly x0: number;
  readonly x1: number;
  readonly edge: "only" | "start" | "end" | "mid";
}

/** Where each segment sits, as shares of the bar. Gaps come off the bar first, and never take more than half of it. */
function layOut(
  segments: readonly StackedBarSegment[],
  options: { total: number | undefined; width: number; gapPx: number; minPx: number },
): Span[] {
  const { width, gapPx, minPx } = options;
  const values = segments.map(({ value }) => (Number.isFinite(value) && value > 0 ? value : 0));
  const sum = values.reduce((a, b) => a + b, 0);
  const whole = Math.max(sum, Number.isFinite(options.total) ? options.total! : 0);
  let end = 0;
  const parts = values.map((value, i) => {
    end += value;
    return { id: segments[i]!.id, x1: whole > 0 ? clamp01(end / whole) : 0 };
  });
  const resolve = (trackPx: number) => resolveMeterSegments("seg", parts, { trackPx, minPx });
  // Counted as drawn: next to a large amount a tiny one may have no width, and then no gap either.
  const gaps = Math.max(0, resolve(width).filter(({ x0, x1 }) => x1 > x0).length - 1);
  const gap = gaps === 0 ? 0 : clamp(gapPx / width, 0, 0.5 / gaps);
  const room = 1 - gap * gaps;
  let before = 0;
  return resolve(width * room).map(({ key, x0, x1, edge }) => {
    const shift = gap * Math.min(before, gaps);
    if (x1 > x0) before++;
    return { key, x0: x0 * room + shift, x1: x1 * room + shift, edge };
  });
}

/** Parts of a whole on one line. Read as an image named by `aria-label`, or else by its segments' `ariaValueText`. */
export function StackedBar(props: StackedBarProps): ReactElement {
  const { segments, total, size = "sm", gapPx = 0, minSegmentPx = 0, renderTooltip, tooltip, className, ref } = props;
  const [root, attach] = useOwnRef(ref);
  const width = useElementWidth(root);
  const idBase = svgIdBase(useId());
  const { defs, paints } = createFills(idBase, segments);
  const height = HEIGHT[size];
  const spans = layOut(segments, { total, width, gapPx, minPx: minSegmentPx });
  const clips = createClips(idBase);
  const rects = spans.map((span, i) =>
    segmentRect(clips, {
      ...span,
      radius: height / 2,
      paint: paints[i]!,
      className: segments[i]!.className,
      under: gapPx > 0 ? 0 : 0.5 / width,
    }),
  );

  const { surfaceRef, activeIndex, anchorRect, clear, surfaceProps } = useChartScrub({
    count: renderTooltip ? segments.length : 0,
    getLocalRect: (i) => {
      const span = spans[i];
      return span ? { x: span.x0 * width, y: 0, width: (span.x1 - span.x0) * width, height } : null;
    },
    // A gap belongs to the segment before it, and the rest of the track to none.
    resolveIndexFromPoint: (x) => {
      const at = x / width;
      const last = spans.findLastIndex((span) => span.x1 > span.x0);
      const i = spans.findLastIndex((span) => span.x1 > span.x0 && span.x0 <= at);
      return i < 0 || (i === last && at > spans[i]!.x1) ? null : i;
    },
  });
  const attachBoth = useBothRefs(attach, surfaceRef);

  const words = segments
    .map((segment) => segment.ariaValueText)
    .filter(Boolean)
    .join(", ");
  const named = Boolean(props["aria-label"] || props["aria-labelledby"]);
  const { onPointerMove, onPointerLeave } = surfaceProps;
  const bar = (
    <div
      ref={attachBoth}
      role={named || words ? "img" : undefined}
      className={cx("lu-bar", className)}
      {...dataPropsOf(props)}
      data-size={size}
      {...ariaOf(props)}
      {...(words ? (named ? { "aria-description": words } : { "aria-label": words }) : {})}
      {...(renderTooltip ? { onPointerMove, onPointerLeave } : {})}
    >
      <svg className="lu-chart" width="100%" height="100%" aria-hidden="true" focusable="false">
        {chartDefs(defs, clips.defs)}
        <rect className="lu-track" width="100%" height="100%" rx={height / 2} />
        {rects}
      </svg>
    </div>
  );

  if (!renderTooltip) return <Tooltip content={tooltip}>{bar}</Tooltip>;
  const shown = activeIndex === null ? undefined : segments[activeIndex];
  return (
    <>
      {bar}
      <Tooltip
        content={shown ? renderTooltip(shown, activeIndex!) : null}
        open={activeIndex !== null}
        onOpenChange={(open) => {
          if (!open) clear();
        }}
        anchorRef={root}
        anchorRect={anchorRect}
        interactive={false}
      />
    </>
  );
}
