"use client";

import { type ReactNode, type RefObject, useId, useRef } from "react";
import { useIsoLayoutEffect } from "../internal/presence.ts";
import { keepTabInside, useFocusOnOpen } from "./overlay.ts";
import { ariaOf, type ControlAriaProps, cx } from "./parts.tsx";
import { usePopupLayer } from "./popup.tsx";
import type { PopupAlign, PopupRect, PopupSide } from "./popup-model.ts";

export interface PopoverProps extends ControlAriaProps {
  open: boolean;
  onClose: () => void;
  /** What it hangs from. See `UsePopupOptions` for this and the other options the two share. */
  anchorRef?: RefObject<HTMLElement | null>;
  getAnchorElement?: () => HTMLElement | null;
  getAnchorRect?: () => PopupRect | null;
  align?: PopupAlign;
  preferSide?: PopupSide;
  offset?: number | { readonly x?: number; readonly y?: number };
  minWidth?: number;
  matchWidth?: boolean;
  closeOnTab?: boolean;
  /** Closes it once its anchor has left the page or scrolled out of sight. Default: true. */
  closeOnAnchorLost?: boolean;
  outsideIgnore?: (target: Node) => boolean;
  openGraceMs?: number;
  /** Keeps Tab, and the focus, inside while it is open. Default: false. */
  trapFocus?: boolean;
  /**
   * Moves focus in when it opens: to the element of a ref, else to the first control, else to the popover itself.
   * Default: true for a dialog, false for the other roles.
   */
  autoFocus?: boolean | RefObject<HTMLElement | null>;
  /** A new value, for new content or another anchor, places it and moves focus in again. */
  focusKey?: string | number;
  focusReturnRef?: RefObject<HTMLElement | null>;
  restoreFocus?: boolean;
  /** Default: "dialog". A dialog needs a name: `aria-label` or `aria-labelledby`. */
  role?: "dialog" | "menu" | "listbox" | "region";
  className?: string;
  children: ReactNode;
}

/** A panel that hangs from an anchor, for anything richer than a tooltip: links, buttons, a small form. */
export function Popover(props: PopoverProps): ReactNode {
  const { open, autoFocus, children, className, focusKey, role = "dialog", trapFocus = false } = props;
  const id = useId();
  const surface = useRef<HTMLDivElement | null>(null);
  const popup = usePopupLayer(
    {
      open,
      onClose: props.onClose,
      anchorRef: props.anchorRef,
      getAnchorElement: props.getAnchorElement,
      getAnchorRect: props.getAnchorRect,
      popupRef: surface,
      align: props.align,
      preferSide: props.preferSide,
      offset: props.offset,
      minWidth: props.minWidth,
      matchWidth: props.matchWidth,
      closeOnTab: props.closeOnTab,
      closeOnAnchorLost: props.closeOnAnchorLost ?? true,
      outsideIgnore: props.outsideIgnore,
      openGraceMs: props.openGraceMs,
      focusReturnRef: props.focusReturnRef,
      restoreFocus: props.restoreFocus,
    },
    trapFocus,
  );

  const { reposition } = popup;
  useIsoLayoutEffect(() => {
    void focusKey;
    reposition();
  }, [focusKey, reposition]);

  useFocusOnOpen({
    id: popup.id,
    // Hidden until it has been placed, and nothing hidden takes focus.
    active: open && popup.placed,
    onOpen: (autoFocus ?? role === "dialog") !== false,
    focusKey,
    surfaceRef: surface,
    preferred: () => (typeof autoFocus === "object" ? autoFocus.current : null),
  });

  return popup.portal(
    // biome-ignore lint/a11y/noStaticElementInteractions: it always has a role, which one is a prop
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-modal only as a dialog
    <div
      ref={surface}
      id={id}
      role={role}
      aria-modal={role === "dialog" ? false : undefined}
      tabIndex={-1}
      className={cx("lu-pop lu-popover", className)}
      data-state={popup.state}
      data-side={popup.side}
      aria-hidden={popup.state === "closing" || undefined}
      style={popup.style}
      onKeyDown={trapFocus ? (event) => keepTabInside(event, surface.current) : undefined}
      {...ariaOf(props)}
    >
      {children}
    </div>,
  );
}
