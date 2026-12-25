"use client";

import { type MouseEvent, type ReactElement, type ReactNode, type Ref, useId } from "react";
import { ariaOf, type ControlAriaProps, cx } from "../internal/dom.ts";
import { toggleLegendSeries } from "./math.ts";
import { createFills, type FillPattern, type PatternTone, svgIdBase } from "./svg.ts";

export interface SeriesSwatchProps {
  /** Drawn like the mark it names. Default: "rect". */
  readonly kind?: "rect" | "hatch" | "stripe" | "line" | "dashed";
  readonly tone?: PatternTone;
  /** Any CSS color, `var(--…)` included. Wins over `tone`. */
  readonly color?: string;
  readonly stripeColor?: string;
  /** Hollow: the series is hidden. */
  readonly muted?: boolean;
  readonly className?: string;
}

/** The edge of the 10×10 square, 1px, as a filled shape: it takes the same paint as the inside. */
const RIM = "M0 0H10V10H0ZM1 1V9H9V1Z";

/** A 10×10 key for one series: beside a legend's label, or as the `swatch` of a `TooltipBreakdown` row. */
export function SeriesSwatch(props: SeriesSwatchProps): ReactElement {
  const { kind = "rect", tone, color, stripeColor, muted = false, className } = props;
  const pattern: FillPattern = kind === "hatch" || kind === "stripe" ? kind : "solid";
  const spec = { tone, color, stripeColor };
  const { defs, paints } = createFills(svgIdBase(useId()), [{ ...spec, pattern }, spec]);
  const [inside, edge] = [paints[0]!, paints[1]!];
  const isLine = kind === "line" || kind === "dashed";
  return (
    <svg
      className={cx("lu-swatch", className)}
      data-kind={kind}
      data-muted={muted ? "" : undefined}
      width={10}
      height={10}
      aria-hidden="true"
      focusable="false"
    >
      {defs}
      <g className="lu-swatch-ink">
        {kind === "dashed" ? (
          <>
            <rect className="lu-fill" x={0} y={4} width={4} height={2} {...inside} />
            <rect className="lu-fill" x={6} y={4} width={4} height={2} {...inside} />
          </>
        ) : isLine ? (
          <rect className="lu-fill" x={0} y={4} width={10} height={2} {...inside} />
        ) : (
          <rect className="lu-fill" width={10} height={10} {...inside} />
        )}
      </g>
      {isLine ? null : <path className="lu-fill" d={RIM} fillRule="evenodd" {...edge} />}
    </svg>
  );
}

export interface SeriesLegendItem {
  readonly id: string;
  readonly label: ReactNode;
  /** A figure after the label, with tabular digits. */
  readonly value?: ReactNode;
  readonly swatchKind?: SeriesSwatchProps["kind"];
  readonly tone?: PatternTone;
  readonly color?: string;
  readonly stripeColor?: string;
  readonly className?: string;
}

export interface SeriesLegendProps extends ControlAriaProps {
  readonly items: readonly SeriesLegendItem[];
  readonly hidden?: ReadonlySet<string>;
  /**
   * Makes each item a button: a click hides or shows its series, and with Alt or Meta shows it alone (and everything
   * again when it already is). Leave it out for a legend to read.
   */
  readonly onHiddenChange?: (nextHidden: Set<string>) => void;
  readonly dense?: boolean;
  readonly className?: string;
  readonly ref?: Ref<HTMLDivElement>;
}

const NONE: ReadonlySet<string> = new Set();

/** The names of a chart's series. Hiding one changes only paint: no item moves or changes its width. */
export function SeriesLegend(props: SeriesLegendProps): ReactElement {
  const { items, hidden = NONE, onHiddenChange, dense = false, className, ref } = props;
  const named = Boolean(props["aria-label"] || props["aria-labelledby"]);

  const onClick = (event: MouseEvent, id: string): void => {
    const mode = event.altKey || event.metaKey ? "solo" : "toggle";
    onHiddenChange?.(
      toggleLegendSeries(
        items.map((item) => item.id),
        hidden,
        id,
        mode,
      ),
    );
  };

  return (
    <div
      ref={ref}
      role={onHiddenChange || named ? "group" : undefined}
      className={cx("lu-legend", className)}
      data-dense={dense ? "" : undefined}
      {...ariaOf(props)}
    >
      {items.map((item) => {
        const off = hidden.has(item.id);
        const content = (
          <>
            <SeriesSwatch
              kind={item.swatchKind}
              tone={item.tone}
              color={item.color}
              stripeColor={item.stripeColor}
              muted={off}
            />
            <span className="lu-legend-label">{item.label}</span>
            {item.value === undefined || item.value === null ? null : (
              <span className="lu-legend-value">{item.value}</span>
            )}
          </>
        );
        const shared = {
          className: cx("lu-legend-item", item.className),
          "data-hidden": off ? "" : undefined,
        };
        return onHiddenChange ? (
          <button
            key={item.id}
            type="button"
            aria-pressed={!off}
            onClick={(event) => onClick(event, item.id)}
            {...shared}
          >
            {content}
          </button>
        ) : (
          <span key={item.id} {...shared}>
            {content}
          </span>
        );
      })}
    </div>
  );
}
