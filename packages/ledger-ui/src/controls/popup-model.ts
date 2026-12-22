// The pure half of the popup engine: where a popup goes, and which popups an Escape or an outside press closes.
// No React and no DOM, so every rule here is property-tested on its own.

import { type PositionerRule, positionPopup } from "@n-uf/placement/popup";

export type PopupAlign = "left" | "right";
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

function ruleFor(align: PopupAlign): PositionerRule {
  return {
    anchor: { x: align === "left" ? -1 : 1, y: 1 },
    gravity: { x: align === "left" ? 1 : -1, y: 1 },
    offset: { x: 0, y: POPUP_GAP },
    flip: true,
    slide: true,
    resize: true,
  };
}

/**
 * Where a popup of `size` goes for an anchor: below it (above when only that fits), its left edge on the anchor's left
 * edge (or right on right), slid and then cut to stay `VIEWPORT_MARGIN` inside the viewport.
 */
export function placePopupRect(
  anchorRect: PopupRect,
  size: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
  align: PopupAlign = "left",
): PopupPlacement {
  const bounds = {
    x: VIEWPORT_MARGIN,
    y: VIEWPORT_MARGIN,
    width: Math.max(0, viewport.width - 2 * VIEWPORT_MARGIN),
    height: Math.max(0, viewport.height - 2 * VIEWPORT_MARGIN),
  };
  const anchor = { x: anchorRect.x, y: anchorRect.y, width: anchorRect.width, height: anchorRect.height };
  const placed = positionPopup(anchor, { width: size.width, height: size.height }, bounds, ruleFor(align));
  return {
    x: placed.rect.x,
    y: placed.rect.y,
    width: placed.rect.width,
    height: placed.rect.height,
    side: placed.flipped.y ? "top" : "bottom",
    align,
  };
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
