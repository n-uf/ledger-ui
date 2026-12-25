"use client";

// The popup engine every control's popup runs on: a portal, a position kept inside the viewport, a tree of open popups
// that one Escape and one outside press resolve, and presence (opening → open → closing) that respects reduced motion.

import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  type PopupAlign,
  type PopupNodeSnapshot,
  type PopupPresenceState,
  type PopupSide,
  placePopupRect,
  resolvePopupEscape,
  resolvePopupOutsidePointer,
} from "./popup-model.ts";

export interface UsePopupOptions {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  popupRef: RefObject<HTMLElement | null>;
  /** Where Escape returns focus. Default: the anchor. */
  focusReturnRef?: RefObject<HTMLElement | null>;
  align?: PopupAlign;
  minWidth?: number;
  /** The popup is at least as wide as the anchor. */
  matchWidth?: boolean;
  /** Tab from inside the popup or its anchor closes it (focus moves on as usual). */
  closeOnTab?: boolean;
  /**
   * Where the popup mounts. Default: `document.body`, with the anchor's `[data-ledger-scope]` attributes mirrored onto
   * the portal so the popup keeps the scope's look and theme. A function gets the anchor and may return null for the
   * default.
   */
  portalContainer?: HTMLElement | ((anchor: HTMLElement) => HTMLElement | null) | null;
}

export interface UsePopupResult {
  /** Whether the popup element should be rendered (through `portal`). */
  mounted: boolean;
  state: PopupPresenceState;
  side: PopupSide;
  /** Position and stacking for the popup element. */
  style: CSSProperties;
  portal: (children: ReactNode) => ReactNode;
  reposition: () => void;
}

interface PopupEntry {
  readonly id: string;
  parentId: string | null;
  /**
   * "closing" from the moment Escape or an outside press asks it to close until React commits the answer: the tree
   * skips it, so a second Escape in the same task reaches its parent. It stays registered (and in `hasOpenPopupFor`)
   * until the popup's own effect cleanup removes it; an owner that declines the close puts it back to "open".
   */
  state: "open" | "closing";
  /**
   * Escape asked it to close: where focus goes when it does. Read when Escape is pressed, since a callback ref is
   * briefly null during the commit that closes it.
   */
  returnFocusTo: HTMLElement | null;
  /** The owner's `open` as last rendered. */
  readonly isOpen: () => boolean;
  readonly anchor: () => HTMLElement | null;
  readonly popup: () => HTMLElement | null;
  readonly close: () => void;
  readonly focusReturn: () => HTMLElement | null;
  readonly closeOnTab: () => boolean;
}

/** Open popups, in the order they opened. Module state: one page has one tree. */
const registry = new Map<string, PopupEntry>();
let listening = false;

function snapshots(): PopupNodeSnapshot[] {
  return [...registry.values()].map((entry) => ({ id: entry.id, parentId: entry.parentId, state: entry.state }));
}

/**
 * Asks each entry's owner to close. The entries leave the tree's view at once ("closing") but stay registered; after
 * React has committed (a task later), one whose owner kept it open goes back to "open" and keeps answering Escape and
 * outside presses.
 */
function requestClose(entries: readonly PopupEntry[], viaEscape: boolean): void {
  for (const entry of entries) {
    entry.state = "closing";
    if (viaEscape) entry.returnFocusTo = entry.focusReturn();
  }
  for (const entry of entries) entry.close();
  setTimeout(() => {
    for (const entry of entries) {
      if (registry.get(entry.id) === entry && entry.isOpen()) {
        entry.state = "open";
        entry.returnFocusTo = null;
      }
    }
  }, 0);
}

export function contains(el: Element | null, target: unknown): boolean {
  return el !== null && target instanceof Node && el.contains(target);
}

/** The deepest open popup whose element holds `target`. */
function popupHolding(target: EventTarget | null): string | null {
  const node = tooltipAnchorOf(target) ?? target;
  let hit: string | null = null;
  for (const entry of registry.values()) if (contains(entry.popup(), node)) hit = entry.id;
  return hit;
}

// ---------- tooltips ----------
//
// Tooltips are not popups: no focus, no outside press, one per group. They meet the tree in four places, all here, so
// neither side depends on whose listener was added first.

type PopupOpenListener = (popupId: string, popupEl: HTMLElement | null) => void;

/** A tooltip on screen, as the popup tree needs to know it. */
export interface TooltipDismisser {
  /** Closes the tooltip. False when there was nothing to close. */
  readonly dismiss: () => boolean;
  /** The tooltip's element and what it hangs from: a press on the tooltip counts as one on its anchor. */
  readonly surface?: () => Element | null;
  readonly anchor?: () => Element | null;
}

