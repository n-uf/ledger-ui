// Small DOM and props helpers every layer above ./dates may use. Private: no entry exports this file. No React here.

// ---------- props ----------

/** The ARIA naming props every control takes, spelled as React and HTML spell them. */
export interface ControlAriaProps {
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
}

export type ControlSize = "md" | "sm";

export function ariaOf(props: ControlAriaProps): ControlAriaProps {
  return {
    "aria-label": props["aria-label"],
    "aria-labelledby": props["aria-labelledby"],
    "aria-describedby": props["aria-describedby"],
  };
}

/**
 * The `data-*` props an app put on a control, for the control's own element. Spread them before the kit's attributes, so
 * that `data-state` and the like always say what the kit means.
 */
export function dataPropsOf(props: object): Record<`data-${string}`, string | number | boolean | undefined> {
  return Object.fromEntries(Object.entries(props).filter(([name]) => name.startsWith("data-")));
}

/** `data-disabled`, `data-dirty`, `data-invalid` (present or absent) and `data-size`, for styles and checks. */
export function stateAttributes(flags: {
  disabled?: boolean | undefined;
  dirty?: boolean | undefined;
  invalid?: boolean | undefined;
  size?: ControlSize | undefined;
}): Record<string, string | undefined> {
  return {
    "data-disabled": flags.disabled ? "" : undefined,
    "data-dirty": flags.dirty ? "" : undefined,
    "data-invalid": flags.invalid ? "" : undefined,
    "data-size": flags.size ?? "md",
  };
}

export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

// ---------- focus ----------

/** Marks an element (or a subtree) that focus traps leave alone, e.g. the textarea of a clipboard fallback. */
const FOCUS_EXEMPT = "[data-lu-focus-exempt]";

const FORM_CONTROLS = "button, input, select, textarea";

/** What the browser can focus without a `tabindex`. */
const NATIVE_FOCUSABLE = [
  "a[href]",
  "area[href]",
  "button:not(:disabled)",
  'input:not(:disabled):not([type="hidden"])',
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "details > summary:first-of-type",
  '[contenteditable]:not([contenteditable="false"])',
].join(", ");

const DISABLED_CONTROL = ':is(button, input, select, textarea):disabled, input[type="hidden"]';

/** Read from the attribute, not from `el.tabIndex`: test DOMs report -1 for natively focusable elements. */
function tabIndexOf(el: Element): number {
  const value = Number.parseInt(el.getAttribute("tabindex") ?? "", 10);
  if (!Number.isNaN(value)) return value;
  return el.matches(NATIVE_FOCUSABLE) ? 0 : -1;
}

/** Whether no ancestor takes `el` out of the tab order: inert, exempt, a closed `<details>`, a disabled `<fieldset>`. */
function isReachable(el: Element): boolean {
  const formControl = el.matches(FORM_CONTROLS);
  let child: Element | null = null;
  for (let node: Element | null = el; node; child = node, node = node.parentElement) {
    if (node.hasAttribute("inert") || node.matches(FOCUS_EXEMPT)) return false;
    if (!child) continue;
    if (node.tagName === "DETAILS" && !node.hasAttribute("open") && child !== firstChildTagged(node, "SUMMARY")) {
      return false;
    }
    if (
      formControl &&
      node.tagName === "FIELDSET" &&
      node.hasAttribute("disabled") &&
      child !== firstChildTagged(node, "LEGEND")
    ) {
      return false;
    }
  }
  return true;
}

function firstChildTagged(parent: Element, tagName: string): Element | undefined {
  return [...parent.children].find((child) => child.tagName === tagName);
}

/** Drawn and not `visibility: hidden`. Never `offsetParent`: it is null for fixed elements and in test DOMs. */
function isVisible(el: Element): boolean {
  if (typeof el.checkVisibility === "function") {
    return el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true });
  }
  if (!el.isConnected) return false;
  const visibility = getComputedStyle(el).visibility;
  if (visibility === "hidden" || visibility === "collapse") return false;
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (getComputedStyle(node).display === "none") return false;
  }
  return true;
}

