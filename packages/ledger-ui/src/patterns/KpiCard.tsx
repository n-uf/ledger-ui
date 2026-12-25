"use client";

import { type ReactElement, type ReactNode, type Ref, useEffect, useId, useRef, useState } from "react";
import { ariaOf, type ControlAriaProps, cx, dataPropsOf } from "../internal/dom.ts";
import { useIsoLayoutEffect } from "./useElementWidth.ts";

export interface KpiGridProps {
  readonly [key: `data-${string}`]: string | number | boolean | undefined;
  readonly children: ReactNode;
  readonly className?: string;
  readonly ref?: Ref<HTMLDivElement>;
}

/** Cards side by side, each at least `--lu-kpi-min` wide (default: 180px), with their rows on common lines. */
export function KpiGrid(props: KpiGridProps): ReactElement {
  const { children, className, ref } = props;
  return (
    <div ref={ref} className={cx("lu-kpis", className)} {...dataPropsOf(props)}>
      {children}
    </div>
  );
}

export interface KpiCardProps extends ControlAriaProps {
  readonly [key: `data-${string}`]: string | number | boolean | undefined;
  readonly label: ReactNode;
  /** Quiet, on the label's line: a unit, a period. */
  readonly meta?: ReactNode;
  readonly value: ReactNode;
  /** A bar, a meter or sparkbars under the value. */
  readonly visual?: ReactNode;
  /** More, under the three fixed rows. It scrolls by itself when the card is too short for it. */
  readonly children?: ReactNode;
  /** The name of the scroll area while it scrolls. Default: the card's label. */
  readonly detailLabel?: string;
  readonly className?: string;
  readonly ref?: Ref<HTMLElement>;
}

/** Less than this is a rounding of the browser's zoom, not something to scroll to, px. */
const SLACK = 1.5;

function Detail(props: { label: string | undefined; labelId: string; children: ReactNode }): ReactElement {
  const { label, labelId, children } = props;
  const box = useRef<HTMLDivElement | null>(null);
  const content = useRef<HTMLDivElement | null>(null);
  const [scrolls, setScrolls] = useState(false);
  const [more, setMore] = useState(false);

  const read = useRef(() => {
    const el = box.current;
    if (!el) return;
    // A collapsed card has nothing to reach. Neither state changes a size, so reading never causes another reading.
    const over = el.clientHeight > 0 ? el.scrollHeight - el.clientHeight : 0;
    setScrolls(over > SLACK);
    setMore(over - el.scrollTop > SLACK);
  }).current;

  useIsoLayoutEffect(read, [read]);
  useEffect(() => {
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(read);
    for (const el of [box.current, content.current]) if (el) observer.observe(el);
    return () => observer.disconnect();
  }, [read]);

  return (
    <div
      ref={box}
      className="lu-kpi-detail"
      data-scroll-more={more ? "" : undefined}
      onScroll={read}
      {...(scrolls
        ? { tabIndex: 0, role: "group", ...(label ? { "aria-label": label } : { "aria-labelledby": labelId }) }
        : {})}
    >
      <div ref={content} className="lu-kpi-detail-in">
        {children}
      </div>
    </div>
  );
}

/** One figure: its label, the value and a small chart on rows that never move, and details under them. */
export function KpiCard(props: KpiCardProps): ReactElement {
  const { label, meta, value, visual, children, detailLabel, className, ref } = props;
  const labelId = useId();
  return (
    <section ref={ref} className={cx("lu-kpi", className)} {...dataPropsOf(props)} {...ariaOf(props)}>
      <div className="lu-kpi-head">
        <span id={labelId} className="lu-kpi-label">
          {label}
        </span>
        {meta === undefined || meta === null ? null : <span className="lu-kpi-meta">{meta}</span>}
      </div>
      <div className="lu-kpi-value">{value}</div>
      {visual === undefined || visual === null ? null : <div className="lu-kpi-visual">{visual}</div>}
      {children === undefined || children === null || typeof children === "boolean" ? null : (
        <Detail label={detailLabel} labelId={labelId}>
          {children}
        </Detail>
      )}
    </section>
  );
}