const popupOpenListeners = new Set<PopupOpenListener>();
const tooltipDismissers = new Set<TooltipDismisser>();

/** Calls `cb` each time a popup opens, in the commit that opens it. Returns the unsubscribe function. */
export function subscribePopupOpen(cb: PopupOpenListener): () => void {
  popupOpenListeners.add(cb);
  return () => {
    popupOpenListeners.delete(cb);
  };
}

/** How many open popups hold `node`: 0 outside every popup, 1 in a root popup, 2 in its child. */
export function getPopupDepthFor(node: Node | null): number {
  const id = popupHolding(node);
  return id === null ? 0 : depthIn(id) + 1;
}

/**
 * Registers a tooltip while it shows. The one Escape listener below asks tooltips before popups, the newest first.
 * Returns the function that takes it out again.
 */
export function registerTooltipDismisser(dismisser: TooltipDismisser | (() => boolean)): () => void {
  const entry: TooltipDismisser = typeof dismisser === "function" ? { dismiss: dismisser } : dismisser;
  tooltipDismissers.add(entry);
  syncListeners();
  return () => {
    tooltipDismissers.delete(entry);
    syncListeners();
  };
}

/** Closes the newest tooltip on screen. False when there is none. */
export function dismissActiveTooltip(): boolean {
  for (const entry of [...tooltipDismissers].reverse()) if (entry.dismiss()) return true;
  return false;
}

/**
 * The anchor of the open tooltip that holds `target`, or null when none does. For a popover or modal of your own: a press
 * on a tooltip's card counts as one on its anchor.
 */
export function tooltipAnchorOf(target: EventTarget | null): Element | null {
  for (const entry of tooltipDismissers) {
    if (contains(entry.surface?.() ?? null, target)) return entry.anchor?.() ?? null;
  }
  return null;
}

/**
 * Whether a tooltip is open: any at all without `owner`, else one anchored at or inside it (null: none). A capture
 * listener on `window` runs before the kit's own, so a popover or modal with one asks this to leave Escape to the tooltip.
 */
export function hasOpenTooltipFor(owner?: Element | null): boolean {
  if (owner === undefined) return tooltipDismissers.size > 0;
  for (const entry of tooltipDismissers) if (contains(owner, entry.anchor?.())) return true;
  return false;
}

function anchorHolding(target: unknown): string | null {
  let hit: string | null = null;
  for (const entry of registry.values()) if (contains(entry.anchor(), target)) hit = entry.id;
  return hit;
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    // A tooltip goes first, whichever opened first, and the focus stays where it is.
    if (dismissActiveTooltip()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const id = resolvePopupEscape(snapshots());
    const entry = id === null ? undefined : registry.get(id);
    if (!entry) return;
    event.preventDefault();
    event.stopPropagation();
    // "closing" now, before React renders the close: a second Escape in the same task reaches the parent. Focus goes
    // back when the popup leaves (its effect cleanup), so an owner that declines keeps the focus where it is.
    requestClose([entry], true);
    return;
  }
  if (event.key === "Tab") {
    for (const entry of [...registry.values()].reverse()) {
      if (!entry.closeOnTab()) continue;
      if (contains(entry.popup(), event.target) || contains(entry.anchor(), event.target)) {
        entry.close();
        return;
      }
    }
  }
}

function onPointerDown(event: PointerEvent): void {
  const close = resolvePopupOutsidePointer(snapshots(), popupHolding(event.target), anchorHolding(event.target));
  requestClose(
    close.map((id) => registry.get(id)).filter((entry) => entry !== undefined),
    false,
  );
}

function syncListeners(): void {
  if (typeof document === "undefined") return;
  const needed = registry.size > 0 || tooltipDismissers.size > 0;
  if (needed && !listening) {
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    listening = true;
  } else if (!needed && listening) {
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("pointerdown", onPointerDown, true);
    listening = false;
  }
}

/** Whether an open popup is anchored at or inside `owner`. */
export function hasOpenPopupFor(owner: Node | null): boolean {
  if (!owner) return false;
  for (const entry of registry.values()) {
    const anchor = entry.anchor();
    if (anchor && (anchor === owner || owner.contains(anchor))) return true;
  }
  return false;
}

