"use client";

import { type CSSProperties, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cx } from "../controls/parts.tsx";
import { droppedClasses, effectiveNeedsOf, NAME_FLOOR, resolveTableFit } from "./fit.ts";

export interface UseTableFitOptions<K extends string> {
  /** The columns that can drop, the one kept longest first. */
  readonly order: readonly K[];
  readonly neverDrop: readonly K[];
  /** The column that takes the room that is left. Not measured; leave its `<col>` without a width. */
  readonly nameCol?: K;
  /** Columns drop to leave the name this much. Default: 112. Use 0 for a table without a name column. */
  readonly nameFloor?: number;
  /** The table scrolls sideways rather than give the name less than this. Default: `nameFloor`. */
  readonly minNameFloor?: number;
  /** A ceiling on the natural width of a free-text column. */
  readonly cap?: Readonly<Partial<Record<K, number>>>;
  /** The widths the user set, e.g. `useTableControls(…).widths`. */
  readonly userWidths?: Readonly<Partial<Record<K, number>>>;
  /** The column being dragged, e.g. `useTableControls(…).activeResizeCol`: no column comes or goes meanwhile. */
  readonly activeResizeCol?: K | null;
  /**
   * Also puts the app's own classes on the table: `<prefix>-x-<col>` for a dropped column, and `<prefix>-unfit` until the
   * first measurement (never after it, even when the table scrolls sideways: that is `lu-tbl-unfit`). Default: `"lu"`.
   */
  readonly classPrefix?: string;
  /** Measures again when it changes: the row count, or anything else that stands for what the cells hold. */
  readonly measureKey?: string | number;
  /** Events on `window` that also measure again. */
  readonly remeasureEvent?: string | readonly string[];
}

export interface UseTableFitResult<K extends string> {
  /**
   * For the element that holds the table and scrolls sideways. Its inner width is the table's room, so it has no
   * padding. If it scrolls vertically too, give it `scrollbar-gutter: stable`.
   */
  readonly wrapRef: RefObject<HTMLDivElement | null>;
  readonly tableRef: RefObject<HTMLTableElement | null>;
  /** Classes for the table. */
  readonly cls: string;
  /** Every column drawn, the name column included. */
  readonly shown: ReadonlySet<K>;
  readonly hidden: readonly K[];
  /** The width of each column, for its `<col>` (not the name's). Empty before the first measurement. */
  readonly widths: Readonly<Partial<Record<K, number>>>;
  /** Each column's own width before the user's, cut to `cap`: the least a resize grip should allow. */
  readonly naturalNeeds: Readonly<Partial<Record<K, number>>>;
  /** The least a resize grip on the name column should allow: at or below it the name is automatic again. */
  readonly nameMin: number;
  /** 0 before the first measurement. */
  readonly minWidthPx: number;
  /** The table scrolls sideways. Also true before the first measurement, when every column has its natural width. */
  readonly unfit: boolean;
  /** For the table. */
  readonly style: CSSProperties;
  /** The class for a cell or `<col>` of a column: `base`, plus the class that hides it when the column dropped. */
  readonly colClass: (col: K, base?: string) => string;
}

const LOOK_ATTRIBUTES = ["data-look", "data-theme", "data-look-profile"];
const MEASURE_CLASS = "lu-tbl-fit-measure";

/**
 * Fits a table to the element that holds it: measures what each column needs from its own cells, drops optional columns
 * in order until the rest fits, and scrolls sideways when even the columns that never drop do not. Every column of
 * `order` and `neverDrop` needs a header cell marked `data-lu-col="<col>"` (or, in the last header row, with the class
 * `<classPrefix>-h-<col>`).
 *
 * It measures on mount, when `measureKey` changes, on a new look, theme or profile, when fonts load and on
 * `remeasureEvent`; a new width alone only chooses again. A table that is detached or not laid out (a hidden tab, a
 * collapsed pane) keeps the widths it had, and makes up for a measurement it missed as soon as it has room again.
 */
