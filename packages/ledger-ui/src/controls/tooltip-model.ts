// The pure half of the tooltip: where it goes, and which one of a group is open when. No React and no DOM: time comes in
// with each event, so every rule here is property-tested on its own.

import { type PositionerRule, positionPopup } from "@n-uf/placement/popup";
import { type PopupRect, VIEWPORT_MARGIN } from "./popup-model.ts";

export type TooltipSide = "top" | "bottom" | "left" | "right";
export type TooltipAlign = "start" | "center" | "end";
export type TooltipOpenMode = "pointer" | "focus";

export interface TooltipPlacementOptions {
  /** Default: "top". */
  readonly side?: TooltipSide;
  /** Along the anchor's edge. Default: "center". */
  readonly align?: TooltipAlign;
  /** The gap between the anchor and the tooltip. Default: 6. */
  readonly offset?: number;
}

export interface TooltipPlacement {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The side and alignment it ended up with, after any flip. */
  readonly side: TooltipSide;
  readonly align: TooltipAlign;
}

const DEFAULT_OFFSET = 6;

const OPPOSITE_SIDE: Readonly<Record<TooltipSide, TooltipSide>> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};
const OPPOSITE_ALIGN: Readonly<Record<TooltipAlign, TooltipAlign>> = { start: "end", center: "center", end: "start" };

function ruleFor(side: TooltipSide, align: TooltipAlign, offset: number): PositionerRule {
  const vertical = side === "top" || side === "bottom";
  const toward = side === "top" || side === "left" ? -1 : 1;
  const edge = align === "start" ? -1 : align === "end" ? 1 : 0;
  // Lined up edge to edge: from the anchor's start edge the tooltip extends toward the end, and the other way round.
  const along = align === "start" ? 1 : align === "end" ? -1 : 0;
  return {
    anchor: vertical ? { x: edge, y: toward } : { x: toward, y: edge },
    gravity: vertical ? { x: along, y: toward } : { x: toward, y: along },
    offset: vertical ? { x: 0, y: toward * offset } : { x: toward * offset, y: 0 },
    flip: true,
    slide: true,
    resize: true,
  };
}

/** How far `a` and `b` overlap along one axis: negative when apart, 0 when they touch, and 0 for a point inside too. */
function overlapAlong(a: number, aLength: number, b: number, bLength: number): number {
  return Math.min(a + aLength, b + bLength) - Math.max(a, b);
}

/**
 * Whether `rect` lies over `anchor`, a 0×0 anchor included. Touching edges, give or take a rounding error, do not count,
 * unless `flatTouches`: then a top or bottom edge along an anchor of no height does.
 */
function covers(rect: PopupRect, anchor: PopupRect, flatTouches = false): boolean {
  const eps = 0.02;
  const slack = flatTouches && anchor.height <= eps ? -eps : eps;
  return (
    rect.x + rect.width > anchor.x + eps &&
    anchor.x + anchor.width > rect.x + eps &&
    rect.y + rect.height > anchor.y + slack &&
    anchor.y + anchor.height > rect.y + slack
  );
}

function overlapArea(rect: PopupRect, anchor: PopupRect): number {
  return (
    Math.max(0, overlapAlong(rect.x, rect.width, anchor.x, anchor.width)) *
    Math.max(0, overlapAlong(rect.y, rect.height, anchor.y, anchor.height))
  );
}

/**
 * Where a tooltip of `size` goes for an anchor (which may be a 0×0 point): on `side`, or on the opposite side when only
 * that fits, then slid and at last cut to stay `VIEWPORT_MARGIN` inside the viewport. When neither "left" nor "right"
 * has the room, as on a phone, it goes below or above instead of over the anchor.
 */