/** Whether `target` is inside an open popup anchored at or inside `owner`, or inside one of its descendant popups. */
export function isInsidePopupFor(owner: Node | null, target: EventTarget | null): boolean {
  if (!owner) return false;
  const roots = new Set<string>();
  for (const entry of registry.values()) {
    const anchor = entry.anchor();
    if (anchor && (anchor === owner || owner.contains(anchor))) roots.add(entry.id);
  }
  const node = tooltipAnchorOf(target) ?? target;
  for (const entry of registry.values()) {
    let current: string | null = entry.id;
    let inTree = false;
    while (current !== null) {
      if (roots.has(current)) {
        inTree = true;
        break;
      }
      current = registry.get(current)?.parentId ?? null;
    }
    if (inTree && contains(entry.popup(), node)) return true;
  }
  return false;
}

const SCOPE_ATTRIBUTES = ["data-ledger-scope", "data-look", "data-theme", "data-look-profile"] as const;

/** The `[data-ledger-scope]` attributes a portal in `container` needs to look as `anchor` does. */
export function scopeAttributesFor(anchor: Element | null, container: Element): Record<string, string> {
  const attributes: Record<string, string> = {};
  const scope = anchor?.closest("[data-ledger-scope]");
  if (scope && !container.closest("[data-ledger-scope]")?.isSameNode(scope)) {
    for (const name of SCOPE_ATTRIBUTES) {
      const value = scope.getAttribute(name);
      if (value !== null) attributes[name] = value;
    }
  }
  return attributes;
}

