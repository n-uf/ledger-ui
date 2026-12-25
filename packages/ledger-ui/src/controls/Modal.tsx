"use client";

import { type ReactNode, type RefObject, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { usePresence } from "../internal/presence.ts";
import {
  keepTabInside,
  OverlayParent,
  scopeAttributesFor,
  useFocusOnOpen,
  useOpener,
  useOverlay,
  useScopeMirror,
} from "./overlay.ts";
import { overlaySurfaceZIndex } from "./overlay-stack.ts";
import { ariaOf, type ControlAriaProps, cx, dataPropsOf } from "./parts.tsx";
import { Scrim } from "./Scrim.tsx";

/** 360, 480, 640 and 880px wide, or as large as the window; always 16px inside it. */
export type ModalSize = "sm" | "md" | "lg" | "xl" | "full";

/** A dialog needs a name: `aria-label` or `aria-labelledby`. */
export interface ModalProps extends ControlAriaProps {
  /** For the dialog's element. What the kit sets itself (`data-state`, `data-size`) wins. */
  readonly [key: `data-${string}`]: string | number | boolean | undefined;
  open: boolean;
  onClose: () => void;
  /** Something is running: Escape and a press on the backdrop do nothing until it is done. The app may still close it. */
  busy?: boolean;
  /** Default: true. */
  closeOnEscape?: boolean;
  /** Default: true. */
  closeOnBackdrop?: boolean;
  /** Where focus goes when it opens. Default: the first control, else the dialog itself. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** A new value moves focus in again: for a dialog whose next step takes the focused button away. */
  focusKey?: string | number;
  /** Where focus goes when it closes. Default: what had it when the dialog opened. */
  focusReturnRef?: RefObject<HTMLElement | null>;
  /** Default: true. */
  restoreFocus?: boolean;
  /** Default: "md". */
  size?: ModalSize;
  /** An element whose `[data-ledger-scope]` look the dialog takes. Default: what it opened from. */
  scopeRef?: RefObject<HTMLElement | null>;
  className?: string;
  children: ReactNode;
}

/**
 * A dialog over the whole page, which does not scroll while it is open. Render it with `open` rather than only while it
 * is open, so that it can fade out.
 */
export function Modal(props: ModalProps): ReactNode {
  const { open, onClose, busy = false, className, focusReturnRef, initialFocusRef, scopeRef, size = "md" } = props;
  const id = useId();
  const layer = useRef<HTMLDivElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const opener = useOpener(open);
  const scopeAnchor = (): HTMLElement | null => scopeRef?.current ?? opener();
  const { mounted, state } = usePresence({ open, ref: panel });
  useScopeMirror(scopeAnchor, layer);
  const seq = useOverlay({
    id,
    open,
    mounted,
    onClose,
    surfaceRef: panel,
    anchor: opener,
    focusReturn: () => focusReturnRef?.current ?? null,
    restoreFocus: props.restoreFocus,
    modal: true,
    busy,
    closeOnEscape: props.closeOnEscape,
    // Its scrim hears the press.
    closeOnOutside: false,
    trapFocus: true,
  });
  useFocusOnOpen({
    id,
    active: open && mounted,
    onOpen: true,
    focusKey: props.focusKey,
    surfaceRef: panel,
    preferred: () => initialFocusRef?.current ?? null,
  });

  if (!mounted || typeof document === "undefined") return null;
  return createPortal(
    <OverlayParent value={id}>
      <div
        ref={layer}
        className="lu-overlay"
        data-lu-overlay={id}
        {...scopeAttributesFor(scopeAnchor(), document.body)}
      >
        <Scrim id={id} seq={seq} state={state} closes={(props.closeOnBackdrop ?? true) && !busy} />
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-busy={busy || undefined}
          tabIndex={-1}
          className={cx("lu-modal-panel", className)}
          {...dataPropsOf(props)}
          data-size={size}
          data-state={state}
          aria-hidden={state === "closing" || undefined}
          style={{ zIndex: overlaySurfaceZIndex(seq) }}
          onKeyDown={(event) => keepTabInside(event, panel.current)}
          {...ariaOf(props)}
        >
          {props.children}
        </div>
      </div>
    </OverlayParent>,
    document.body,
  );
}