export function useTableFit<K extends string>(options: UseTableFitOptions<K>): UseTableFitResult<K> {
  const { order, neverDrop, nameCol, cap, userWidths, classPrefix = "lu", measureKey, remeasureEvent } = options;
  const activeResizeCol = options.activeResizeCol ?? null;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);
  const needsRef = useRef<Partial<Record<K, number>> | null>(null);
  // A measurement was asked for and has not succeeded yet: the table was hidden, detached or not laid out. The next run
  // that can measure does it, even one that only brings a new width.
  const pendingRemeasureRef = useRef(false);
  const [measured, setMeasured] = useState<{ needs: Partial<Record<K, number>>; width: number } | null>(null);

  // Lists as strings, so an array written inline does not measure on every render.
  const columnsKey = [...new Set([...neverDrop, ...order])].filter((col) => col !== nameCol).join("\n");
  const eventsKey = (typeof remeasureEvent === "string" ? [remeasureEvent] : (remeasureEvent ?? [])).join("\n");

  const run = useCallback(
    (remeasure: boolean): void => {
      if (remeasure) pendingRemeasureRef.current = true;
      const wrap = wrapRef.current;
      const table = tableRef.current;
      if (!wrap || !table) return;
      const width = wrap.clientWidth;
      if (!(width > 0)) return;
      const columns = split(columnsKey) as K[];
      const needFresh = pendingRemeasureRef.current || !needsRef.current;
      const fresh = needFresh ? measureColumns(wrap, table, columns, classPrefix) : null;
      if (fresh !== null) pendingRemeasureRef.current = false;
      const needs = fresh ?? needsRef.current;
      if (!needs) return;
      needsRef.current = needs;
      setMeasured((was) => (was && was.width === width && sameNeeds(was.needs, needs) ? was : { needs, width }));
    },
    [columnsKey, classPrefix],
  );

  // Before the browser paints, so the first frame already has the right columns.
  useLayoutEffect(() => {
    void measureKey;
    run(true);
  }, [run, measureKey]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    let alive = true;
    const again = (): void => {
      if (alive) run(true);
    };
    const resize = new ResizeObserver(() => run(false));
    resize.observe(wrap);
    const look = new MutationObserver(again);
    const scope = wrap.closest("[data-ledger-scope]");
    for (const el of new Set([document.documentElement, scope])) {
      if (el) look.observe(el, { attributes: true, attributeFilter: LOOK_ATTRIBUTES });
    }
    const fonts = document.fonts as FontFaceSet | undefined;
    fonts?.addEventListener("loadingdone", again);
    fonts?.addEventListener("loadingerror", again);
    void fonts?.ready.then(again);
    const events = split(eventsKey);
    for (const event of events) window.addEventListener(event, again);
    return () => {
      alive = false;
      resize.disconnect();
      look.disconnect();
      fonts?.removeEventListener("loadingdone", again);
      fonts?.removeEventListener("loadingerror", again);
      for (const event of events) window.removeEventListener(event, again);
    };
  }, [run, eventsKey]);

  // The columns on screen when a drag starts. The first preview arrives together with `activeResizeCol`, so the set to
  // hold is the one of the last render without it.
  const settled = useRef<ReadonlySet<K> | null>(null);
  const fit = measured
    ? resolveTableFit({
        width: measured.width,
        naturalNeeds: measured.needs,
        order,
        neverDrop,
        nameCol,
        nameFloor: options.nameFloor,
        minNameFloor: options.minNameFloor,
        cap,
        userWidths,
        activeResizeCol,
        frozenShown: activeResizeCol === null ? null : settled.current,
      })
    : null;
  useLayoutEffect(() => {
    if (activeResizeCol === null) settled.current = fit?.shown ?? null;
  });

  const everyColumn = [...(nameCol === undefined ? [] : [nameCol]), ...neverDrop, ...order];
  const shown = fit?.shown ?? new Set(everyColumn);
  const hidden = fit?.hidden ?? [];
  const unfit = fit?.unfit ?? true;
  const prefixes = classPrefix === "lu" ? ["lu"] : ["lu", classPrefix];
  const none: Partial<Record<K, number>> = {};
  return {
    wrapRef,
    tableRef,
    cls: cx(
      "lu-tbl",
      ...prefixes.map((prefix) => droppedClasses(shown, hidden, prefix)),
      unfit && "lu-tbl-unfit",
      // Only until the first measurement: apps style this class as `table-layout: auto; col { width: auto !important }`,
      // which on a measured table that scrolls would throw away every width, the user's included.
      !fit && classPrefix !== "lu" && `${classPrefix}-unfit`,
      !fit && "lu-tbl-unmeasured",
    ),
    shown,
    hidden,
    widths: fit?.widths ?? none,
    naturalNeeds: measured ? effectiveNeedsOf(measured.needs, undefined, cap) : none,
    nameMin: fit?.nameMin ?? options.nameFloor ?? NAME_FLOOR,
    minWidthPx: fit?.minWidthPx ?? 0,
    unfit,
    style: fit ? { minWidth: fit.minWidthPx } : {},
    colClass: (col, base) => cx(base, hidden.includes(col) && "lu-tbl-col-hidden"),
  };
}

