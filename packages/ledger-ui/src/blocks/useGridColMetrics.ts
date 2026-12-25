"use client";

import { type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { freezeTransitions, measureGridColLeast } from "./fit.ts";
import {
  type ColWidths,
  sameWidths,
  type UseHeadWidthsOptions,
  useDrawnWidths,
  useRoomMoments,
} from "./useHeadWidths.ts";

/** A column of a table built from CSS Grid rows. */
export interface GridColMetricSpec<K extends string = string> {
  readonly key: K;
  /** The custom property on the table that sets the column's width. Without it the column has no `least`. */
  readonly cssVar?: string;
  /** The least when nothing can be measured. Default: 40. */
  readonly minWidth?: number;
}

export interface GridColMetrics<K extends string = string> {
  /** The width each column is drawn at, for `ResizeGrip`'s `currentWidth`. */
  readonly current: ColWidths<K>;
  /** The least width of each column that has a `cssVar`, for `ResizeGrip`'s `minWidth`. */
  readonly least: ColWidths<K>;
}

export interface UseGridColMetricsOptions extends UseHeadWidthsOptions {
  /** On the table while it is measured. Default: `"lu-tbl-measuring"`, see blocks.css. */
  readonly measureClass?: string;
}

const DEFAULT_MIN_WIDTH = 40;

/**
 * What the grips of a CSS Grid table need: each column's drawn width and its least (`measureGridColLeast`). `cols` are in
 * the order of the head's children, and `rowSelector` finds the rows in the table, the head row first.
 *
 * The least is measured on mount, for new `cols`, when a value of `contentDeps` or `measureKey` changes, when the table
 * changes width, on a new look, theme or profile, when fonts load and on `remeasureEvent`. Give `contentDeps` every value
 * the words in the cells follow; its length may change. Nothing on the page scrolls or animates for it. A table that is
 * detached or not laid out keeps the numbers it had, and makes up for the measurement as soon as it has room again.
 */
export function useGridColMetrics<K extends string>(
  tableRef: RefObject<HTMLElement | null>,
  headRef: RefObject<HTMLElement | null>,
  cols: readonly GridColMetricSpec<K>[],
  rowSelector: string,
  contentDeps: readonly unknown[] = [],
  options: UseGridColMetricsOptions = {},
): GridColMetrics<K> {
  const { measureClass, measureKey, remeasureEvent } = options;
  const [least, setLeast] = useState({} as ColWidths<K>);
  // The table the numbers are from. Null while a measurement that was asked for has not succeeded yet.
  const measuredRef = useRef<HTMLElement | null>(null);
  // `cols` is usually written inline: the latest is in a ref, and what the measurement takes from it is a string.
  const colsRef = useRef(cols);
  const colsKey = JSON.stringify(cols.map((col) => [col.key, col.cssVar, col.minWidth]));
  const epoch = useEpoch(contentDeps);

  const measure = useCallback((): void => {
    measuredRef.current = null;
    const table = tableRef.current;
    if (!table?.isConnected || table.getClientRects().length === 0) return;
    if (!(table.getBoundingClientRect().width > 0)) return;
    const next = measureLeast(table, colsRef.current, rowSelector, measureClass);
    measuredRef.current = table;
    setLeast((was) => (sameWidths(was, next) ? was : next));
  }, [tableRef, rowSelector, measureClass]);

  // Before the browser paints, so the numbers are there before a press or a key.
  useLayoutEffect(() => {
    colsRef.current = cols;
  });
  useLayoutEffect(() => {
    void colsKey;
    void epoch;
    void measureKey;
    measure();
  }, [measure, colsKey, epoch, measureKey]);
  // A table that was not there or not laid out, or that took the place of the one measured.
  useLayoutEffect(() => {
    if (tableRef.current && tableRef.current !== measuredRef.current) measure();
  });

  const [current, read] = useDrawnWidths(
    headRef,
    cols.map((col) => col.key),
  );
  const again = useCallback((): void => {
    measure();
    read();
  }, [measure, read]);
  useRoomMoments(tableRef, remeasureEvent, again);
  return useMemo(() => ({ current, least }), [current, least]);
}

/**
 * A number that changes when a value in `deps` does, or their count: React wants an effect's own list to keep its length.
 * Written while rendering, which is safe: a render that is thrown away can only cost one more measurement.
 */
function useEpoch(deps: readonly unknown[]): number {
  const seen = useRef({ deps, epoch: 0 });
  const was = seen.current;
  if (was.deps.length !== deps.length || deps.some((value, i) => !Object.is(value, was.deps[i]))) {
    seen.current = { deps, epoch: was.epoch + 1 };
  }
  return seen.current.epoch;
}

/** The least width of every column with a `cssVar`, leaving the page as it was: styles, transitions and scroll. */
function measureLeast<K extends string>(
  table: HTMLElement,
  cols: readonly GridColMetricSpec<K>[],
  rowSelector: string,
  measureClass: string | undefined,
): ColWidths<K> {
  const rows = [...table.querySelectorAll<HTMLElement>(rowSelector)];
  const scroll = scrolledAround([table, ...rows]);
  const cells = rows.flatMap((row) => [...row.children].filter((el): el is HTMLElement => el instanceof HTMLElement));
  const touched = [table, ...rows, ...cells];
  const unstyled = touched.filter((el) => !el.hasAttribute("style"));
  // One hold over all the columns: between two of them nothing may start to move, or the next would read it on its way.
  const restoreTransitions = freezeTransitions(touched);
  const least: Partial<Record<K, number>> = {};
  try {
    for (const [i, { key, cssVar, minWidth = DEFAULT_MIN_WIDTH }] of cols.entries()) {
      if (cssVar) least[key] = measureGridColLeast(table, i, cssVar, rowSelector, minWidth, measureClass);
    }
  } finally {
    // The table has its own width again before the scroll positions come back: a narrower one would cut them short.
    void table.offsetWidth;
    for (const [el, left, top] of scroll) {
      if (el.scrollLeft === left && el.scrollTop === top) continue;
      // Not by assignment when `scrollTo` is available: assignment would animate under `scroll-behavior: smooth`.
      if (typeof el.scrollTo === "function") el.scrollTo({ left, top, behavior: "instant" });
      else {
        el.scrollLeft = left;
        el.scrollTop = top;
      }
    }
    restoreTransitions();
    for (const el of unstyled) if (el.getAttribute("style") === "") el.removeAttribute("style");
  }
  return least;
}

/** Each of `elements` and everything above them that is scrolled, with its position. */
function scrolledAround(elements: readonly Element[]): [Element, number, number][] {
  const seen = new Set<Element>();
  const out: [Element, number, number][] = [];
  for (const start of elements) {
    for (let el: Element | null = start; el && !seen.has(el); el = el.parentElement) {
      seen.add(el);
      if (el.scrollLeft || el.scrollTop) out.push([el, el.scrollLeft, el.scrollTop]);
    }
  }
  return out;
}
