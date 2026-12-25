"use client";

import { type ReactElement, type ReactNode, type Ref, useId, useRef, useState } from "react";
import { LOOK_IDS, type LookId, THEME_IDS, type ThemeId } from "../foundations/look.ts";
import { useOptionalLook } from "../foundations/react.tsx";
import type { LookStore } from "../foundations/store.ts";
import { keepTabInside } from "./overlay.ts";
import { ariaOf, ChevronIcon, type ControlAriaProps, cx, PaletteIcon } from "./parts.tsx";
import { usePopup } from "./popup.tsx";
import type { PopupAlign } from "./popup-model.ts";
import { Segmented } from "./Segmented.tsx";
import { Select } from "./Select.tsx";

export interface LookMenuProps extends ControlAriaProps {
  /** The store to read and change. Default: the nearest `LookProvider`'s, unless `look` and `setLook` are given. */
  store?: LookStore;
  look?: LookId;
  theme?: ThemeId;
  setLook?: (look: LookId) => void;
  setTheme?: (theme: ThemeId) => void;
  lookLabels?: Partial<Record<LookId, string>>;
  themeLabels?: Partial<Record<ThemeId, string>>;
  /** Controlled open state; leave both out to let the menu keep its own. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  align?: PopupAlign;
  /** "full" shows the look's name; "icon" is a square button with a palette icon. Default: "full". */
  trigger?: "full" | "icon";
  /** The trigger's native tooltip. */
  title?: string;
  /** An app's own settings, under the theme switch. Its controls are part of the dialog's Tab cycle. */
  footer?: ReactNode;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
  /** See `UsePopupOptions.portalContainer`. */
  portalContainer?: HTMLElement | ((anchor: HTMLElement) => HTMLElement | null) | null;
}

const DEFAULT_LOOK_LABELS: Readonly<Record<LookId, string>> = {
  "s2-paper": "Warm paper",
  "s2-cool": "Cool hairline",
  "s2-ink": "Black ink",
  "s2-air": "Soft air",
  "s2-ice": "Ice",
};
const DEFAULT_THEME_LABELS: Readonly<Record<ThemeId, string>> = { light: "Light", dark: "Dim" };

/**
 * A button showing the current look that opens a small dialog: a Select for the look and a Segmented Light | Dim
 * switch. The Select's list is a child popup: Escape closes it first, then the menu.
 */
export function LookMenu(props: LookMenuProps): ReactElement {
  const { align = "right", className, footer, ref, portalContainer, trigger = "full" } = props;
  const fromStore = useOptionalLook(props.store);
  const look = props.look ?? fromStore?.look ?? "s2-paper";
  const theme = props.theme ?? fromStore?.theme ?? "light";
  const setLook = props.setLook ?? fromStore?.setLook;
  const setTheme = props.setTheme ?? fromStore?.setTheme;
  const storeLook = (id: LookId): string | undefined => fromStore?.looks.find((meta) => meta.id === id)?.label;
  const storeTheme = (id: ThemeId): string | undefined => fromStore?.themes.find((meta) => meta.id === id)?.label;
  const lookLabel = (id: LookId): string => props.lookLabels?.[id] ?? storeLook(id) ?? DEFAULT_LOOK_LABELS[id];
  const themeLabel = (id: ThemeId): string => props.themeLabels?.[id] ?? storeTheme(id) ?? DEFAULT_THEME_LABELS[id];

  const [ownOpen, setOwnOpen] = useState(false);
  const open = props.open ?? ownOpen;
  const setOpen = (next: boolean): void => {
    if (props.open === undefined) setOwnOpen(next);
    props.onOpenChange?.(next);
  };

  const id = useId();
  const button = useRef<HTMLButtonElement | null>(null);
  const dialog = useRef<HTMLDivElement | null>(null);
  const popup = usePopup({
    open,
    onClose: () => setOpen(false),
    anchorRef: button,
    popupRef: dialog,
    align,
    portalContainer,
  });

  const setRef = (el: HTMLButtonElement | null): void => {
    button.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  };

  return (
    <>
      <button
        ref={setRef}
        type="button"
        className={cx("lu-look-btn", className)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popup.mounted ? id : undefined}
        data-state={open ? "open" : "closed"}
        data-trigger={trigger === "icon" ? "icon" : undefined}
        title={props.title}
        onClick={() => setOpen(!open)}
        {...ariaOf(props)}
        aria-label={
          props["aria-label"] ??
          (props["aria-labelledby"] ? undefined : `Look: ${lookLabel(look)}, ${themeLabel(theme)}`)
        }
      >
        {trigger === "icon" ? (
          <PaletteIcon />
        ) : (
          <>
            <span className="lu-look-swatch" aria-hidden="true" />
            <span className="lu-look-name">
              <span className="lu-look-text">{lookLabel(look)}</span>
              {LOOK_IDS.map((id) => (
                <span key={id} className="lu-look-reserve" aria-hidden="true">
                  {lookLabel(id)}
                </span>
              ))}
            </span>
            <span className="lu-look-chev" aria-hidden="true">
              <ChevronIcon />
            </span>
          </>
        )}
      </button>
      {popup.portal(
        <div
          ref={dialog}
          id={id}
          role="dialog"
          aria-modal="false"
          aria-label="Look and theme"
          className="lu-pop lu-look-pop"
          data-state={popup.state}
          data-side={popup.side}
          aria-hidden={popup.state === "closing" || undefined}
          style={popup.style}
          onKeyDown={(event) => keepTabInside(event, dialog.current)}
        >
          <span className="lu-lbl" id={`${id}-look`}>
            Look
          </span>
          <Select<LookId>
            aria-labelledby={`${id}-look`}
            size="sm"
            value={look}
            options={LOOK_IDS.map((value) => ({ value, label: lookLabel(value) }))}
            onChange={(value) => setLook?.(value)}
            disabled={!setLook}
            portalContainer={portalContainer}
          />
          <span className="lu-lbl" id={`${id}-theme`}>
            Theme
          </span>
          <Segmented<ThemeId>
            aria-labelledby={`${id}-theme`}
            size="sm"
            value={theme}
            options={THEME_IDS.map((value) => ({ value, label: themeLabel(value) }))}
            onChange={(value) => setTheme?.(value)}
            disabled={!setTheme}
          />
          {footer === undefined || footer === null || typeof footer === "boolean" || footer === "" ? null : (
            <div className="lu-look-footer">{footer}</div>
          )}
        </div>,
      )}
    </>
  );
}