/**
 * Whether nothing keeps `focus()` from working on `el`. Not whether `el` is of a kind that takes focus: only the browser
 * knows them all (an `<iframe>` is one), so try it and see whether it became `activeElement`.
 */
export function canFocus(el: Element): boolean {
  return el.isConnected && !el.matches(DISABLED_CONTROL) && isReachable(el) && isVisible(el);
}

/** Everything in `root` that Tab could stop at, in document order, each radio of a group included. */
export function focusablesIn(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>(`${NATIVE_FOCUSABLE}, [tabindex]`)].filter(
    (el) => tabIndexOf(el) >= 0 && !el.matches(DISABLED_CONTROL) && isReachable(el) && isVisible(el),
  );
}

function isRadio(el: Element | null): el is HTMLInputElement {
  return el?.tagName === "INPUT" && (el as HTMLInputElement).type === "radio";
}

function sameRadioGroup(a: Element | null, b: Element | null): boolean {
  return isRadio(a) && isRadio(b) && a.name !== "" && a.name === b.name && a.form === b.form;
}

/**
 * The Tab stops of `root`, in document order. A named radio group with a checked radio has one stop, that radio, as in
 * the browser; a group with none checked keeps all its radios, as either end can be the stop.
 */
export function tabbablesIn(root: HTMLElement | null): HTMLElement[] {
  const items = focusablesIn(root);
  const checked = items.filter((el) => isRadio(el) && el.checked);
  return items.filter((el) => checked.every((radio) => radio === el || !sameRadioGroup(radio, el)));
}

/**
 * Keeps Tab and Shift+Tab cycling inside `root`: wraps when the browser would find no further stop in it, and leaves the
 * key alone otherwise. With nothing to stop at, focus stays where it is. Returns true when it handled the key.
 */
export function cycleTab(
  event: { key: string; shiftKey: boolean; preventDefault(): void },
  root: HTMLElement | null,
): boolean {
  if (event.key !== "Tab" || !root) return false;
  const active = root.ownerDocument.activeElement;
  const inside = active !== null && root.contains(active);
  if (!inside && active?.closest(FOCUS_EXEMPT)) return false;
  const items = tabbablesIn(root);
  if (inside) {
    const wanted = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
    // Tab leaves a radio group from any of its radios, so the others are no further stop.
    const further = items.some(
      (el) => el !== active && !sameRadioGroup(el, active) && (active.compareDocumentPosition(el) & wanted) !== 0,
    );
    if (further) return false;
  }
  event.preventDefault();
  (event.shiftKey ? items[items.length - 1] : items[0])?.focus();
  return true;
}

// ---------- motion and scope ----------

