"use client";

// Tooltips on tooltip-model.ts: a hover group that shows one at a time, a hook that binds any element (a table row, a
// cell, an SVG mark) without a wrapper, and a component that does it for its one child. Text only, never focusable:
// links and buttons belong in a popup (usePopup).

import {
  type CSSProperties,
  cloneElement,
  type FocusEvent,
  type FocusEventHandler,
  type MouseEvent,
  type PointerEvent,
  type PointerEventHandler,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefCallback,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { cx } from "./parts.tsx";
import {
  contains,
  EXIT_FALLBACK_MS,
  getPopupDepthFor,
  registerTooltipDismisser,
  roundToDevice,
  scopeAttributesFor,
  settlesAtOnce,
  subscribePopupOpen,
  useIsoLayoutEffect,
} from "./popup.tsx";
import type { PopupPresenceState, PopupRect } from "./popup-model.ts";
import {
  DEFAULT_TOOLTIP_TIMING,
  placeTooltipRect,
  resolveDeepestTrigger,
  type TooltipAlign,
  type TooltipGroupEvent,
  type TooltipGroupState,
  type TooltipOpenMode,
  type TooltipSide,
  type TooltipTimingConfig,
  tooltipGroupDeadline,
  tooltipGroupReducer,
} from "./tooltip-model.ts";

// ---------- the last input: pointer or keyboard ----------

let pointerWasLast = false;
let modalityUsers = 0;

function onAnyPointerDown(): void {
  pointerWasLast = true;
}
function onAnyKeyDown(): void {
  pointerWasLast = false;
}

/** Watches the last input while any trigger is on the page: focus that follows a press opens nothing. */
function trackModality(): () => void {
  if (modalityUsers++ === 0) {
    document.addEventListener("pointerdown", onAnyPointerDown, true);
    document.addEventListener("keydown", onAnyKeyDown, true);
  }
  return () => {
    if (--modalityUsers > 0) return;
    document.removeEventListener("pointerdown", onAnyPointerDown, true);
    document.removeEventListener("keydown", onAnyKeyDown, true);
    pointerWasLast = false;
  };
}

function isKeyboardFocus(target: Element): boolean {
  if (pointerWasLast) return false;
  try {
    return target.matches(":focus-visible");
  } catch {
    return true;
  }
}

// ---------- groups ----------

/** Triggers that share a warm window: at most one of a group's tooltips is open, and the next one opens at once. */
export interface TooltipGroupHandle {
  readonly config: Required<TooltipTimingConfig>;
  /** Closes what is open and stops the timer. A trigger used after that starts the group again. */
  dispose(): void;
}

interface GroupStore {
  readonly shows: (key: string) => boolean;
  readonly modeOf: (key: string) => TooltipOpenMode | null;
  readonly subscribe: (key: string, listener: () => void) => () => void;
  readonly register: (key: string, element: () => Element | null) => () => void;
  readonly send: (event: DistributiveOmit<TooltipGroupEvent, "t">) => void;
  /** The pointer came to `node`, by way of the trigger `key`. */
  readonly enter: (key: string, node: unknown) => void;
  /** The pointer left the trigger `key` for `node`. */
  readonly leave: (key: string, node: unknown) => void;
  /** The pointer left the tooltip of `key` for `node`. */
  readonly leaveTooltip: (key: string, node: unknown) => void;
  readonly focus: (key: string, node: unknown) => void;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

const stores = new WeakMap<TooltipGroupHandle, GroupStore>();

function shownBy(state: TooltipGroupState): string | null {
  return state.phase === "open" || state.phase === "closing" ? state.id : null;
}

function createStore(config: Required<TooltipTimingConfig>): GroupStore {
  let state: TooltipGroupState = { phase: "idle" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopPopups: (() => void) | null = null;
  const triggers = new Map<string, () => Element | null>();
  const listeners = new Map<string, Set<() => void>>();

  const activeId = (): string | null => ("id" in state ? state.id : null);
  const elementOf = (key: string | null): Element | null => (key === null ? null : (triggers.get(key)?.() ?? null));

  const send: GroupStore["send"] = (event) => {
    const before = shownBy(state);
    state = tooltipGroupReducer(state, { ...event, t: performance.now() } as TooltipGroupEvent, config);
    clearTimeout(timer);
    const deadline = tooltipGroupDeadline(state, config);
    if (deadline !== null) {
      timer = setTimeout(() => send({ type: "tick" }), Math.max(0, Math.ceil(deadline - performance.now())));
    }
    // Popups matter only while something is open or about to be.
    if (state.phase === "idle") {
      stopPopups?.();
      stopPopups = null;
    } else {
      stopPopups ??= subscribePopupOpen((_id, popupEl) => {
        send({ type: "popup-open", shouldDismissActive: !contains(popupEl, elementOf(activeId())) });
      });
    }
    const after = shownBy(state);
    if (before === after) return;
    for (const key of [before, after]) {
      if (key !== null) for (const listener of [...(listeners.get(key) ?? [])]) listener();
    }
  };

  /** The innermost trigger that holds `node`, read from the page: React also reports portaled children as inside. */
  const triggerAt = (node: unknown): { key: string; element: Element } | null => {
    const hovered: { key: string; element: Element }[] = [];
    for (const [key, read] of triggers) {
      const element = read();
      if (element && contains(element, node)) hovered.push({ key, element });
    }
    return resolveDeepestTrigger(hovered, (a, b) => a.element !== b.element && a.element.contains(b.element));
  };

  const enterTrigger = (key: string): void => {
    const active = activeId();
    const isAncestorOfActive =
      active !== null && active !== key && contains(elementOf(key), elementOf(active)) === true;
    send({ type: "pointer-enter", id: key, isAncestorOfActive });
  };

  return {
    shows: (key) => shownBy(state) === key,
    modeOf: (key) => (state.phase === "open" && state.id === key ? state.mode : null),
    subscribe: (key, listener) => {
      const set = listeners.get(key) ?? new Set();
      listeners.set(key, set);
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) listeners.delete(key);
      };
    },
    register: (key, element) => {
      triggers.set(key, element);
      const untrack = trackModality();
      return () => {
        untrack();
        triggers.delete(key);
        send({ type: "unregister", id: key });
      };
    },
    send,
    enter: (key, node) => {
      // Entering a cell enters its row too: only the innermost trigger speaks.
      if (triggerAt(node)?.key === key) enterTrigger(key);
    },
    leave: (key, node) => {
      const element = elementOf(key);
      if (contains(element, node)) return;
      const next = triggerAt(node);
      const fallbackAncestorId = next && contains(next.element, element) ? next.key : null;
      send({ type: "pointer-leave", id: key, fallbackAncestorId });
    },
    leaveTooltip: (key, node) => {
      send({ type: "tooltip-leave", id: key });
      // React keeps a row "entered" while the pointer is on a tooltip rendered inside it, so nothing else reports this.
      const next = triggerAt(node);
      if (next) enterTrigger(next.key);
    },
    focus: (key, node) => {
      if (triggerAt(node)?.key === key) send({ type: "focus", id: key });
    },
  };
}

/** A group with its own timing. Triggers without a group share one with the default timing. */
export function createTooltipGroup(config: TooltipTimingConfig = {}): TooltipGroupHandle {
  const full: Required<TooltipTimingConfig> = {
    openDelayMs: config.openDelayMs ?? DEFAULT_TOOLTIP_TIMING.openDelayMs,
    closeGraceMs: config.closeGraceMs ?? DEFAULT_TOOLTIP_TIMING.closeGraceMs,
    warmWindowMs: config.warmWindowMs ?? DEFAULT_TOOLTIP_TIMING.warmWindowMs,
  };
  const store = createStore(full);
  // "escape" is the reducer's way straight to idle; it clears the timer and the popup subscription too.
  const handle: TooltipGroupHandle = { config: full, dispose: () => store.send({ type: "escape" }) };
  stores.set(handle, store);
  return handle;
}

let sharedGroup: TooltipGroupHandle | undefined;

function storeOf(group: TooltipGroupHandle | undefined): GroupStore {
  const own = group && stores.get(group);
  if (own) return own;
  sharedGroup ??= createTooltipGroup();
  return stores.get(sharedGroup)!;
}

// ---------- the hook ----------

export interface UseTooltipOptions {
  /** Controls it. Leave it out to open on hover and keyboard focus. */
  readonly open?: boolean;
  /** Hover, focus, Escape and the rest ask for this change; without `open` it already happened. */
  readonly onOpenChange?: (open: boolean) => void;
  readonly disabled?: boolean;
  /**
   * What it hangs from, when that is not the trigger. With `anchorRect` as well it only says where the tooltip belongs:
   * whose look it takes and which popup it is in.
   */
  readonly anchorRef?: RefObject<Element | null>;
  /** A rect in viewport coordinates to hang from, such as a 0×0 point on a chart. */
  readonly anchorRect?: PopupRect | null;
  /** Default: "top". The opposite side is taken when only that fits; "left" and "right" go above or below when neither does. */
  readonly side?: TooltipSide;
  /** Default: "center". */
  readonly align?: TooltipAlign;
  /** The gap to the anchor. Default: 6. */
  readonly offset?: number;
  /** The pointer can move onto the tooltip and keep it open. Default: true, and false with `anchorRect`. */
  readonly interactive?: boolean;
  /** Default: `--lu-tip-max-w` (320px). */
  readonly maxWidth?: number;
  readonly group?: TooltipGroupHandle;
  /** See `UsePopupOptions.portalContainer`. */
  readonly portalContainer?: HTMLElement | ((anchor: HTMLElement) => HTMLElement | null) | null;
  readonly id?: string;
}

export interface TooltipTriggerProps {
  /** A callback, which any element takes: a button's own ref type would not fit a row's. */
  readonly ref?: RefCallback<Element>;
  readonly "aria-describedby"?: string;
  readonly onPointerEnter?: PointerEventHandler<Element>;
  readonly onPointerLeave?: PointerEventHandler<Element>;
  readonly onPointerDown?: PointerEventHandler<Element>;
  readonly onFocus?: FocusEventHandler<Element>;
  readonly onBlur?: FocusEventHandler<Element>;
}

export interface UseTooltipResult {
  readonly id: string;
  readonly open: boolean;
  /** Whether the tooltip is on the page, its exit included. */
  readonly mounted: boolean;
  readonly state: PopupPresenceState;
  readonly side: TooltipSide;
  /** The trigger's own props with the tooltip's merged in: its ref and handlers still run, the rest stays as it is. */
  readonly getTriggerProps: <P extends object>(userProps?: P) => P & TooltipTriggerProps;
  readonly portal: (content: ReactNode, options?: { readonly className?: string }) => ReactNode;
  readonly reposition: () => void;
}

interface Position {
  readonly left: number;
  readonly top: number;
  readonly side: TooltipSide;
  readonly maxHeight: number | undefined;
}

type Phase = "closed" | PopupPresenceState;

// The bundler replaces process.env.NODE_ENV; unbundled in a browser there is no `process`, and no warning.
declare const process: { readonly env: { readonly NODE_ENV?: string } };

function isDev(): boolean {
  try {
    return process.env.NODE_ENV !== "production";
  } catch {
    return false;
  }
}

const warnedTitles = new WeakSet<Element>();

function warnAboutTitle(element: Element | null): void {
  if (!element?.getAttribute("title")?.trim() || warnedTitles.has(element) || !isDev()) return;
  warnedTitles.add(element);
  console.warn("[ledger-ui] A tooltip trigger still has a title: the browser shows a second tooltip.", element);
}

function setRef<T>(ref: Ref<T> | undefined, value: T | null): (() => void) | undefined {
  if (typeof ref === "function") return ref(value) ?? undefined;
  if (ref) ref.current = value;
  return undefined;
}

function chain<E>(theirs: ((event: E) => void) | undefined, ours: (event: E) => void): (event: E) => void {
  return (event) => {
    theirs?.(event);
    ours(event);
  };
}

/**
 * A tooltip for any element: spread `getTriggerProps(ownProps)` on it and render `portal(content)` anywhere beside it. No
 * element is added around the trigger. Touch never opens it, so nothing in it may be the only place to learn something.
 */
export function useTooltip(options: UseTooltipOptions = {}): UseTooltipResult {
  const { anchorRect, disabled = false, maxWidth, onOpenChange, portalContainer } = options;
  const interactive = options.interactive ?? anchorRect === undefined;
  const group = storeOf(options.group);
  const key = useId();
  const id = options.id ?? key;
  const trigger = useRef<Element | null>(null);
  const tip = useRef<HTMLDivElement | null>(null);
  const latest = useRef(options);
  latest.current = options;

  const requested = useSyncExternalStore(
    useCallback((listener: () => void) => group.subscribe(key, listener), [group, key]),
    () => group.shows(key),
    () => false,
  );
  const anchorElement = useCallback((): Element | null => latest.current.anchorRef?.current ?? trigger.current, []);
  // `anchorRect: null` says there is no point yet: nowhere to show it, whatever `anchorRef` holds.
  // Not a check of the refs: a tooltip open from its first render has none yet, and is placed once they are set.
  const open = !disabled && (options.open ?? requested) && anchorRect !== null;

  const [phase, setPhase] = useState<Phase>(open ? "opening" : "closed");
  const [position, setPosition] = useState<Position | null>(null);
  const [depth, setDepth] = useState(0);
  if (open && phase === "closed") setPhase("opening");
  // Back while it fades out: it fades in from where it is.
  if (open && phase === "closing") setPhase("open");
  if (!open && (phase === "opening" || phase === "open")) setPhase("closing");
  const live = open && (phase === "opening" || phase === "open");

  useIsoLayoutEffect(() => {
    if (disabled) return;
    return group.register(key, () => trigger.current);
  }, [group, key, disabled]);

  const reported = useRef(false);
  useEffect(() => {
    if (reported.current === requested) return;
    reported.current = requested;
    onOpenChange?.(requested);
  }, [requested, onOpenChange]);

  useEffect(() => {
    if (!disabled) warnAboutTitle(trigger.current);
  });

  /** Where the anchor was when the tooltip was last placed. */
  const seenAt = useRef<DOMRect | null>(null);
  const reposition = useCallback(() => {
    const el = tip.current;
    const { anchorRect: virtual, side, align, offset } = latest.current;
    const own = anchorElement()?.getBoundingClientRect() ?? null;
    const box = virtual ?? own;
    if (!el || !box || typeof window === "undefined") return;
    seenAt.current = own;
    // Measure without a previous cut, so a tooltip that grew is placed at its full size.
    const cut = el.style.maxHeight;
    el.style.maxHeight = "";
    const { width, height } = el.getBoundingClientRect();
    el.style.maxHeight = cut;
    const viewport = window.visualViewport;
    const placed = placeTooltipRect(
      { x: box.x, y: box.y, width: box.width, height: box.height },
      { width, height },
      { width: viewport?.width ?? window.innerWidth, height: viewport?.height ?? window.innerHeight },
      { side, align, offset },
    );
    const next: Position = {
      left: roundToDevice(placed.x),
      top: roundToDevice(placed.y),
      side: placed.side,
      maxHeight: placed.height < height - 0.5 ? Math.floor(placed.height) : undefined,
    };
    setPosition((prev) =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.side === next.side &&
      prev.maxHeight === next.maxHeight
        ? prev
        : next,
    );
  }, [anchorElement]);

  // After every render while it shows: a new rect or new content is in place before the next paint, with no new fade.
  useIsoLayoutEffect(() => {
    if (live) reposition();
  });

  useIsoLayoutEffect(() => {
    if (!live) return;
    const measure = (): void => setDepth(getPopupDepthFor(anchorElement()));
    measure();
    // Open from its popup's first commit, it runs before that popup has joined the tree.
    return subscribePopupOpen(measure);
  }, [live, anchorElement]);

  useIsoLayoutEffect(() => {
    if (phase !== "opening") return;
    // The browser takes the "opening" style first, then transitions from it.
    tip.current?.getBoundingClientRect();
    const frame = requestAnimationFrame(() => setPhase((p) => (p === "opening" ? "open" : p)));
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  // Closing: unmount now when nothing animates, else on transitionend or a hard timeout.
  useIsoLayoutEffect(() => {
    if (phase !== "closing") return;
    const el = tip.current;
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
  }, [phase]);

  // Escape reaches it through the popup tree's one listener, before any popup.
  useIsoLayoutEffect(() => {
    if (!open) return;
    let asked = false;
    return registerTooltipDismisser({
      surface: () => tip.current,
      anchor: anchorElement,
      dismiss: () => {
        const { open: controlled, onOpenChange: ask } = latest.current;
        // An owner that keeps it open is asked once, so Escape still reaches the popups behind it.
        if (controlled !== undefined && (asked || !ask)) return false;
        asked = true;
        if (group.shows(key)) {
          group.send({ type: "escape" });
          return true;
        }
        if (controlled !== true) return false;
        ask?.(false);
        return true;
      },
    });
  }, [open, group, key, anchorElement]);

  useEffect(() => {
    if (!live || typeof window === "undefined") return;
    const onScroll = (event: Event): void => {
      if (contains(tip.current, event.target)) return;
      // Another pane's scroll moves nothing here, nor does one that was over before this opened.
      const at = anchorElement()?.getBoundingClientRect();
      const was = seenAt.current;
      if (at && was && Math.abs(at.x - was.x) < 0.5 && Math.abs(at.y - was.y) < 0.5) return;
      // Tab scrolls the element it focuses into view: that tooltip follows instead of closing.
      const follows = latest.current.open !== undefined || group.modeOf(key) === "focus";
      if (follows) reposition();
      else group.send({ type: "escape" });
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("scroll", reposition);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => reposition()) : null;
    if (tip.current) observer?.observe(tip.current);
    const anchor = anchorElement();
    if (anchor) observer?.observe(anchor);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("scroll", reposition);
      observer?.disconnect();
    };
  }, [live, group, key, reposition, anchorElement]);

  const mounted = phase !== "closed";
  const state: PopupPresenceState = phase === "closed" ? "closing" : phase;
  const side = position?.side ?? options.side ?? "top";

  // One callback per user ref, so React does not detach and attach the trigger on every render.
  const merged = useRef<{ user: Ref<Element> | undefined; ref: RefCallback<Element> } | null>(null);
  const refWith = (user: Ref<Element> | undefined): RefCallback<Element> => {
    if (merged.current?.user !== user || !merged.current) {
      merged.current = {
        user,
        ref: (element) => {
          trigger.current = element;
          const cleanup = setRef(user, element);
          return () => {
            trigger.current = null;
            if (cleanup) cleanup();
            else setRef(user, null);
          };
        },
      };
    }
    return merged.current.ref;
  };

  const getTriggerProps = <P extends object>(userProps?: P): P & TooltipTriggerProps => {
    const user: TooltipTriggerProps = userProps ?? {};
    const hover = (run: (event: PointerEvent<Element>) => void) => (event: PointerEvent<Element>) => {
      if (disabled || event.pointerType === "touch") return;
      // A component that takes the handlers but not the ref still has an element.
      trigger.current ??= event.currentTarget;
      run(event);
    };
    const ours: TooltipTriggerProps = {
      ref: refWith(user.ref),
      "aria-describedby": cx(user["aria-describedby"], mounted && id) || undefined,
      onPointerEnter: chain(
        user.onPointerEnter,
        hover((event) => group.enter(key, event.target)),
      ),
      onPointerLeave: chain(
        user.onPointerLeave,
        hover((event) => group.leave(key, event.relatedTarget)),
      ),
      onPointerDown: chain(user.onPointerDown, (event: PointerEvent<Element>) => {
        // Not for a press inside a portaled child, such as another trigger's tooltip.
        if (!disabled && contains(event.currentTarget, event.target)) group.send({ type: "pointer-down", id: key });
      }),
      onFocus: chain(user.onFocus, (event: FocusEvent<Element>) => {
        if (disabled || !isKeyboardFocus(event.target)) return;
        trigger.current ??= event.currentTarget;
        group.focus(key, event.target);
      }),
      onBlur: chain(user.onBlur, (event: FocusEvent<Element>) => {
        if (!disabled && !contains(event.currentTarget, event.relatedTarget)) group.send({ type: "blur", id: key });
      }),
    };
    return { ...userProps, ...ours } as P & TooltipTriggerProps;
  };

  const portal = (content: ReactNode, { className }: { readonly className?: string } = {}): ReactNode => {
    if (!mounted || typeof document === "undefined") return null;
    const anchor = anchorElement();
    const custom = typeof portalContainer === "function" ? null : portalContainer;
    const container =
      (typeof portalContainer === "function" && anchor ? portalContainer(anchor as HTMLElement) : custom) ??
      document.body;
    const style: CSSProperties & { "--lu-tip-max-w"?: string } = {
      left: position?.left ?? 0,
      top: position?.top ?? 0,
      zIndex: `calc(var(--lu-z-tooltip, 300) + ${depth})`,
      ...(maxWidth !== undefined ? { "--lu-tip-max-w": `${maxWidth}px` } : {}),
      ...(position?.maxHeight !== undefined ? { maxHeight: position.maxHeight, overflowY: "auto" } : {}),
      ...(position === null ? { visibility: "hidden" } : {}),
    };
    return createPortal(
      <div className="lu-tip-layer" data-lu-tooltip={key} {...scopeAttributesFor(anchor, container)}>
        <div
          ref={tip}
          id={id}
          role="tooltip"
          className={cx("lu-tip", className)}
          data-state={state}
          data-side={side}
          data-interactive={interactive ? "" : undefined}
          aria-hidden={state === "closing" || undefined}
          style={style}
          onPointerEnter={(event) => {
            if (event.pointerType !== "touch") group.send({ type: "tooltip-enter", id: key });
          }}
          onPointerLeave={(event) => {
            if (event.pointerType !== "touch") group.leaveTooltip(key, event.relatedTarget);
          }}
          onClick={stopHere}
          onDoubleClick={stopHere}
        >
          {content}
        </div>
      </div>,
      container,
    );
  };

  return { id, open, mounted, state, side, getTriggerProps, portal, reposition };
}

/** React hands a portal's events to the component tree: a click to select the text would open the row it belongs to. */
function stopHere(event: MouseEvent): void {
  event.stopPropagation();
}

// ---------- the component ----------

export interface TooltipProps extends UseTooltipOptions {
  /** Null, undefined, a boolean or "" turns the tooltip off and leaves the child as it is. */
  readonly content: ReactNode;
  readonly className?: string;
  /** The one element it belongs to. Leave it out for a controlled tooltip on an `anchorRect`. */
  readonly children?: ReactElement<Record<string, unknown>>;
}

function isEmpty(content: ReactNode): boolean {
  return content === null || content === undefined || typeof content === "boolean" || content === "";
}

/** A tooltip for its one child, which keeps its place, its props and its ref. */
export function Tooltip(props: TooltipProps): ReactElement {
  const { content, className, children, ...options } = props;
  const empty = isEmpty(content);
  // Kept for the exit: content that goes away with the chart's cursor fades out whole.
  const last = useRef<ReactNode>(null);
  if (!empty) last.current = content;
  const tooltip = useTooltip({ ...options, disabled: options.disabled === true || empty });
  return (
    <>
      {children ? cloneElement(children, tooltip.getTriggerProps(children.props)) : null}
      {tooltip.portal(last.current, { className })}
    </>
  );
}