function split(key: string): string[] {
  return key === "" ? [] : key.split("\n");
}

function sameNeeds<K extends string>(a: Partial<Record<K, number>>, b: Partial<Record<K, number>>): boolean {
  const names = Object.keys(b) as K[];
  return names.length === Object.keys(a).length && names.every((name) => a[name] === b[name]);
}

/**
 * What each column needs: its header cell's width with the table laid out at its content, every column shown and no
 * least width. Whatever it changes on the table is put back before anything is painted. Null when the table is not laid
 * out or a column has no width, so a table inside a hidden tab never reports zeros.
 */
function measureColumns<K extends string>(
  wrap: HTMLElement,
  table: HTMLTableElement,
  columns: readonly K[],
  prefix: string,
): Partial<Record<K, number>> | null {
  if (!table.isConnected || table.getClientRects().length === 0) return null;
  const className = table.className;
  const minWidth = table.style.minWidth;
  const transition = table.style.getPropertyValue("transition");
  const transitionPriority = table.style.getPropertyPriority("transition");
  const { scrollLeft, scrollTop } = wrap;
  try {
    // A least width that is still on its way would be read as the one it is leaving.
    table.style.setProperty("transition", "none", "important");
    // Without this the table's own least width would stretch every column, and a table that once did not fit would never
    // find out that it fits again.
    table.style.minWidth = "0px";
    for (const name of [...table.classList]) {
      const state = name === `${prefix}-unfit` || name === "lu-tbl-unfit" || name === "lu-tbl-unmeasured";
      if (state || name.startsWith("lu-x-") || name.startsWith(`${prefix}-x-`)) table.classList.remove(name);
    }
    table.classList.add(MEASURE_CLASS);
    if (!(table.getBoundingClientRect().width > 0)) return null;
    const needs: Partial<Record<K, number>> = {};
    for (const col of columns) {
      const width = headerOf(table, col, prefix)?.getBoundingClientRect().width ?? 0;
      if (!(width > 0)) return null;
      needs[col] = Math.ceil(width);
    }
    return needs;
  } finally {
    table.className = className;
    table.style.minWidth = minWidth;
    if (transition) table.style.setProperty("transition", transition, transitionPriority);
    else table.style.removeProperty("transition");
    // The narrower table may have pulled the scroll position in.
    if (wrap.scrollLeft !== scrollLeft) wrap.scrollLeft = scrollLeft;
    if (wrap.scrollTop !== scrollTop) wrap.scrollTop = scrollTop;
  }
}

function headerOf(table: HTMLTableElement, col: string, prefix: string): Element | null {
  const head = table.tHead;
  if (!head) return null;
  for (const el of head.querySelectorAll("[data-lu-col]")) if (el.getAttribute("data-lu-col") === col) return el;
  const cells = head.querySelectorAll("tr:last-child > *");
  return [...cells].find((cell) => cell.classList.contains(`${prefix}-h-${col}`)) ?? null;
}