export function reducedMotion(): boolean {
  try {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

const SCOPE_ATTRIBUTES = ["data-ledger-scope", "data-look", "data-theme", "data-look-profile"] as const;

/**
 * Gives a layer mounted elsewhere (a portal) the look of its anchor: copies the attributes of the anchor's
 * `[data-ledger-scope]`, and removes them when the anchor has none or the layer already sits in the same scope.
 */
export function mirrorScopeAttributes(anchor: Element | null, layerEl: Element | null): void {
  if (!layerEl) return;
  const scope = anchor?.closest("[data-ledger-scope]") ?? null;
  const source = scope === (layerEl.parentElement?.closest("[data-ledger-scope]") ?? null) ? null : scope;
  for (const name of SCOPE_ATTRIBUTES) {
    const value = source?.getAttribute(name) ?? null;
    if (value === layerEl.getAttribute(name)) continue;
    if (value === null) layerEl.removeAttribute(name);
    else layerEl.setAttribute(name, value);
  }
}

// ---------- clipping ----------

/** A box in viewport coordinates. A `DOMRect` is one. */
export interface AnchorRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const isSet = (value: string | undefined): boolean => value !== undefined && value !== "" && value !== "none";

/** Whether an element with this style is the containing block of its `position: fixed` descendants. */
function containsFixed(style: CSSStyleDeclaration): boolean {
  // Transforms and containment do not apply to inline boxes.
  if (style.display === "inline") return false;
  return (
    isSet(style.transform) ||
    isSet(style.translate) ||
    isSet(style.rotate) ||
    isSet(style.scale) ||
    isSet(style.perspective) ||
    isSet(style.filter) ||
    isSet(style.backdropFilter) ||
    /\b(transform|translate|rotate|scale|perspective|filter|backdrop-filter)\b/.test(style.willChange ?? "") ||
    /\b(layout|paint|strict|content)\b/.test(style.contain ?? "") ||
    /^(auto|hidden)$/.test(style.contentVisibility ?? "")
  );
}

/** The axes on which an element with this style cuts off what it contains. */
function clippedAxes(style: CSSStyleDeclaration): { x: boolean; y: boolean } {
  if (/\b(paint|strict|content)\b/.test(style.contain ?? "") || /^(auto|hidden)$/.test(style.contentVisibility ?? "")) {
    return { x: true, y: true };
  }
  const cuts = (overflow: string | undefined): boolean => Boolean(overflow) && overflow !== "visible";
  return { x: cuts(style.overflowX), y: cuts(style.overflowY) };
}

/** The padding box, where overflow is cut: the border box less borders and scrollbars, at the scale it is drawn. */
function clipEdges(el: Element): { left: number; top: number; right: number; bottom: number } {
  const rect = el.getBoundingClientRect();
  const { offsetWidth, offsetHeight } = el as HTMLElement;
  // An SVG box has no offset size.
  if (!offsetWidth || !offsetHeight) return rect;
  const scaleX = rect.width / offsetWidth;
  const scaleY = rect.height / offsetHeight;
  const left = rect.left + el.clientLeft * scaleX;
  const top = rect.top + el.clientTop * scaleY;
  return { left, top, right: left + el.clientWidth * scaleX, bottom: top + el.clientHeight * scaleY };
}

/**
 * Whether nothing of an anchor can be seen any more: it left the document, or less than 1px of it, on either axis, is
 * left inside the viewport and every box that cuts it off. Only boxes in the anchor's containing-block chain count, so a
 * `position: fixed` anchor is not cut by the scroller around it, and each axis counts on its own.
 *
 * Without an element only the viewport counts. Without a laid-out viewport (0×0, as in a test DOM) the answer is false.
 */
export function isAnchorClipped(anchorRect: AnchorRect, anchorEl: Element | null): boolean {
  if (anchorEl && !anchorEl.isConnected) return true;
  if (typeof document === "undefined") return false;
  const doc = anchorEl?.ownerDocument ?? document;
  const html = doc.documentElement;
  if (html.clientWidth <= 0 || html.clientHeight <= 0) return false;

  let left = Math.max(anchorRect.x, 0);
  let top = Math.max(anchorRect.y, 0);
  let right = Math.min(anchorRect.x + anchorRect.width, html.clientWidth);
  let bottom = Math.min(anchorRect.y + anchorRect.height, html.clientHeight);
  const gone = (): boolean => right - left < 1 || bottom - top < 1;
  if (gone()) return true;
  if (!anchorEl) return false;

  let { position } = getComputedStyle(anchorEl);
  for (let node = anchorEl.parentElement; node && node !== html; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "contents") continue;
    if (position === "fixed" || position === "absolute") {
      const positioned = isSet(style.position) && style.position !== "static";
      if (!containsFixed(style) && !(position === "absolute" && positioned)) continue;
    }
    position = style.position;
    // Overflow does not apply to an inline box. An outer <svg> is one by its display, but is drawn as a block of its own.
    if (style.display === "inline" && node instanceof HTMLElement) continue;
    // The body's overflow belongs to the viewport while the root's own is visible.
    if (node === doc.body) {
      const root = clippedAxes(getComputedStyle(html));
      if (!root.x && !root.y) continue;
    }
    const axes = clippedAxes(style);
    if (!axes.x && !axes.y) continue;
    const edges = clipEdges(node);
    if (axes.x) {
      left = Math.max(left, edges.left);
      right = Math.min(right, edges.right);
    }
    if (axes.y) {
      top = Math.max(top, edges.top);
      bottom = Math.min(bottom, edges.bottom);
    }
    if (gone()) return true;
  }
  return false;
}
