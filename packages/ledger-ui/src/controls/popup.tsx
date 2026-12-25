"use client";

// The popup engine every control's popup runs on: a portal, a position that follows an anchor and stays inside the
// viewport, a place in the page's overlay stack (overlay.ts), and presence (opening → open → closing).

import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { isAnchorClipped } from "../internal/dom.ts";
import { useIsoLayoutEffect, usePresence } from "../internal/presence.ts";
import { contains, OverlayParent, scopeAttributesFor, useOverlay, useScopeMirror } from "./overlay.ts";
import { overlayStack, overlaySurfaceZIndex } from "./overlay-stack.ts";
import {
  type PopupAlign,
  type PopupPresenceState,
  type PopupRect,
  type PopupSide,
  placePopupRect,
} from "./popup-model.ts";

export interface UsePopupOptions {
  open: boolean;
  onClose: () => void;
  /** What the popup hangs from. Leave it out with `getAnchorElement` or `getAnchorRect`. */
  anchorRef?: RefObject<HTMLElement | null>;
  /** The anchor read when it is needed, for one that changes while the popup is open. Goes before `anchorRef`. */
  getAnchorElement?: () => HTMLElement | null;
  /**
   * A rect in viewport coordinates to hang from, such as a point on a chart. The anchor element, if there is one too,
   * then says only what the popup belongs to: whose look it takes and what has to stay in view.
   */
  getAnchorRect?: () => PopupRect | null;
  popupRef: RefObject<HTMLElement | null>;
  /** Where focus goes when the popup closes with focus inside. Default: the anchor, else what had it before. */
  focusReturnRef?: RefObject<HTMLElement | null>;
  /** Default: true. A press outside never moves focus: it goes where the press lands. */
  restoreFocus?: boolean;
  /** Default: "left". */
  align?: PopupAlign;
  /** The side to take when both fit, or neither does. Default: "bottom". */
  preferSide?: PopupSide;
  /** The gap to the anchor, or with `x` also a move to the right. Default: 4. */
  offset?: number | { readonly x?: number; readonly y?: number };
  minWidth?: number;
  /** The popup is at least as wide as the anchor. */
  matchWidth?: boolean;
  /** Tab from inside the popup or its anchor closes it (focus moves on as usual). */
  closeOnTab?: boolean;
  /** Closes it once the anchor it was opened at has left the page or scrolled out of sight. Default: false. */
  closeOnAnchorLost?: boolean;
  /** True for a target outside the popup whose press leaves it open. */
  outsideIgnore?: (target: Node) => boolean;
  /**
   * For how long after opening a press within 12px of the anchor still counts as part of the gesture that opened it, as
   * a long press or a double tap needs. A press farther away closes it at once. Default: 0.
   */
  openGraceMs?: number;
  /**
   * Where the popup mounts. Default: `document.body`, with the anchor's `[data-ledger-scope]` attributes mirrored onto
   * the portal so the popup keeps the scope's look and theme. A function gets the anchor and may return null for the
   * default.
   */
  portalContainer?: HTMLElement | ((anchor: HTMLElement) => HTMLElement | null) | null;
  /**
   * Events on `window` that also place it again while it is open, for an anchor that moves without a scroll or a resize,
   * as when an app's panes change places.
   */
  readonly remeasureEvent?: string | readonly string[];
}

export interface UsePopupResult {
  /** Whether the popup element should be rendered (through `portal`). */
  mounted: boolean;
  /** False until it has its first position. It is hidden till then, and nothing hidden takes focus. */
  readonly placed: boolean;
  state: PopupPresenceState;
  side: PopupSide;
  /** Position and stacking for the popup element. */
  style: CSSProperties;
  portal: (children: ReactNode) => ReactNode;
  reposition: () => void;
}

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
  return usePopupLayer(options, false);
}

export interface PopupLayerResult extends UsePopupResult {
  /** Its name in the overlay stack. */
  readonly id: string;
}

