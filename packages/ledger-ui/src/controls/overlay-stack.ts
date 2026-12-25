// The one stack every overlay stands in: popups, popovers, modals and drawers. No React here.
//
// Two halves. `createOverlayStack` is the pure model: who contains whom, who paints above whom, and what an Escape
// does. `createOverlayCoordinator` ties one such model to a document: the single Escape listener, focus going back when
// an overlay closes, and the page's scroll lock. `overlayStack` is the page's own coordinator.

export type OverlayState = "open" | "closing";

/** Why an overlay closes. "outside" is any press outside it, a scrim included. */
export type OverlayCloseReason = "escape" | "outside" | "programmatic";

export interface OverlayFlags {
  /** Something is running that a stray Escape or press must not cut off. The owner itself may still close it. */
  readonly busy: boolean;
  /** Holds the page's scroll while registered. */
  readonly modal: boolean;
  /** When false, an Escape that reaches this overlay does nothing here and goes on to the page. */
  readonly closeOnEscape: boolean;
}

export interface OverlayNode extends OverlayFlags {
  readonly id: string;
  /** The overlay this one was opened from. Always one in the stack, with a lower `seq`. */
  readonly parentId: string | null;
  /** The stacking slot, from 1. A new overlay takes the slot above every other. */
  readonly seq: number;
  readonly state: OverlayState;
}

export type OverlayEscape =
  | { readonly action: "none" }
  /** The top overlay is busy or already closing: it swallows the key, and nothing under it hears it. */
  | { readonly action: "absorb"; readonly id: string }
  | { readonly action: "close"; readonly id: string };

/** `z-index` of an overlay's scrim. */
export function overlayScrimZIndex(seq: number): string {
  return `calc(var(--lu-z-popup, 200) + ${seq * 2})`;
}

/** `z-index` of an overlay's surface: just above its own scrim, under the next overlay's. */
export function overlaySurfaceZIndex(seq: number): string {
  return `calc(var(--lu-z-popup, 200) + ${seq * 2 + 1})`;
}

/** `z-index` of a tooltip while `topSeq` is the highest slot in use (0 for none): above every overlay. */
export function overlayTooltipZIndex(topSeq: number): string {
  return `calc(max(var(--lu-z-tooltip, 300), var(--lu-z-popup, 200) + ${topSeq * 2 + 2}))`;
}

export interface OverlayStack {
  /** Every overlay, lowest slot first. */
  readonly nodes: () => readonly OverlayNode[];
  readonly get: (id: string) => OverlayNode | undefined;
  /** The highest slot in use; 0 when the stack is empty. */
  readonly topSeq: () => number;
  /** Puts an overlay on top. An id already present is taken out first. A parent not in the stack counts as none. */
  readonly add: (id: string, parentId: string | null, flags?: Partial<OverlayFlags>) => OverlayNode;
  /** Takes an overlay out. Its children pass to its own parent. */
  readonly remove: (id: string) => boolean;
  /** Changes an overlay's parent, lifting it and its subtree above that parent when they stand lower. */
  readonly adopt: (id: string, parentId: string) => boolean;
  readonly patch: (id: string, change: Partial<OverlayFlags & { readonly state: OverlayState }>) => boolean;
  /** Whether `id` is `rootId` or was opened from inside it, over any number of hops. */
  readonly isInSubtree: (rootId: string, id: string | null) => boolean;
  /** What an Escape does now. Only the top overlay is asked; it never has children, since those stand higher. */
  readonly resolveEscape: () => OverlayEscape;
}

