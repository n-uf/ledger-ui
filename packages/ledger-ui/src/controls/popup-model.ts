// The pure half of the popup engine: where a popup goes, and which popups an Escape or an outside press closes.
// No React and no DOM, so every rule here is property-tested on its own.

import { type PositionerRule, positionPopup } from "@n-uf/placement/popup";

export type PopupAlign = "left" | "center" | "right";
export type PopupSide = "top" | "bottom";
export type PopupPresenceState = "opening" | "open" | "closing";

export interface PopupRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PopupPlacement {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly side: PopupSide;
  readonly align: PopupAlign;
}

/** A popup keeps this far from every viewport edge. */
export const VIEWPORT_MARGIN = 8;
/** The gap between an anchor and its popup. */
export const POPUP_GAP = 4;

/** A number is the gap to the anchor; `x` moves the popup right, `y` is the gap. Default: no shift, `POPUP_GAP`. */
export type PopupOffset = number | { readonly x?: number; readonly y?: number };

export interface PlacePopupOptions {
  /** The side to take when both fit, or neither does. Default: "bottom". */
  readonly preferSide?: PopupSide;
  readonly offset?: PopupOffset;
}

/** The anchor's edge (or middle) the popup lines up with, as the solver counts them. */
const ANCHOR_X = { left: -1, center: 0, right: 1 } as const;
/** The way the popup extends from there. */
const GRAVITY_X = { left: 1, center: 0, right: -1 } as const;

function ruleFor(align: PopupAlign, side: PopupSide, offset: PopupOffset): PositionerRule {
  const { x = 0, y = POPUP_GAP } = typeof offset === "number" ? { y: offset } : offset;
  const down = side === "bottom" ? 1 : -1;
  return {
    anchor: { x: ANCHOR_X[align], y: down },
    gravity: { x: GRAVITY_X[align], y: down },
    offset: { x, y: down * y },
    flip: true,
    slide: true,
    resize: true,
  };
}

/**
 * Where a popup of `size` goes for an anchor: on the preferred side (below, unless told otherwise), or on the other one
 * when only that fits. Its left edge is on the anchor's left edge, or right on right, or middle on middle. Then it is
 * slid and cut to stay `VIEWPORT_MARGIN` inside the viewport.
 */
export function placePopupRect(
  anchorRect: PopupRect,
  size: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
  align: PopupAlign = "left",
  { preferSide = "bottom", offset = POPUP_GAP }: PlacePopupOptions = {},
): PopupPlacement {
  const bounds = {
    x: VIEWPORT_MARGIN,
    y: VIEWPORT_MARGIN,
    width: Math.max(0, viewport.width - 2 * VIEWPORT_MARGIN),
    height: Math.max(0, viewport.height - 2 * VIEWPORT_MARGIN),
  };
  const anchor = { x: anchorRect.x, y: anchorRect.y, width: anchorRect.width, height: anchorRect.height };
  const rule = ruleFor(align, preferSide, offset);
  const placed = positionPopup(anchor, { width: size.width, height: size.height }, bounds, rule);
  const otherSide: PopupSide = preferSide === "bottom" ? "top" : "bottom";
  return {
    x: placed.rect.x,
    y: placed.rect.y,
    width: placed.rect.width,
    height: placed.rect.height,
    side: placed.flipped.y ? otherSide : preferSide,
    align,
  };
}

/** A visible part of an anchor under this many px, in either direction, is no longer something to point at. */
const MIN_VISIBLE_PX = 1;

function visibleSpan(start: number, length: number, clips: readonly (readonly [number, number])[]): number {
  let from = start;
  let to = start + length;
  for (const [clipStart, clipLength] of clips) {
    from = Math.max(from, clipStart);
    // An axis nothing clips is written as -Infinity and an infinite length, whose sum is not a number.
    to = Math.min(to, clipLength === Number.POSITIVE_INFINITY ? clipLength : clipStart + clipLength);
  }
  return to - from;
}

/**
 * Whether the clip rects together leave less than 1 px of the anchor's width or height in view. With no clip rects
 * nothing is clipped, whatever the anchor's size. A clip that holds on one axis only (`overflow-x: clip`) leaves the
 * other open: start `-Infinity`, length `Infinity`.
 */
export function isRectClipped(anchorRect: PopupRect, clipRects: readonly PopupRect[]): boolean {
  if (clipRects.length === 0) return false;
  const x = clipRects.map((clip) => [clip.x, clip.width] as const);
  const y = clipRects.map((clip) => [clip.y, clip.height] as const);
  return (
    visibleSpan(anchorRect.x, anchorRect.width, x) < MIN_VISIBLE_PX ||
    visibleSpan(anchorRect.y, anchorRect.height, y) < MIN_VISIBLE_PX
  );
}

