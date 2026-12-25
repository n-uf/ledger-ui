"use client";

import { type ReactNode, type RefObject, useContext, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useIsoLayoutEffect, usePresence } from "../internal/presence.ts";
import {
  contains,
  keepTabInside,
  OverlayParent,
  scopeAttributesFor,
  useFocusOnOpen,
  useOpener,
  useOverlay,
  useScopeMirror,
  useSpareEscape,
} from "./overlay.ts";
import { overlaySurfaceZIndex } from "./overlay-stack.ts";
import { ariaOf, type ControlAriaProps, cx, dataPropsOf } from "./parts.tsx";
import { Scrim } from "./Scrim.tsx";

export type DrawerSide = "right" | "left";
export type DrawerMode = "overlay" | "inline";

/** A drawer needs a name: `aria-label` or `aria-labelledby`. */
export interface DrawerProps extends ControlAriaProps {
  /** For the drawer's element. What the kit sets itself (`data-state`, `data-side`, `data-mode`) wins. */
  readonly [key: `data-${string}`]: string | number | boolean | undefined;
  open: boolean;
  onClose: () => void;
  /** Default: "right". */
  side?: DrawerSide;
  /** "overlay" lays it over the page's edge; "inline" is a column of the row it is rendered in. Default: "overlay". */
  mode?: DrawerMode;
  /**
   * Whether it mounts in `document.body`. Default: true for an overlay. Set false for a drawer whose `mode` changes with
   * the window: it then stays where it is rendered, and keeps its fields, its scroll and its focus.
   */
  portal?: boolean;
  /** An overlay with a scrim, which keeps focus inside and the page from scrolling. Default: true for an overlay. */
  modal?: boolean;
  /** Something is running: Escape and a press outside do nothing until it is done. The app may still close it. */
  busy?: boolean;
  /**
   * Default: true. Inline, it hears only an Escape nothing else on the page has used, wherever the focus is.
   */
  closeOnEscape?: boolean;
  /** For an overlay. Default: true. */
  closeOnOutside?: boolean;
  /** Without a scrim: true for a target whose press leaves it open, such as the rows that fill it. */
  outsideIgnore?: (target: Node) => boolean;
  /** Where focus goes when it opens. Default: a modal's first control; one without a scrim leaves focus where it is. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** A new value moves focus in again. */
  focusKey?: string | number;
  /** Where focus goes when it closes with focus inside. Default: what had it when the drawer opened. */
  focusReturnRef?: RefObject<HTMLElement | null>;
  /** Default: true. */
  restoreFocus?: boolean;
  /** An element whose `[data-ledger-scope]` look a drawer in `document.body` takes. Default: what it opened from. */
  scopeRef?: RefObject<HTMLElement | null>;
  className?: string;
  children: ReactNode;
}

/** A panel at the page's edge, or a column beside its content. It can change from one to the other while it is open. */
export function Drawer(props: DrawerProps): ReactNode {
  const { open, onClose, busy = false, className, focusReturnRef, initialFocusRef, scopeRef, side = "right" } = props;
  const mode = props.mode ?? "overlay";
  const overlay = mode === "overlay";
  const portaled = props.portal ?? overlay;
  const modal = overlay && (props.modal ?? true);
  const closeOnEscape = props.closeOnEscape ?? true;
  const closeOnOutside = overlay && (props.closeOnOutside ?? true);
  const id = useId();
  const parent = useContext(OverlayParent);
  const layer = useRef<HTMLDivElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const opener = useOpener(open);
  const scopeAnchor = (): HTMLElement | null => scopeRef?.current ?? opener();
  const { mounted, state } = usePresence({ open, ref: panel });
  useScopeMirror(() => (portaled ? scopeAnchor() : layer.current), layer);
  const seq = useOverlay({
    id,
    open,
    mounted,
    stacked: overlay,
    onClose,
    surfaceRef: panel,
    anchor: opener,
    focusReturn: () => focusReturnRef?.current ?? null,
    restoreFocus: props.restoreFocus,
    modal,
    busy,
    closeOnEscape,
    // With a scrim, that hears the press.
    closeOnOutside: closeOnOutside && !modal && !busy,
    outsideIgnore: props.outsideIgnore,
    trapFocus: modal,
  });
  useSpareEscape(open && !overlay && closeOnEscape && !busy, panel, onClose);
  useFocusOnOpen({
    id,
    active: open && mounted,
    onOpen: modal || initialFocusRef !== undefined,
    focusKey: props.focusKey,
    surfaceRef: panel,
    preferred: () => initialFocusRef?.current ?? null,
  });
  useInlineFocusReturn(open && !overlay, open, () => {
    if (props.restoreFocus === false || !contains(panel.current, document.activeElement)) return;
    const to = [focusReturnRef?.current, opener()].find((el) => el?.isConnected && !contains(panel.current, el));
    to?.focus({ preventScroll: true });
  });

  if (!mounted) return null;
  // One tree for both modes: only attributes change between them, so nothing in it mounts again.
  const drawer = (
    <OverlayParent value={overlay ? id : parent}>
      <div
        ref={layer}
        className="lu-overlay"
        data-lu-overlay={overlay ? id : undefined}
        {...(portaled && typeof document !== "undefined" ? scopeAttributesFor(scopeAnchor(), document.body) : {})}
      >
        <Scrim id={id} seq={seq} state={modal ? state : "closing"} closes={closeOnOutside && !busy} off={!modal} />
        {/* biome-ignore lint/a11y/noStaticElementInteractions: it always has a role, which one follows the mode */}
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-modal only as a dialog */}
        <div
          ref={panel}
          role={overlay ? "dialog" : "complementary"}
          aria-modal={overlay ? modal : undefined}
          aria-busy={busy || undefined}
          tabIndex={overlay ? -1 : undefined}
          className={cx("lu-drawer-panel", className)}
          {...dataPropsOf(props)}
          data-side={side}
          data-mode={mode}
          data-state={state}
          aria-hidden={state === "closing" || undefined}
          style={overlay ? { zIndex: overlaySurfaceZIndex(seq) } : undefined}
          onKeyDown={(event) => {
            if (modal) keepTabInside(event, panel.current);
          }}
          {...ariaOf(props)}
        >
          {props.children}
        </div>
      </div>
    </OverlayParent>
  );
  if (!portaled) return drawer;
  return typeof document === "undefined" ? null : createPortal(drawer, document.body);
}

/** The overlay stack hands focus back for an overlay. An inline drawer is not in it, and does it by itself. */
function useInlineFocusReturn(inline: boolean, open: boolean, giveBack: () => void): void {
  const was = useRef(false);
  const latest = useRef(giveBack);
  latest.current = giveBack;
  useIsoLayoutEffect(() => {
    const closed = was.current && !open;
    was.current = inline;
    if (closed) latest.current();
  }, [inline, open]);
  useIsoLayoutEffect(
    () => () => {
      if (was.current) latest.current();
    },
    [],
  );
}