export function createOverlayStack(): OverlayStack {
  const byId = new Map<string, OverlayNode>();

  const nodes = (): OverlayNode[] => [...byId.values()].sort((a, b) => a.seq - b.seq);
  // The highest slot plus one, not an ever-growing counter: a page open all day stays under the app's own layers.
  const topSeq = (): number => nodes().at(-1)?.seq ?? 0;

  const isInSubtree = (rootId: string, id: string | null): boolean => {
    let current = id;
    while (current !== null) {
      const node = byId.get(current);
      if (!node) return false;
      if (current === rootId) return true;
      current = node.parentId;
    }
    return false;
  };

  const remove = (id: string): boolean => {
    const gone = byId.get(id);
    if (!gone) return false;
    byId.delete(id);
    for (const node of nodes()) if (node.parentId === id) byId.set(node.id, { ...node, parentId: gone.parentId });
    return true;
  };

  return {
    nodes,
    get: (id) => byId.get(id),
    topSeq,
    add(id, parentId, flags) {
      remove(id);
      const node: OverlayNode = {
        busy: flags?.busy ?? false,
        modal: flags?.modal ?? false,
        closeOnEscape: flags?.closeOnEscape ?? true,
        id,
        parentId: parentId !== null && byId.has(parentId) ? parentId : null,
        seq: topSeq() + 1,
        state: "open",
      };
      byId.set(id, node);
      return node;
    },
    remove,
    adopt(id, parentId) {
      const child = byId.get(id);
      const parent = byId.get(parentId);
      if (!child || !parent || child.parentId === parentId || isInSubtree(id, parentId)) return false;
      byId.set(id, { ...child, parentId });
      if (child.seq < parent.seq) {
        for (const node of nodes().filter((n) => isInSubtree(id, n.id))) {
          byId.set(node.id, { ...node, seq: topSeq() + 1 });
        }
      }
      return true;
    },
    patch(id, change) {
      const node = byId.get(id);
      if (!node) return false;
      // Field by field: a prop passed on as undefined must leave its flag alone.
      const next: OverlayNode = {
        ...node,
        busy: change.busy ?? node.busy,
        modal: change.modal ?? node.modal,
        closeOnEscape: change.closeOnEscape ?? node.closeOnEscape,
        state: change.state ?? node.state,
      };
      if (
        next.busy === node.busy &&
        next.modal === node.modal &&
        next.closeOnEscape === node.closeOnEscape &&
        next.state === node.state
      )
        return false;
      byId.set(id, next);
      return true;
    },
    isInSubtree,
    resolveEscape() {
      const top = nodes().at(-1);
      if (!top) return { action: "none" };
      if (top.busy || top.state === "closing") return { action: "absorb", id: top.id };
      return top.closeOnEscape ? { action: "close", id: top.id } : { action: "none" };
    },
  };
}

const OVERLAY_SELECTOR = "[data-lu-overlay], [data-lu-popup]";

export interface OverlayRegistration extends Partial<OverlayFlags> {
  /** Also the value of `data-lu-overlay` (or `data-lu-popup`) on the overlay's outermost element. */
  readonly id: string;
  /** The owner's `open` as last rendered. An owner that declines a close keeps answering true. */
  readonly isOpen: () => boolean;
  readonly onClose: (reason: OverlayCloseReason) => void;
  /** The element the overlay opened from. The overlay it stands in becomes the parent. */
  readonly anchor?: () => HTMLElement | null;
  /** The parent, where the anchor can't tell. */
  readonly parentId?: string | null;
  /** Where focus goes on close. Default: what had it at registration, else the anchor. */
  readonly focusReturn?: () => HTMLElement | null;
  /** Default: true. */
  readonly restoreFocus?: boolean;
}

export interface OverlayCoordinator {
  /**
   * Puts an open overlay on top of the stack. Call it once the overlay's element is in the document, and call the
   * returned function when that element leaves, after its exit transition: until then a closing overlay keeps its slot
   * and swallows Escape. Registering an id again (it opened again while closing) starts it afresh.
   */
  readonly register: (registration: OverlayRegistration) => () => void;
  readonly update: (id: string, flags: Partial<OverlayFlags>) => void;
  /**
   * Asks the owner to close, and hands focus back at once. False when there is nothing to do: unknown, already closing,
   * or busy (which only stops "escape" and "outside"). An owner still open a task later has declined: the overlay is
   * open again and has its focus back.
   */
  readonly requestClose: (id: string, reason?: OverlayCloseReason) => boolean;
  /** The owner closed it by itself: as `requestClose`, without asking. Does nothing after a `requestClose`. */
  readonly markClosing: (id: string) => boolean;
  /** Escape asks this first. It returns whether it dismissed a tooltip, which uses the key up. */
  readonly setTooltipDismisser: (dismiss: () => boolean) => () => void;
  /** The innermost registered overlay whose element holds `target`. */
  readonly overlayIdOf: (target: EventTarget | null) => string | null;
  /** Whether `target` is inside the overlay or one opened from inside it. */
  readonly containsTarget: (id: string, target: EventTarget | null) => boolean;
  readonly isInSubtree: (rootId: string, id: string | null) => boolean;
  /** The overlay's slot, or null. It can rise while open, when its parent registers after it: see `subscribe`. */
  readonly seqOf: (id: string) => number | null;
  readonly topSeq: () => number;
  readonly nodes: () => readonly OverlayNode[];
  /** Calls `listener` after every change to the stack. */
  readonly subscribe: (listener: () => void) => () => void;
}