/** `usePopup` for the kit's own popups, one of which keeps the focus inside while it is open. */
export function usePopupLayer(options: UsePopupOptions, trapFocus: boolean): PopupLayerResult {
  const { open, popupRef, align = "left", preferSide = "bottom", offset, matchWidth = false, minWidth } = options;
  const id = useId();
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const latest = useRef(options);
  latest.current = options;

  const anchorElement = useCallback((): HTMLElement | null => {
    const { getAnchorElement, anchorRef } = latest.current;
    return (getAnchorElement ? getAnchorElement() : anchorRef?.current) ?? null;
  }, []);
  const anchorRect = useCallback((): PopupRect | null => {
    const { getAnchorRect } = latest.current;
    return getAnchorRect ? getAnchorRect() : (anchorElement()?.getBoundingClientRect() ?? null);
  }, [anchorElement]);

  const { mounted, state } = usePresence({ open, ref: popupRef });
  if (!mounted && position !== null) setPosition(null);
  useScopeMirror(anchorElement, layerRef);
  const seq = useOverlay({
    id,
    open,
    mounted,
    onClose: options.onClose,
    surfaceRef: popupRef,
    anchor: anchorElement,
    isPopup: true,
    // The anchor as it is now: a popover that moved along a chart goes back to where it is, not to where it began.
    focusReturn: () => options.focusReturnRef?.current ?? anchorElement(),
    restoreFocus: options.restoreFocus,
    closeOnTab: options.closeOnTab,
    outsideIgnore: options.outsideIgnore,
    openGraceMs: options.openGraceMs,
    anchorRect,
    trapFocus,
  });

  const { x: offsetX, y: offsetY } = typeof offset === "number" ? { x: undefined, y: offset } : (offset ?? {});
  const reposition = useCallback(() => {
    const a = anchorRect();
    const popup = popupRef.current;
    if (!a || !popup || typeof window === "undefined") return;
    const floor = Math.max(minWidth ?? 0, matchWidth ? a.width : 0);
    // Measure without a previous cut, so a popup that grew is placed at its full size.
    const prevMax = popup.style.maxHeight;
    popup.style.maxHeight = "";
    const width = Math.max(popup.offsetWidth, floor);
    const height = popup.offsetHeight;
    popup.style.maxHeight = prevMax;
    const viewport = window.visualViewport;
    const placed = placePopupRect(
      { x: a.x, y: a.y, width: a.width, height: a.height },
      { width, height },
      { width: viewport?.width ?? window.innerWidth, height: viewport?.height ?? window.innerHeight },
      align,
      { preferSide, offset: { x: offsetX, y: offsetY } },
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
  }, [anchorRect, popupRef, align, preferSide, offsetX, offsetY, matchWidth, minWidth]);

  const live = mounted && state !== "closing";
  // The anchor it is placed at. State, since a ref that points at another element, or at none, renders nothing itself.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useIsoLayoutEffect(() => {
    if (live && anchorElement() !== anchor) setAnchor(anchorElement());
  });

  /** Whether the anchor has been in sight since the popup opened: one opened from out of sight is not lost yet. */
  const seen = useRef(false);
  const follow = useCallback(() => {
    if (latest.current.closeOnAnchorLost) {
      const rect = anchorRect();
      // A point has no size, and stands for the pixel it is on.
      const lost =
        rect === null ||
        isAnchorClipped(
          { x: rect.x, y: rect.y, width: Math.max(1, rect.width), height: Math.max(1, rect.height) },
          anchorElement(),
        );
      if (lost && seen.current) {
        overlayStack.requestClose(id);
        return;
      }
      if (!lost) seen.current = true;
    }
    reposition();
  }, [id, anchorElement, anchorRect, reposition]);

  // Before the browser paints: on opening, for another anchor and for other options.
  useIsoLayoutEffect(() => {
    void anchor;
    if (live) follow();
    else seen.current = false;
  }, [live, follow, anchor]);

  const { remeasureEvent } = options;
  // As a string, so an array written inline is not a new list on every render.
  const eventsKey = (typeof remeasureEvent === "string" ? [remeasureEvent] : (remeasureEvent ?? [])).join("\n");

  // Keep it in place while open: resizes, scrolls outside it, its own size changing, and what the app names.
  useEffect(() => {
    if (!live || typeof window === "undefined") return;
    const popup = popupRef.current;
    const onScroll = (event: Event): void => {
      if (contains(popupRef.current, event.target)) return;
      follow();
    };
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", onScroll, true);
    window.visualViewport?.addEventListener("resize", follow);
    window.visualViewport?.addEventListener("scroll", follow);
    // A name given twice, or "resize", still adds `follow` once.
    const events = eventsKey === "" ? [] : eventsKey.split("\n");
    for (const event of events) window.addEventListener(event, follow);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => follow()) : null;
    if (popup) observer?.observe(popup);
    if (anchor) observer?.observe(anchor);
    return () => {
      window.removeEventListener("resize", follow);
      window.removeEventListener("scroll", onScroll, true);
      window.visualViewport?.removeEventListener("resize", follow);
      window.visualViewport?.removeEventListener("scroll", follow);
      for (const event of events) window.removeEventListener(event, follow);
      observer?.disconnect();
    };
  }, [live, follow, popupRef, anchor, eventsKey]);

  const style: CSSProperties = {
    position: "fixed",
    left: position?.left ?? 0,
    top: position?.top ?? 0,
    zIndex: overlaySurfaceZIndex(seq),
    ...(position?.maxHeight !== undefined ? { maxHeight: position.maxHeight } : {}),
    ...(position?.minWidth !== undefined ? { minWidth: position.minWidth } : {}),
    ...(position === null ? { visibility: "hidden" as const } : {}),
  };

  const portal = (children: ReactNode): ReactNode => {
    if (!mounted || typeof document === "undefined") return null;
    const from = anchorElement();
    const custom = options.portalContainer;
    const container = (typeof custom === "function" ? (from ? custom(from) : null) : custom) ?? document.body;
    return createPortal(
      <OverlayParent value={id}>
        <div ref={layerRef} className="lu-pop-layer" data-lu-popup={id} {...scopeAttributesFor(from, container)}>
          {children}
        </div>
      </OverlayParent>,
      container,
    );
  };

  const placed = position !== null;
  return { id, placed, mounted, state, side: position?.side ?? preferSide, style, portal, reposition };
}