/** How far from the anchor a press still counts as part of the gesture that opened the popup. */
const OUTSIDE_SLOP_PX = 12;

export interface OutsidePointerInput {
  /** When the popup opened, on the clock of `now`. */
  readonly openedAt: number;
  /** `timeStamp` of the event that opened it. */
  readonly openedEventTimeStamp: number;
  readonly openingPointerId: number | null;
  readonly eventTimeStamp: number;
  readonly now: number;
  readonly eventPointerId: number | null;
  /** For how long the opening gesture may still send presses. 0 for none. */
  readonly openGraceMs: number;
  readonly clientPoint: { readonly x: number; readonly y: number } | null;
  readonly anchorRect: PopupRect | null;
  /** Default: 12. */
  readonly slopPx?: number;
}

/**
 * Whether a press outside a popup is only the tail of the gesture that opened it, and so must not close it. The opening
 * event itself, or one from before it, always is. During the grace a press near the anchor is; one farther away is
 * meant, and closes the popup at once. The pointer's id decides only when there is no point or anchor to measure: a
 * mouse has the same id for every press, so a match says nothing about a press far away.
 */
export function shouldIgnoreOutsidePointer(input: OutsidePointerInput): boolean {
  if (input.eventTimeStamp <= input.openedEventTimeStamp) return true;
  if (input.now - input.openedAt >= input.openGraceMs) return false;
  const { clientPoint: point, anchorRect: rect, slopPx = OUTSIDE_SLOP_PX } = input;
  if (!point || !rect) return input.openingPointerId !== null && input.eventPointerId === input.openingPointerId;
  const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.width));
  const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.height));
  return Math.hypot(dx, dy) <= slopPx;
}

/** One open popup as the tree sees it. A closing popup has already left the tree; one in the list is ignored. */
export interface PopupNodeSnapshot {
  readonly id: string;
  readonly parentId: string | null;
  readonly state: "open" | "closing";
}

function openNodes(nodes: readonly PopupNodeSnapshot[]): Map<string, PopupNodeSnapshot> {
  return new Map(nodes.filter((node) => node.state === "open").map((node) => [node.id, node]));
}

/** The popup Escape closes: the deepest open leaf, the last opened of several. Null when nothing is open. */
export function resolvePopupEscape(nodes: readonly PopupNodeSnapshot[]): string | null {
  const open = openNodes(nodes);
  const parents = new Set<string>();
  for (const node of open.values()) if (node.parentId !== null && open.has(node.parentId)) parents.add(node.parentId);
  let leaf: string | null = null;
  let leafDepth = -1;
  for (const node of open.values()) {
    if (parents.has(node.id)) continue;
    const depth = depthOf(open, node.id);
    // ">=": among equally deep leaves, the later one (opened last) wins.
    if (depth >= leafDepth) {
      leaf = node.id;
      leafDepth = depth;
    }
  }
  return leaf;
}

function depthOf(open: Map<string, PopupNodeSnapshot>, id: string): number {
  let depth = 0;
  const seen = new Set<string>();
  let current = open.get(id)?.parentId ?? null;
  while (current !== null && open.has(current) && !seen.has(current)) {
    seen.add(current);
    depth++;
    current = open.get(current)?.parentId ?? null;
  }
  return depth;
}

function withAncestors(open: Map<string, PopupNodeSnapshot>, id: string | null, into: Set<string>): void {
  let current = id;
  while (current !== null && open.has(current) && !into.has(current)) {
    into.add(current);
    current = open.get(current)?.parentId ?? null;
  }
}

/**
 * The popups a press outside closes, in tree order: every open popup whose subtree (its anchor, itself and its open
 * descendants) does not hold the target. `hitPopupId` is the deepest popup whose element holds the target;
 * `hitAnchorOfId` the popup whose anchor holds it (its own trigger toggles it, so the press leaves it alone).
 */
export function resolvePopupOutsidePointer(
  nodes: readonly PopupNodeSnapshot[],
  hitPopupId: string | null,
  hitAnchorOfId: string | null,
): readonly string[] {
  const open = openNodes(nodes);
  const keep = new Set<string>();
  withAncestors(open, hitPopupId, keep);
  withAncestors(open, hitAnchorOfId, keep);
  return [...open.keys()].filter((id) => !keep.has(id));
}