interface OverlayRecord {
  readonly registration: OverlayRegistration;
  readonly previousFocus: HTMLElement | null;
}

export function createOverlayCoordinator(
  getDocument: () => Document | null = () => (typeof document === "undefined" ? null : document),
): OverlayCoordinator {
  const stack = createOverlayStack();
  const records = new Map<string, OverlayRecord>();
  const listeners = new Set<() => void>();
  let tooltipDismisser: (() => boolean) | null = null;
  let stopListening: (() => void) | null = null;
  let unlockScroll: (() => void) | null = null;

  const activeElement = (): HTMLElement | null => {
    const doc = getDocument();
    const el = doc?.activeElement ?? null;
    return el === null || el === doc?.body ? null : (el as HTMLElement);
  };

  const overlayIdOf = (target: EventTarget | null): string | null => {
    const node = target as Node | null;
    const start = node?.nodeType === 1 ? (node as Element) : node?.parentElement;
    let el = start?.closest(OVERLAY_SELECTOR) ?? null;
    while (el) {
      const id = el.getAttribute("data-lu-overlay") ?? el.getAttribute("data-lu-popup");
      if (id !== null && stack.get(id)) return id;
      el = el.parentElement?.closest(OVERLAY_SELECTOR) ?? null;
    }
    return null;
  };

  const containsTarget = (id: string, target: EventTarget | null): boolean =>
    stack.isInSubtree(id, overlayIdOf(target));

  const parentFor = ({ parentId, anchor }: OverlayRegistration): string | null => {
    return parentId != null && stack.get(parentId) ? parentId : overlayIdOf(anchor?.() ?? null);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    // An Escape that ends an input method's composition belongs to the text field.
    if (event.key !== "Escape" || event.isComposing) return;
    const dismissed = tooltipDismisser?.() ?? false;
    const answer: OverlayEscape = dismissed ? { action: "none" } : stack.resolveEscape();
    if (!dismissed && answer.action === "none") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (answer.action === "close") requestClose(answer.id, "escape");
  };

  const changed = (): void => {
    const doc = getDocument();
    const wanted = records.size > 0 || tooltipDismisser !== null;
    if (doc && wanted && !stopListening) {
      doc.addEventListener("keydown", onKeyDown, true);
      stopListening = () => doc.removeEventListener("keydown", onKeyDown, true);
    } else if (!wanted) {
      stopListening?.();
      stopListening = null;
    }
    // One lock for any number of modals: taken by the first, given back by the last.
    const locks = stack.nodes().some((node) => node.modal);
    if (doc && locks && !unlockScroll) {
      unlockScroll = lockBodyScroll(doc);
    } else if (!locks) {
      unlockScroll?.();
      unlockScroll = null;
    }
    for (const listener of [...listeners]) listener();
  };

  /** Marks it closing, lets `ask` run, and moves focus back. Returns what it moved, so a declined close can undo it. */
  const beginClose = (
    id: string,
    reason: OverlayCloseReason,
    ask?: () => void,
  ): { from: HTMLElement | null; to: HTMLElement } | null => {
    const record = records.get(id);
    const node = stack.get(id);
    if (!record || !node) return null;
    const from = activeElement();
    const subtree = new Set(stack.nodes().flatMap((n) => (stack.isInSubtree(id, n.id) ? [n.id] : [])));
    // Nothing has the focus: a button went away with it, or Safari gave a pressed one none. After a key, or with the page
    // out of reach until now, it has to go somewhere. A popup its owner closes takes none then: the page may be idle.
    const lost = from === null && (reason === "escape" || node.modal);
    // A press outside takes focus where it lands, so only the keyboard and the owner send it back.
    const holdsFocus = reason !== "outside" && (lost || containsTarget(id, from));
    const { registration, previousFocus } = record;
    stack.patch(id, { state: "closing" });
    changed();
    ask?.();

    if (!holdsFocus || registration.restoreFocus === false) return null;
    // The owner may have moved focus or opened something else in answer: that choice stands.
    const now = activeElement();
    if (now !== null && now !== from) return null;
    if (stack.nodes().some((n) => n.seq > node.seq && n.state === "open" && !subtree.has(n.id))) return null;
    for (const to of [registration.focusReturn?.(), previousFocus, registration.anchor?.()]) {
      const home = to ? overlayIdOf(to) : null;
      if (!to?.isConnected || (home !== null && subtree.has(home))) continue;
      to.focus({ preventScroll: true });
      if (activeElement() === to) return { from, to };
    }
    return null;
  };

  const requestClose = (id: string, reason: OverlayCloseReason = "programmatic"): boolean => {
    const record = records.get(id);
    const node = stack.get(id);
    if (!record || !node || node.state === "closing") return false;
    if (node.busy && reason !== "programmatic") return false;
    let moved: { from: HTMLElement | null; to: HTMLElement } | null = null;
    // A press before the answer is known settles where focus belongs, even on the element that already has it.
    const doc = getDocument();
    const onPress = (): void => {
      moved = null;
    };
    doc?.addEventListener("pointerdown", onPress, true);
    // Set before the owner is asked, so one that throws doesn't leave the overlay closing for good.
    setTimeout(() => {
      doc?.removeEventListener("pointerdown", onPress, true);
      if (records.get(id) !== record || !record.registration.isOpen()) return;
      if (stack.patch(id, { state: "open" })) changed();
      if (!moved || activeElement() !== moved.to) return;
      if (moved.from === null) moved.to.blur();
      else if (moved.from.isConnected) moved.from.focus({ preventScroll: true });
    }, 0);
    moved = beginClose(id, reason, () => record.registration.onClose(reason));
    return true;
  };

  return {
    register(registration) {
      const { id } = registration;
      stack.remove(id);
      const focused = activeElement();
      stack.add(id, parentFor(registration), registration);
      // Focus already moved inside (an autofocus runs before registration) is nothing to go back to.
      const record: OverlayRecord = { registration, previousFocus: containsTarget(id, focused) ? null : focused };
      records.set(id, record);
      // React runs a child's effects before its parent's, and a drawer can turn into an overlay around an open popup:
      // whatever stands inside the newcomer becomes its child now.
      for (const [otherId, other] of records) {
        const parentId = otherId === id ? null : parentFor(other.registration);
        if (parentId !== null) stack.adopt(otherId, parentId);
      }
      changed();
      return () => {
        if (records.get(id) !== record) return;
        records.delete(id);
        stack.remove(id);
        changed();
      };
    },
    update(id, flags) {
      if (stack.patch(id, flags)) changed();
    },
    requestClose,
    markClosing(id) {
      if (stack.get(id)?.state !== "open") return false;
      beginClose(id, "programmatic");
      return true;
    },
    setTooltipDismisser(dismiss) {
      tooltipDismisser = dismiss;
      changed();
      return () => {
        if (tooltipDismisser !== dismiss) return;
        tooltipDismisser = null;
        changed();
      };
    },
    overlayIdOf,
    containsTarget,
    isInSubtree: stack.isInSubtree,
    seqOf: (id) => stack.get(id)?.seq ?? null,
    topSeq: stack.topSeq,
    nodes: stack.nodes,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Stops the body scrolling, padding it by the scrollbar that leaves so the page doesn't shift. Returns the undo. */
function lockBodyScroll(doc: Document): () => void {
  const { body, documentElement } = doc;
  const { overflow, paddingRight } = body.style;
  const width = documentElement.clientWidth;
  const padding = Number.parseFloat(doc.defaultView?.getComputedStyle(body).paddingRight ?? "") || 0;
  body.style.overflow = "hidden";
  const gained = documentElement.clientWidth - width;
  if (gained > 0) body.style.paddingRight = `${padding + gained}px`;
  return () => {
    body.style.overflow = overflow;
    if (gained > 0) body.style.paddingRight = paddingRight;
  };
}

/** The page's own stack. Module state: one page has one. */
export const overlayStack: OverlayCoordinator = createOverlayCoordinator();