function reducedMotion(): boolean {
  try {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** Whether `el` has no running transition to wait for: reduced motion, or durations that are all zero or missing. */
export function settlesAtOnce(el: HTMLElement | null): boolean {
  if (!el || reducedMotion()) return true;
  let durations = "";
  try {
    durations = getComputedStyle(el).transitionDuration;
  } catch {
    return true;
  }
  if (!durations) return true;
  return durations.split(",").every((part) => Number.parseFloat(part) === 0 || Number.isNaN(Number.parseFloat(part)));
}

export const EXIT_FALLBACK_MS = 180;

export const useIsoLayoutEffect: typeof useLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type Phase = "closed" | PopupPresenceState;

interface Position {
  readonly left: number;
  readonly top: number;
  readonly side: PopupSide;
  readonly maxHeight: number | undefined;
  readonly minWidth: number | undefined;
}

export function roundToDevice(value: number): number {
  const ratio = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  return Math.round(value * ratio) / ratio;
}

export function usePopup(options: UsePopupOptions): UsePopupResult {
  const { open, anchorRef, popupRef, align = "left", matchWidth = false, minWidth } = options;
  const id = useId();
  const [phase, setPhase] = useState<Phase>(open ? "opening" : "closed");
  const [position, setPosition] = useState<Position | null>(null);
  const [depth, setDepth] = useState(0);
  const latest = useRef(options);
  latest.current = options;
  const pendingFocus = useRef<HTMLElement | null>(null);

  // Presence follows `open` during render, so the closing frame and the open tree never disagree.
  if (open && (phase === "closed" || phase === "closing")) setPhase("opening");
  if (!open && (phase === "opening" || phase === "open")) setPhase("closing");

  const reposition = useCallback(() => {
    const anchor = anchorRef.current;
    const popup = popupRef.current;
    if (!anchor || !popup || typeof window === "undefined") return;
    const a = anchor.getBoundingClientRect();
    const floor = Math.max(minWidth ?? 0, matchWidth ? a.width : 0);
    // Measure without a previous cut, so a popup that grew is placed at its full size.
    const prevMax = popup.style.maxHeight;
    popup.style.maxHeight = "";
    const width = Math.max(popup.offsetWidth, floor);
    const height = popup.offsetHeight;
    popup.style.maxHeight = prevMax;
    const viewport = window.visualViewport;
    const placed = placePopupRect(
      { x: a.left, y: a.top, width: a.width, height: a.height },
      { width, height },
      { width: viewport?.width ?? window.innerWidth, height: viewport?.height ?? window.innerHeight },
      align,
    );
    setPosition((prev) => {
      const next: Position = {
        left: roundToDevice(placed.x),
        top: roundToDevice(placed.y),
        side: placed.side,
        maxHeight: placed.height < height - 0.5 ? Math.floor(placed.height) : undefined,
        minWidth: floor > 0 ? Math.ceil(floor) : undefined,
      };
      if (
        prev &&
        prev.left === next.left &&
        prev.top === next.top &&
        prev.side === next.side &&
        prev.maxHeight === next.maxHeight &&
        prev.minWidth === next.minWidth
      )
        return prev;
      return next;
    });
  }, [anchorRef, popupRef, align, matchWidth, minWidth]);

  // The tree: join while open, leave in the same commit `open` turns false.
  useIsoLayoutEffect(() => {
    if (!open) return;
    const anchorEl = anchorRef.current;
    let parentId: string | null = null;
    let parentDepth = -1;
    for (const entry of registry.values()) {
      if (contains(entry.popup(), anchorEl)) {
        parentId = entry.id;
        parentDepth = depthIn(entry.id);
      }
    }
    const entry: PopupEntry = {
      id,
      parentId,
      state: "open",
      returnFocusTo: null,
      isOpen: () => latest.current.open,
      anchor: () => latest.current.anchorRef.current,
      popup: () => latest.current.popupRef.current,
      close: () => latest.current.onClose(),
      focusReturn: () => (latest.current.focusReturnRef ?? latest.current.anchorRef).current,
      closeOnTab: () => latest.current.closeOnTab === true,
    };
    registry.set(id, entry);
    setDepth(parentDepth + 1);
    syncListeners();
    for (const listener of [...popupOpenListeners]) listener(id, entry.popup());
    return () => {
      if (registry.get(id) === entry) registry.delete(id);
      syncListeners();
      // Escape asked for this close and it happened: focus goes back in this commit's layout phase (below). Not here:
      // this cleanup runs before React restores the focus it saw at the start of the commit, which would undo it.
      if (entry.returnFocusTo) pendingFocus.current = entry.returnFocusTo;
    };
  }, [open, id, anchorRef]);

  useIsoLayoutEffect(() => {
    const el = pendingFocus.current;
    if (!el) return;
    pendingFocus.current = null;
    el.focus({ preventScroll: true });
  });

  // Opening: place it, let the browser take the "opening" style, then go to "open" so it transitions in.
  useIsoLayoutEffect(() => {
    if (phase !== "opening") return;
    reposition();
    popupRef.current?.getBoundingClientRect();
    const frame = requestAnimationFrame(() => setPhase((p) => (p === "opening" ? "open" : p)));
    return () => cancelAnimationFrame(frame);
  }, [phase, reposition, popupRef]);

  // Closing: unmount now when nothing animates, else on transitionend or a hard timeout.
  useIsoLayoutEffect(() => {
    if (phase !== "closing") return;
    const el = popupRef.current;
    if (settlesAtOnce(el)) {
      setPhase("closed");
      return;
    }
    const done = (): void => setPhase((p) => (p === "closing" ? "closed" : p));
    const onEnd = (event: TransitionEvent): void => {
      if (event.target === el) done();
    };
    el?.addEventListener("transitionend", onEnd);
    const timer = setTimeout(done, EXIT_FALLBACK_MS);
    return () => {
      el?.removeEventListener("transitionend", onEnd);
      clearTimeout(timer);
    };
  }, [phase, popupRef]);

  // Keep it in place while open: resizes, scrolls outside it, its own size changing.
  const live = phase === "opening" || phase === "open";
  useEffect(() => {
    if (!live || typeof window === "undefined") return;
    const popup = popupRef.current;
    const onScroll = (event: Event): void => {
      if (contains(popupRef.current, event.target)) return;
      reposition();
    };
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", onScroll, true);
    window.visualViewport?.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("scroll", reposition);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => reposition()) : null;
    if (popup) observer?.observe(popup);
    if (anchorRef.current) observer?.observe(anchorRef.current);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", onScroll, true);
      window.visualViewport?.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("scroll", reposition);
      observer?.disconnect();
    };
  }, [live, reposition, popupRef, anchorRef]);

  const mounted = phase !== "closed";
  const state: PopupPresenceState = phase === "closed" ? "closing" : phase;

  const style: CSSProperties = {
    position: "fixed",
    left: position?.left ?? 0,
    top: position?.top ?? 0,
    zIndex: `calc(var(--lu-z-popup, 200) + ${depth})`,
    ...(position?.maxHeight !== undefined ? { maxHeight: position.maxHeight } : {}),
    ...(position?.minWidth !== undefined ? { minWidth: position.minWidth } : {}),
    ...(position === null ? { visibility: "hidden" as const } : {}),
  };

  const portal = (children: ReactNode): ReactNode => {
    if (!mounted || typeof document === "undefined") return null;
    const anchor = anchorRef.current;
    const custom = options.portalContainer;
    const container = (typeof custom === "function" ? (anchor ? custom(anchor) : null) : custom) ?? document.body;
    return createPortal(
      <div className="lu-pop-layer" data-lu-popup={id} {...scopeAttributesFor(anchor, container)}>
        {children}
      </div>,
      container,
    );
  };

  return { mounted, state, side: position?.side ?? "bottom", style, portal, reposition };
}

function depthIn(id: string): number {
  let depth = 0;
  let current = registry.get(id)?.parentId ?? null;
  while (current !== null) {
    depth++;
    current = registry.get(current)?.parentId ?? null;
  }
  return depth;
}