export function placeTooltipRect(
  anchorRect: PopupRect,
  size: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
  options: TooltipPlacementOptions = {},
): TooltipPlacement {
  const { side = "top", align = "center", offset = DEFAULT_OFFSET } = options;
  const bounds = {
    x: VIEWPORT_MARGIN,
    y: VIEWPORT_MARGIN,
    width: Math.max(0, viewport.width - 2 * VIEWPORT_MARGIN),
    height: Math.max(0, viewport.height - 2 * VIEWPORT_MARGIN),
  };
  const anchor = { x: anchorRect.x, y: anchorRect.y, width: anchorRect.width, height: anchorRect.height };
  const placeOn = (side: TooltipSide, align: TooltipAlign): TooltipPlacement => {
    const { rect, flipped } = positionPopup(
      anchor,
      { width: size.width, height: size.height },
      bounds,
      ruleFor(side, align, offset),
    );
    const vertical = side === "top" || side === "bottom";
    return {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      side: (vertical ? flipped.y : flipped.x) ? OPPOSITE_SIDE[side] : side,
      align: (vertical ? flipped.x : flipped.y) ? OPPOSITE_ALIGN[align] : align,
    };
  };
  const placed = placeOn(side, align);
  // "start" and "end" line an edge up with the anchor: slid sideways onto a point, the tooltip only touches it there.
  if (side === "top" || side === "bottom" || !covers(placed, anchor, true)) return placed;
  const above = anchor.y - bounds.y;
  const below = bounds.y + bounds.height - (anchor.y + anchor.height);
  const fallback = placeOn(below >= above ? "bottom" : "top", "center");
  const better = !covers(fallback, anchor) || overlapArea(fallback, anchor) < overlapArea(placed, anchor);
  return better ? fallback : placed;
}

export interface TooltipTimingConfig {
  /** How long the pointer rests on a trigger before a cold group opens. Default: 350. */
  readonly openDelayMs?: number;
  /** How long a tooltip outlives the pointer, so it can cross the gap onto the tooltip. Default: 120. */
  readonly closeGraceMs?: number;
  /** How long after a tooltip closed the next one opens at once. Default: 300. */
  readonly warmWindowMs?: number;
}

export const DEFAULT_TOOLTIP_TIMING: Required<TooltipTimingConfig> = {
  openDelayMs: 350,
  closeGraceMs: 120,
  warmWindowMs: 300,
};

/** A group shows one tooltip at most: the one of `open` or `closing`. */
export type TooltipGroupState =
  | { readonly phase: "idle" }
  | { readonly phase: "opening"; readonly id: string; readonly since: number }
  | { readonly phase: "open"; readonly id: string; readonly mode: TooltipOpenMode }
  | {
      readonly phase: "closing";
      readonly id: string;
      readonly since: number;
      /** The pointer is on this trigger, which holds the closing one: it starts its own cold delay when the grace ends. */
      readonly pendingAncestorId: string | null;
    }
  | { readonly phase: "warm"; readonly until: number };

export type TooltipGroupEvent =
  | {
      readonly type: "pointer-enter";
      readonly id: string;
      readonly t: number;
      readonly isAncestorOfActive?: boolean;
    }
  | {
      readonly type: "pointer-leave";
      readonly id: string;
      readonly t: number;
      /** The trigger the pointer is on now, when that one holds the trigger it left. */
      readonly fallbackAncestorId?: string | null;
    }
  | { readonly type: "tooltip-enter"; readonly id: string; readonly t: number }
  | { readonly type: "tooltip-leave"; readonly id: string; readonly t: number }
  | { readonly type: "focus"; readonly id: string; readonly t: number }
  | { readonly type: "blur"; readonly id: string; readonly t: number }
  | { readonly type: "pointer-down"; readonly id: string; readonly t: number }
  | { readonly type: "escape"; readonly t: number }
  | { readonly type: "popup-open"; readonly t: number; readonly shouldDismissActive: boolean }
  | { readonly type: "tick"; readonly t: number }
  | { readonly type: "unregister"; readonly id: string; readonly t: number };

const IDLE: TooltipGroupState = { phase: "idle" };

/** When the state next changes on its own, or null when only an event changes it. */
export function tooltipGroupDeadline(state: TooltipGroupState, config: TooltipTimingConfig = {}): number | null {
  switch (state.phase) {
    case "opening":
      return state.since + (config.openDelayMs ?? DEFAULT_TOOLTIP_TIMING.openDelayMs);
    case "closing":
      return state.since + (config.closeGraceMs ?? DEFAULT_TOOLTIP_TIMING.closeGraceMs);
    case "warm":
      return state.until;
    default:
      return null;
  }
}

