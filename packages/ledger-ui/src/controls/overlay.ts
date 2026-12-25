"use client";

// The React half of overlay-stack.ts, shared by popups, popovers, modals and drawers. One hook keeps an overlay in the
// page's stack from the commit that opens it until its element leaves. The stack itself answers Escape; the page's
// listeners here answer the rest: a press outside, Tab, and focus leaving a trap. Tooltips meet the stack here too.

import {
  type Context,
  createContext,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { canFocus, cycleTab, mirrorScopeAttributes, tabbablesIn } from "../internal/dom.ts";
import { useIsoLayoutEffect } from "../internal/presence.ts";
import { type OverlayNode, overlayStack } from "./overlay-stack.ts";
import { type PopupRect, resolvePopupOutsidePointer, shouldIgnoreOutsidePointer } from "./popup-model.ts";

export function contains(el: Element | null, target: unknown): boolean {
  return el !== null && target instanceof Node && el.contains(target);
}

// ---------- the overlays that are open ----------

interface OverlayEntry {
  readonly id: string;
  /** Hangs from its anchor, so it goes when the overlay its anchor is in goes. */
  readonly isPopup: boolean;
  readonly anchor: () => Element | null;
  readonly surface: () => HTMLElement | null;
  readonly close: () => void;
  readonly closesOnTab: () => boolean;
  /** Whether this press outside closes it. */
  readonly closesFor: (event: PointerEvent, target: Node) => boolean;
  readonly trapsFocus: () => boolean;
  /** What had the focus last inside a trap. */
  lastFocus: HTMLElement | null;
}

/** Overlays whose owner has them open, in the order they opened. One that is fading out is only in the stack. */
const entries = new Map<string, OverlayEntry>();

/** The overlay whose trigger holds `target`: that trigger toggles it, so a press there is not one outside. */
function entryAnchoredAt(target: Node): string | null {
  let hit: string | null = null;
  for (const entry of entries.values()) {
    const anchor = entry.anchor();
    // What a drawer opened from may also be a whole page that was given focus by script. That is no trigger.
    if (!entry.isPopup && anchor?.matches('[tabindex="-1"]')) continue;
    if (contains(anchor, target)) hit = entry.id;
  }
  return hit;
}

/** Whether an open popup is anchored at or inside `owner`. */
export function hasOpenPopupFor(owner: Node | null): boolean {
  return popupsOf(owner).length > 0;
}

/** Whether `target` is inside an open popup anchored at or inside `owner`, or inside an overlay opened from one. */
export function isInsidePopupFor(owner: Node | null, target: EventTarget | null): boolean {
  const at = tooltipAnchorOf(target) ?? target;
  return popupsOf(owner).some((entry) => overlayStack.containsTarget(entry.id, at));
}

function popupsOf(owner: Node | null): OverlayEntry[] {
  if (!owner) return [];
  return [...entries.values()].filter((entry) => entry.isPopup && owner.contains(entry.anchor()));
}

// ---------- tooltips ----------
//
// Tooltips are not in the stack: no focus, no outside press, one per group. They meet it in three places: they stand
// above its highest slot, Escape asks them first, and an overlay that opens closes the ones outside it.

type OverlayOpenListener = (surface: HTMLElement | null) => void;

/** A tooltip on screen, as the overlays need to know it. */
export interface TooltipDismisser {
  /** Closes the tooltip. False when there was nothing to close. */
  readonly dismiss: () => boolean;
  /** The tooltip's element and what it hangs from: a press on the tooltip counts as one on its anchor. */
  readonly surface?: () => Element | null;
  readonly anchor?: () => Element | null;
}

const overlayOpenListeners = new Set<OverlayOpenListener>();
const tooltipDismissers = new Set<TooltipDismisser>();
let stopAskingTooltips: (() => void) | null = null;

/** Calls `listener` each time an overlay opens, in the commit that opens it. Returns the unsubscribe function. */
export function subscribeOverlayOpen(listener: OverlayOpenListener): () => void {
  overlayOpenListeners.add(listener);
  return () => {
    overlayOpenListeners.delete(listener);
  };
}

/** Registers a tooltip while it shows, so that Escape closes it before any overlay. Returns the undo. */
export function registerTooltipDismisser(dismisser: TooltipDismisser | (() => boolean)): () => void {
  const entry: TooltipDismisser = typeof dismisser === "function" ? { dismiss: dismisser } : dismisser;
  tooltipDismissers.add(entry);
  stopAskingTooltips ??= overlayStack.setTooltipDismisser(dismissActiveTooltip);
  return () => {
    tooltipDismissers.delete(entry);
    if (tooltipDismissers.size > 0) return;
    stopAskingTooltips?.();
    stopAskingTooltips = null;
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

// ---------- the page's listeners ----------

/** The overlays that had an open one on top of them when the last press began. */
let coveredAtPress: ReadonlySet<string> = new Set();

/** A press on a scrim closes only what stands on that overlay, when anything does. The click that follows asks here. */
export function wasCoveredAtPress(id: string): boolean {
  return coveredAtPress.has(id);
}

function ancestorsOf(node: OverlayNode, nodes: readonly OverlayNode[]): string[] {
  const out: string[] = [];
  for (let id = node.parentId; id !== null; id = nodes.find((n) => n.id === id)?.parentId ?? null) out.push(id);
  return out;
}

function onPointerDown(event: PointerEvent): void {
  const nodes = overlayStack.nodes();
  const open = nodes.filter((node) => node.state === "open");
  coveredAtPress = new Set(open.flatMap((node) => ancestorsOf(node, nodes)));
  const target = tooltipAnchorOf(event.target) ?? event.target;
  if (!(target instanceof Node)) return;
  // A modal's scrim is between the pointer and everything under it: only what stands on it can be pressed away.
  const floor = open.findLast((node) => node.modal)?.seq ?? 0;
  const closing = new Set(
    resolvePopupOutsidePointer(nodes, overlayStack.overlayIdOf(target), entryAnchoredAt(target)).filter(
      (id) => (overlayStack.seqOf(id) ?? 0) > floor && entries.get(id)?.closesFor(event, target) === true,
    ),
  );
  // A popup that stays keeps what its anchor is in.
  for (const node of open) {
    if (closing.has(node.id) || !entries.get(node.id)?.isPopup) continue;
    for (const id of ancestorsOf(node, nodes)) closing.delete(id);
  }
  for (const id of [...closing].reverse()) overlayStack.requestClose(id, "outside");
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Tab") return;
  for (const entry of [...entries.values()].reverse()) {
    if (!entry.closesOnTab()) continue;
    if (contains(entry.surface(), event.target) || contains(entry.anchor(), event.target)) {
      entry.close();
      return;
    }
  }
}

/** Focus that leaves the highest open trap for anything under it comes back. */
function onFocusIn(event: FocusEvent): void {
  const target = event.target;
  const node = overlayStack.nodes().findLast((n) => n.state === "open" && entries.get(n.id)?.trapsFocus());
  const trap = node && entries.get(node.id);
  if (!trap || !(target instanceof Element)) return;
  const hit = overlayStack.overlayIdOf(target);
  if (hit === node.id) {
    trap.lastFocus = target as HTMLElement;
    return;
  }
  if (overlayStack.isInSubtree(node.id, hit) || target.closest("[data-lu-focus-exempt]")) return;
  // Something that opened later, and not from here, stands above the trap.
  if (hit !== null && (overlayStack.seqOf(hit) ?? 0) > node.seq) return;
  focusInside(trap.surface(), trap.lastFocus);
}

let stopListening: (() => void) | null = null;

function syncListeners(): void {
  if (entries.size > 0 && !stopListening) {
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusin", onFocusIn, true);
    stopListening = () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusin", onFocusIn, true);
    };
  } else if (entries.size === 0) {
    stopListening?.();
    stopListening = null;
  }
}

// ---------- focus ----------

/** Focuses `preferred`, or when it can't take focus the first Tab stop in `root`, or `root` itself. */
export function focusInside(root: HTMLElement | null, preferred?: HTMLElement | null): void {
  if (!root) return;
  for (const el of [preferred, tabbablesIn(root)[0], root]) {
    // Asked before, as `activeElement` won't say: Chromium leaves it on a button disabled in this commit, and blurs it later.
    if (!el?.isConnected || (el !== root && !canFocus(el))) continue;
    el.focus({ preventScroll: true });
    if (root.ownerDocument.activeElement !== el) continue;
    // Only inside the overlay: `focus()` alone would also scroll what is around one that is still sliding in.
    if (el !== root) scrollIntoViewWithin(root, el);
    return;
  }
}

function scrollIntoViewWithin(root: HTMLElement, el: HTMLElement): void {
  for (let box = el.parentElement; box && root.contains(box); box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight) continue;
    const at = el.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    if (at.top < view.top) box.scrollTop -= view.top - at.top;
    else if (at.bottom > view.bottom) box.scrollTop += Math.min(at.bottom - view.bottom, at.top - view.top);
  }
}

/**
 * Keeps Tab inside `root`, for its own keys only: React hands a portal's events to the component tree, so a dialog also
 * hears the keys pressed in a popup opened from it.
 */
export function keepTabInside(
  event: Parameters<typeof cycleTab>[0] & { target: unknown },
  root: HTMLElement | null,
): void {
  if (contains(root, event.target)) cycleTab(event, root);
}

export interface FocusOnOpenOptions {
  readonly id: string;
  /** Whether the overlay is up and can take focus. */
  readonly active: boolean;
  /** Whether opening moves the focus. */
  readonly onOpen: boolean;
  /** A new value moves the focus again. */
  readonly focusKey: string | number | undefined;
  readonly surfaceRef: RefObject<HTMLElement | null>;
  readonly preferred: () => HTMLElement | null;
}

/** Moves focus into an overlay when it opens, unless it is already in there, and again for every new `focusKey`. */
export function useFocusOnOpen(options: FocusOnOpenOptions): void {
  const { id, active, onOpen, focusKey, surfaceRef, preferred } = options;
  const done = useRef<{ readonly key: string | number | undefined; readonly onOpen: boolean } | null>(null);
  useIsoLayoutEffect(() => {
    const last = done.current;
    done.current = active ? { key: focusKey, onOpen } : null;
    if (!active) return;
    const again = last !== null && last.key !== focusKey;
    // An inline drawer that turns modal opens in this sense as well.
    const opens = onOpen && last?.onOpen !== true;
    const root = surfaceRef.current;
    const focused = document.activeElement;
    if (again || (opens && !contains(root, focused) && !overlayStack.containsTarget(id, focused))) {
      focusInside(root, preferred());
    }
  });
  // React's strict mode runs effects twice; the second open moves the focus as the first did.
  useIsoLayoutEffect(
    () => () => {
      done.current = null;
    },
    [],
  );
}

/** What has the focus, else what the event being handled is for: Safari gives a button no focus when it is pressed. */
function findOpener(): Element | null {
  if (typeof document === "undefined") return null;
  const active = document.activeElement;
  if (active !== null && active !== document.body) return active;
  const target = window.event?.target;
  if (!(target instanceof Element) || target === document.body) return null;
  return target.closest("button, a[href], [tabindex]") ?? target;
}

/**
 * The element an overlay without an anchor opened from, or once that is gone the anchor of the popup it was in. Noted
 * in the render that opens the overlay: the commit may already close that popup.
 */
export function useOpener(open: boolean): () => HTMLElement | null {
  const seen = useRef<{ open: boolean; from: Element | null; home: Element | null }>({
    open: false,
    from: null,
    home: null,
  });
  if (seen.current.open !== open) {
    seen.current.open = open;
    if (open) {
      seen.current.from = findOpener();
      seen.current.home = entries.get(overlayStack.overlayIdOf(seen.current.from) ?? "")?.anchor() ?? null;
    }
  }
  return useCallback(() => {
    const { from, home } = seen.current;
    return (from?.isConnected ? from : home) as HTMLElement | null;
  }, []);
}

// ---------- look ----------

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

/**
 * Follows the anchor's scope after every render. `scopeAttributesFor` read it while rendering, before a look chosen in
 * this very overlay reached the scope's own attributes.
 */
export function useScopeMirror(anchor: () => Element | null, layerRef: RefObject<HTMLElement | null>): void {
  useIsoLayoutEffect(() => {
    if (layerRef.current) mirrorScopeAttributes(anchor(), layerRef.current);
  });
}

// ---------- the hook ----------

/** The overlay a component is rendered in: the parent of one it opens, where no anchor says otherwise. */
export const OverlayParent: Context<string | null> = createContext<string | null>(null);

export interface UseOverlayOptions {
  /** Also the value of `data-lu-overlay` (or `data-lu-popup`) on its outermost element. */
  readonly id: string;
  readonly open: boolean;
  /** Whether its element is still on the page: true through the exit transition. */
  readonly mounted: boolean;
  /** False while it is page content and no overlay, though open: an inline drawer. Default: true. */
  readonly stacked?: boolean;
  readonly onClose: () => void;
  readonly surfaceRef: RefObject<HTMLElement | null>;
  /** What it hangs from, or opened from. The overlay that is in becomes its parent. */
  readonly anchor: () => Element | null;
  /** Hangs from its anchor. Default: false. */
  readonly isPopup?: boolean;
  /** Where focus goes on close, before what had it when the overlay opened. */
  readonly focusReturn: () => HTMLElement | null;
  readonly restoreFocus?: boolean | undefined;
  readonly modal?: boolean;
  readonly busy?: boolean;
  readonly closeOnEscape?: boolean;
  readonly closeOnTab?: boolean | undefined;
  readonly closeOnOutside?: boolean;
  readonly outsideIgnore?: ((target: Node) => boolean) | undefined;
  readonly openGraceMs?: number | undefined;
  readonly anchorRect?: () => PopupRect | null;
  readonly trapFocus?: boolean;
}

/** Keeps an overlay in the page's stack while it is on the page, and returns its slot. */
export function useOverlay(options: UseOverlayOptions): number {
  const { id, open, mounted, stacked = true, modal = false, busy = false, closeOnEscape = true } = options;
  const parent = useContext(OverlayParent);
  const latest = useRef(options);
  latest.current = options;
  const parentRef = useRef(parent);
  parentRef.current = parent;
  const leave = useRef<(() => void) | null>(null);
  const inStack = open && stacked;

  useIsoLayoutEffect(() => {
    if (!inStack) return;
    const now = (): UseOverlayOptions => latest.current;
    const anchor = (): Element | null => now().anchor();
    const opening = openingEvent();
    const openedAt = performance.now();
    const entry: OverlayEntry = {
      id,
      isPopup: now().isPopup === true,
      anchor,
      surface: () => now().surfaceRef.current,
      close: () => now().onClose(),
      closesOnTab: () => now().closeOnTab === true,
      closesFor: (event, target) =>
        now().closeOnOutside !== false &&
        now().outsideIgnore?.(target) !== true &&
        !shouldIgnoreOutsidePointer({
          openedAt,
          openedEventTimeStamp: opening.timeStamp,
          openingPointerId: opening.pointerId,
          eventTimeStamp: event.timeStamp,
          now: performance.now(),
          eventPointerId: event.pointerId,
          openGraceMs: now().openGraceMs ?? 0,
          clientPoint: { x: event.clientX, y: event.clientY },
          anchorRect: now().anchorRect?.() ?? null,
        }),
      trapsFocus: () => now().trapFocus === true,
      lastFocus: null,
    };
    entries.set(id, entry);
    leave.current = overlayStack.register({
      id,
      isOpen: () => now().open && now().stacked !== false,
      onClose: () => now().onClose(),
      anchor: () => anchor() as HTMLElement | null,
      get parentId() {
        return overlayStack.overlayIdOf(anchor()) === null ? parentRef.current : null;
      },
      focusReturn: () => now().focusReturn(),
      get restoreFocus() {
        return now().restoreFocus;
      },
      modal: now().modal ?? false,
      busy: now().busy ?? false,
      closeOnEscape: now().closeOnEscape ?? true,
    });
    syncListeners();
    for (const listener of [...overlayOpenListeners]) listener(entry.surface());
    return () => {
      if (entries.get(id) === entry) entries.delete(id);
      syncListeners();
    };
  }, [inStack, id]);

  useIsoLayoutEffect(() => {
    overlayStack.update(id, { modal, busy, closeOnEscape });
  }, [id, modal, busy, closeOnEscape]);

  // Closed by its owner, it holds its slot and swallows Escape until its element is gone. Turned into page content, it
  // leaves at once and keeps the focus.
  useIsoLayoutEffect(() => {
    if (inStack || !leave.current) return;
    if (!open && mounted) {
      overlayStack.markClosing(id);
      return;
    }
    leave.current();
    leave.current = null;
  }, [inStack, open, mounted, id]);

  // Taken away while open, as `{shown && <Modal open … />}` does: the focus inside it still goes back.
  useIsoLayoutEffect(
    () => () => {
      if (!leave.current) return;
      overlayStack.markClosing(id);
      leave.current();
      leave.current = null;
    },
    [id],
  );

  return useSyncExternalStore(
    overlayStack.subscribe,
    () => overlayStack.seqOf(id) ?? 1,
    () => 1,
  );
}

/** The event being handled as an overlay opens, if one is. Its own press, and any older one, is no press outside. */
function openingEvent(): { timeStamp: number; pointerId: number | null } {
  const event = window.event;
  if (!event) return { timeStamp: Number.NEGATIVE_INFINITY, pointerId: null };
  return { timeStamp: event.timeStamp, pointerId: (event as Partial<PointerEvent>).pointerId ?? null };
}

/** The `z-index` slot tooltips stand on, followed only while `active`. */
export function useTopOverlaySeq(active: boolean): number {
  return useSyncExternalStore(
    active ? overlayStack.subscribe : subscribeToNothing,
    () => (active ? overlayStack.topSeq() : 0),
    () => 0,
  );
}

const subscribeToNothing = (): (() => void) => () => {};

/** Calls `onEscape` for an Escape that no overlay, tooltip or field has used. For page content, not for an overlay. */
export function useSpareEscape(active: boolean, surfaceRef: RefObject<HTMLElement | null>, onEscape: () => void): void {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      // A modal that ignores Escape lets it through to the page, which is out of reach behind it.
      const modal = overlayStack.nodes().findLast((node) => node.modal);
      if (modal && !overlayStack.containsTarget(modal.id, surfaceRef.current)) return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, surfaceRef]);
}
