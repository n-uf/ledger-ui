"use client";

import {
  type FocusEventHandler,
  type KeyboardEventHandler,
  type PointerEventHandler,
  type RefCallback,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { PopupRect } from "../controls/popup-model.ts";
import { announce, clearAnnouncement } from "../foundations/announce.ts";
import { scrubIndex } from "./math.ts";
import { useIsoLayoutEffect } from "./useElementWidth.ts";

export interface UseChartScrubOptions {
  readonly count: number;
  /**
   * What an index hangs its tooltip from, px from the surface's top left corner: a full-height slice of its column keeps
   * the tooltip from jumping with the height of each bar. Null for an index with no place.
   */
  readonly getLocalRect: (index: number) => PopupRect | null;
  /** The index at a point of the surface, px. Default: the rect that holds the point's x, else the nearest one. */
  readonly resolveIndexFromPoint?: (localX: number, localY: number) => number | null;
  /** How far PageUp and PageDown go. Default: 7. */
  readonly pageStep?: number;
  /** What a screen reader hears after a step by keyboard. An empty text says nothing. */
  readonly getAnnouncement?: (index: number) => string;
  readonly onActiveIndexChange?: (index: number | null) => void;
}

export interface UseChartScrubResult {
  readonly surfaceRef: RefCallback<HTMLElement | SVGSVGElement>;
  readonly activeIndex: number | null;
  /** In viewport coordinates, for `<Tooltip anchorRect={…} interactive={false}>`. Null while nothing is active. */
  readonly anchorRect: PopupRect | null;
  readonly clear: () => void;
  /** For the surface, which needs a role and a name of its own. */
  readonly surfaceProps: {
    readonly tabIndex: 0 | undefined;
    readonly onPointerMove: PointerEventHandler;
    readonly onPointerLeave: PointerEventHandler;
    readonly onKeyDown: KeyboardEventHandler;
    readonly onBlur: FocusEventHandler;
  };
}

const ANNOUNCEMENT_MS = 1500;

interface Active {
  readonly index: number;
  readonly rect: PopupRect | null;
  readonly by: "pointer" | "keyboard";
}

interface Surface {
  readonly left: number;
  readonly top: number;
  /** How much larger it is on screen than in its own px, under a CSS transform or zoom. */
  readonly scaleX: number;
  readonly scaleY: number;
}

function surfaceOf(el: Element): Surface {
  const { left, top, width, height } = el.getBoundingClientRect();
  const { offsetWidth = 0, offsetHeight = 0 } = el as Partial<HTMLElement>;
  // The layout size is rounded to whole pixels: less than one pixel apart is no scale. An <svg> has none.
  const scale = (onScreen: number, inLayout: number): number =>
    inLayout > 0 && onScreen > 0 && Math.abs(onScreen - inLayout) >= 1 ? onScreen / inLayout : 1;
  return { left, top, scaleX: scale(width, offsetWidth), scaleY: scale(height, offsetHeight) };
}

function sameRect(a: PopupRect | null, b: PopupRect | null): boolean {
  if (a === null || b === null) return a === b;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function nearestIndex(options: UseChartScrubOptions, x: number): number | null {
  let nearest: number | null = null;
  let least = Number.POSITIVE_INFINITY;
  for (let i = 0; i < options.count; i++) {
    const rect = options.getLocalRect(i);
    if (!rect) continue;
    const away = Math.max(rect.x - x, x - (rect.x + rect.width), 0);
    if (away < least) {
      nearest = i;
      least = away;
    }
  }
  return nearest;
}

/**
 * Moves through a chart by pointer and by keyboard: the index under the pointer, arrow, Page, Home and End keys, and
 * Escape to let go. Tab and every shortcut with Alt, Ctrl or Meta stay the page's. The pointer leaving or the focus
 * going away lets go of what that same input made active.
 */
export function useChartScrub(options: UseChartScrubOptions): UseChartScrubResult {
  const latest = useRef(options);
  latest.current = options;
  const surface = useRef<HTMLElement | SVGSVGElement | null>(null);
  const spokeAt = useRef(Number.NEGATIVE_INFINITY);
  const [state, setState] = useState<Active | null>(null);
  // Data that got shorter leaves an index behind.
  const valid = state !== null && state.index >= 0 && state.index < options.count;
  const active = valid ? state : null;
  const stale = state !== null && !valid;
  const current = useRef(active);
  current.current = active;

  const anchorOf = useCallback((index: number): PopupRect | null => {
    const el = surface.current;
    const local = el && latest.current.getLocalRect(index);
    if (!el || !local) return null;
    const { left, top, scaleX, scaleY } = surfaceOf(el);
    return {
      x: left + local.x * scaleX,
      y: top + local.y * scaleY,
      width: local.width * scaleX,
      height: local.height * scaleY,
    };
  }, []);

  const go = useCallback(
    (index: number, by: Active["by"]) => {
      const next: Active = { index, rect: anchorOf(index), by };
      current.current = next;
      setState((prev) =>
        prev && prev.index === index && prev.by === by && sameRect(prev.rect, next.rect) ? prev : next,
      );
    },
    [anchorOf],
  );

  const hush = useCallback(() => {
    // The live region is the page's: once this message has had its time, what is in there is someone else's.
    if (performance.now() - spokeAt.current < ANNOUNCEMENT_MS) clearAnnouncement();
    spokeAt.current = Number.NEGATIVE_INFINITY;
  }, []);

  const clear = useCallback(() => {
    current.current = null;
    setState(null);
    hush();
  }, [hush]);

  useEffect(() => hush, [hush]);

  useEffect(() => {
    if (!stale) return;
    setState((prev) => (prev !== null && !(prev.index >= 0 && prev.index < latest.current.count) ? null : prev));
    hush();
  }, [stale, hush]);

  /** The chart or the page moved under what is active. */
  const follow = useCallback(() => {
    const now = current.current;
    if (now) go(now.index, now.by);
  }, [go]);

  useIsoLayoutEffect(follow);

  const isActive = active !== null;
  useEffect(() => {
    if (!isActive) return;
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [isActive, follow]);

  const activeIndex = active?.index ?? null;
  const reported = useRef<number | null>(null);
  useEffect(() => {
    if (reported.current === activeIndex) return;
    reported.current = activeIndex;
    latest.current.onActiveIndexChange?.(activeIndex);
  }, [activeIndex]);

  const surfaceRef = useCallback((el: HTMLElement | SVGSVGElement | null) => {
    surface.current = el;
  }, []);

  const onPointerMove: PointerEventHandler = (event) => {
    const el = surface.current ?? event.currentTarget;
    const { left, top, scaleX, scaleY } = surfaceOf(el);
    const x = (event.clientX - left) / scaleX;
    const y = (event.clientY - top) / scaleY;
    const { resolveIndexFromPoint } = options;
    const index = resolveIndexFromPoint ? resolveIndexFromPoint(x, y) : nearestIndex(options, x);
    if (index !== null && index >= 0 && index < options.count) go(index, "pointer");
    else if (current.current) clear();
  };

  const onKeyDown: KeyboardEventHandler = (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = scrubIndex(event.key, current.current?.index ?? null, options.count, options.pageStep);
    if (step === null) return;
    // Also for a step held at an end: the page does not scroll instead.
    event.preventDefault();
    if (step.action === "clear") {
      clear();
      return;
    }
    go(step.index, "keyboard");
    const text = options.getAnnouncement?.(step.index);
    if (!text) return;
    announce(text, { clearAfterMs: ANNOUNCEMENT_MS });
    spokeAt.current = performance.now();
  };

  return {
    surfaceRef,
    activeIndex,
    anchorRect: active?.rect ?? null,
    clear,
    surfaceProps: {
      tabIndex: options.count > 0 ? 0 : undefined,
      onPointerMove,
      onPointerLeave: () => {
        if (current.current?.by === "pointer") clear();
      },
      onKeyDown,
      onBlur: (event) => {
        if (current.current?.by === "keyboard" && !event.currentTarget.contains(event.relatedTarget)) clear();
      },
    },
  };
}