/** The state at `t`: every deadline up to then has passed, however late the timer was. */
function advance(state: TooltipGroupState, t: number, config: TooltipTimingConfig): TooltipGroupState {
  let current = state;
  for (;;) {
    const deadline = tooltipGroupDeadline(current, config);
    if (deadline === null || t < deadline) return current;
    if (current.phase === "opening") current = { phase: "open", id: current.id, mode: "pointer" };
    else if (current.phase === "closing") {
      current =
        current.pendingAncestorId === null
          ? { phase: "warm", until: deadline + (config.warmWindowMs ?? DEFAULT_TOOLTIP_TIMING.warmWindowMs) }
          : { phase: "opening", id: current.pendingAncestorId, since: deadline };
    } else current = IDLE;
  }
}

/**
 * The next state of a group. A cold hover waits `openDelayMs`; while a tooltip is open, closing or just closed, the next
 * trigger opens at once. The exception is a trigger around the active one: the pointer crossing it between two inner
 * triggers must not flash it, so it waits out the grace and then its own cold delay.
 */
export function tooltipGroupReducer(
  state: TooltipGroupState,
  event: TooltipGroupEvent,
  config: TooltipTimingConfig = {},
): TooltipGroupState {
  const now = advance(state, event.t, config);
  switch (event.type) {
    case "tick":
      return now;
    case "escape":
    case "pointer-down":
      return IDLE;
    case "popup-open":
      return event.shouldDismissActive ? IDLE : now;
    case "focus":
      return { phase: "open", id: event.id, mode: "focus" };
    case "blur":
      return now.phase === "open" && now.id === event.id && now.mode === "focus" ? IDLE : now;
    case "pointer-enter":
      return enter(now, event.id, event.t, event.isAncestorOfActive === true);
    case "pointer-leave":
      return leave(now, event.id, event.t, event.fallbackAncestorId ?? null);
    case "tooltip-enter":
      return now.phase === "closing" && now.id === event.id ? { phase: "open", id: event.id, mode: "pointer" } : now;
    case "tooltip-leave":
      return now.phase === "open" && now.id === event.id && now.mode === "pointer"
        ? { phase: "closing", id: event.id, since: event.t, pendingAncestorId: null }
        : now;
    case "unregister":
      if ("id" in now && now.id === event.id) return IDLE;
      return now.phase === "closing" && now.pendingAncestorId === event.id ? { ...now, pendingAncestorId: null } : now;
  }
}

function enter(now: TooltipGroupState, id: string, t: number, isAncestor: boolean): TooltipGroupState {
  switch (now.phase) {
    case "idle":
      return { phase: "opening", id, since: t };
    case "opening":
      return now.id === id ? now : { phase: "opening", id, since: t };
    case "open":
      if (now.id === id) return now;
      return isAncestor
        ? { phase: "closing", id: now.id, since: t, pendingAncestorId: id }
        : { phase: "open", id, mode: "pointer" };
    case "closing":
      if (now.id !== id && isAncestor) return { ...now, pendingAncestorId: id };
      return { phase: "open", id, mode: "pointer" };
    case "warm":
      return { phase: "open", id, mode: "pointer" };
  }
}

function leave(now: TooltipGroupState, id: string, t: number, ancestorId: string | null): TooltipGroupState {
  switch (now.phase) {
    case "idle":
      // Escape or a press closed the inner one: the pointer was inside the ancestor all along, so no enter will follow.
      return ancestorId === null ? now : { phase: "opening", id: ancestorId, since: t };
    case "opening":
      if (now.id !== id) return now;
      return ancestorId === null ? IDLE : { phase: "opening", id: ancestorId, since: t };
    case "open":
      // A tooltip the keyboard opened stays until the focus moves.
      return now.id === id && now.mode === "pointer"
        ? { phase: "closing", id, since: t, pendingAncestorId: ancestorId }
        : now;
    case "closing":
      return now.pendingAncestorId === id ? { ...now, pendingAncestorId: ancestorId } : now;
    default:
      return now;
  }
}

/**
 * The innermost of the triggers under the pointer: one that holds none of the others. `contains` is a containment such as
 * `Node.contains`; whether a node contains itself does not matter. Null for an empty list.
 */
export function resolveDeepestTrigger<T>(
  hovered: readonly T[],
  contains: (ancestor: T, descendant: T) => boolean,
): T | null {
  let deepest: T | null = null;
  for (const candidate of hovered) {
    if (deepest === null || (candidate !== deepest && contains(deepest, candidate))) deepest = candidate;
  }
  return deepest;
}
