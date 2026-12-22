"use client";

import { type KeyboardEvent, type ReactElement, type Ref, useId, useLayoutEffect, useRef, useState } from "react";
import {
  ariaOf,
  CheckIcon,
  ChevronIcon,
  type ControlAriaProps,
  type ControlSize,
  cx,
  stateAttributes,
} from "./parts.tsx";
import { usePopup } from "./popup.tsx";
import type { PopupAlign } from "./popup-model.ts";

export interface SelectOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  /** Quiet text at the option's right edge, in the list only. */
  readonly note?: string;
  readonly disabled?: boolean;
}

export interface SelectProps<T extends string = string> extends ControlAriaProps {
  value: T | "";
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  size?: ControlSize;
  align?: PopupAlign;
  /**
   * Reserves the widest option's width, so choosing another option moves nothing beside the trigger. Default: true for
   * 50 options or fewer. A consumer `width` or `max-width` still applies; the label then truncates.
   */
  stableWidth?: boolean;
  disabled?: boolean;
  dirty?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
  /** See `UsePopupOptions.portalContainer`. */
  portalContainer?: HTMLElement | ((anchor: HTMLElement) => HTMLElement | null) | null;
}

/**
 * The next enabled index from `fromIdx` in direction `delta`, without wrapping; `fromIdx` outside the list starts
 * before the first (delta 1) or after the last (delta -1). When there is none, `fromIdx` if it is an enabled index,
 * else -1. Never a disabled index.
 */
export function nextEnabledOptionIndex<T extends string>(
  options: readonly SelectOption<T>[],
  fromIdx: number,
  delta: 1 | -1,
): number {
  const n = options.length;
  const inRange = Number.isInteger(fromIdx) && fromIdx >= 0 && fromIdx < n;
  let i = inRange ? fromIdx : delta === 1 ? -1 : n;
  for (let step = 0; step < n; step++) {
    i += delta;
    if (i < 0 || i >= n) break;
    if (!options[i]!.disabled) return i;
  }
  return inRange && !options[fromIdx]!.disabled ? fromIdx : -1;
}

/** The first enabled option whose label starts with `query` (case and outer spaces ignored); -1 when none. */
export function findTypeaheadOptionIndex<T extends string>(options: readonly SelectOption<T>[], query: string): number {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return -1;
  return options.findIndex((option) => !option.disabled && option.label.toLocaleLowerCase().startsWith(q));
}

const TYPEAHEAD_RESET_MS = 600;

/**
 * A button that opens a listbox. Focus stays on the button (`aria-activedescendant`), so Tab moves on as usual.
 */
export function Select<T extends string = string>(props: SelectProps<T>): ReactElement {
  const {
    value,
    options,
    onChange,
    placeholder = "Select…",
    size = "md",
    align = "left",
    disabled,
    dirty,
    invalid,
    id,
    className,
    ref,
    portalContainer,
  } = props;
  const stableWidth = props.stableWidth ?? options.length <= 50;
  const listId = useId();
  const optionId = (index: number): string => `${listId}-o${index}`;
  const trigger = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = useRef({ text: "", at: 0 });
  const selectedIdx = options.findIndex((option) => option.value === value);
  const selected = selectedIdx >= 0 ? options[selectedIdx] : undefined;

  const popup = usePopup({
    open,
    onClose: () => setOpen(false),
    anchorRef: trigger,
    popupRef: list,
    align,
    matchWidth: true,
    closeOnTab: true,
    portalContainer,
  });

  const setRef = (el: HTMLButtonElement | null): void => {
    trigger.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  };

  const openAt = (index: number): void => {
    setActive(index >= 0 ? index : nextEnabledOptionIndex(options, -1, 1));
    setOpen(true);
  };

  const choose = (index: number): void => {
    const option = options[index];
    if (!option || option.disabled) return;
    setOpen(false);
    if (option.value !== value) onChange(option.value);
  };

  // Keep the active option in view.
  useLayoutEffect(() => {
    if (!open || active < 0 || !list.current) return;
    const el = list.current.querySelector<HTMLElement>(`[data-index="${active}"]`);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  const typeahead = (char: string): number => {
    const now = Date.now();
    const text = now - typed.current.at > TYPEAHEAD_RESET_MS ? char : typed.current.text + char;
    typed.current = { text, at: now };
    const found = findTypeaheadOptionIndex(options, text);
    return found >= 0 ? found : findTypeaheadOptionIndex(options, char);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (disabled) return;
    const key = event.key;
    if (!open) {
      if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
        event.preventDefault();
        openAt(selectedIdx >= 0 && !options[selectedIdx]?.disabled ? selectedIdx : -1);
        return;
      }
      if (key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const found = typeahead(key);
        if (found >= 0) {
          event.preventDefault();
          choose(found);
        }
      }
      return;
    }
    if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      setActive((current) => nextEnabledOptionIndex(options, current, key === "ArrowDown" ? 1 : -1));
    } else if (key === "Home" || key === "End") {
      event.preventDefault();
      setActive(nextEnabledOptionIndex(options, -1, key === "Home" ? 1 : -1));
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (key === " " && typed.current.text && Date.now() - typed.current.at < TYPEAHEAD_RESET_MS) {
        const found = typeahead(" ");
        if (found >= 0) setActive(found);
        return;
      }
      choose(active);
    } else if (key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const found = typeahead(key);
      if (found >= 0) setActive(found);
    }
  };

  const shown = popup.mounted;
  return (
    <>
      <button
        ref={setRef}
        id={id}
        type="button"
        role="combobox"
        className={cx("lu-sel", className)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={shown ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-invalid={invalid || undefined}
        data-state={open ? "open" : "closed"}
        data-value={value}
        disabled={disabled}
        onClick={() =>
          open ? setOpen(false) : openAt(selectedIdx >= 0 && !options[selectedIdx]?.disabled ? selectedIdx : -1)
        }
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          if (open && !list.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
        }}
        {...ariaOf(props)}
        {...stateAttributes({ disabled, dirty, invalid, size })}
      >
        <span className="lu-sel-value">
          <span className="lu-sel-text" data-placeholder={selected ? undefined : ""}>
            {selected ? selected.label : placeholder}
          </span>
          {stableWidth
            ? [placeholder, ...options.map((option) => option.label)].map((label, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed, render-only width reserve
                <span key={index} className="lu-sel-reserve" aria-hidden="true">
                  {label}
                </span>
              ))
            : null}
        </span>
        <span className="lu-sel-chev" aria-hidden="true">
          <ChevronIcon />
        </span>
      </button>
      {popup.portal(
        <div
          ref={list}
          id={listId}
          role="listbox"
          tabIndex={-1}
          className="lu-pop lu-sel-pop"
          data-state={popup.state}
          data-side={popup.side}
          data-size={size}
          aria-hidden={popup.state === "closing" || undefined}
          aria-labelledby={props["aria-labelledby"]}
          aria-label={props["aria-labelledby"] ? undefined : props["aria-label"]}
          style={popup.style}
          // Keep focus on the trigger.
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map((option, index) => (
            // biome-ignore lint/a11y/useFocusableInteractive: focus stays on the trigger (aria-activedescendant)
            // biome-ignore lint/a11y/useKeyWithClickEvents: the trigger handles the keys for every option
            <div
              key={option.value}
              id={optionId(index)}
              role="option"
              className="lu-sel-opt"
              data-index={index}
              data-active={index === active ? "" : undefined}
              aria-selected={index === selectedIdx}
              aria-disabled={option.disabled || undefined}
              onPointerMove={() => {
                if (!option.disabled && index !== active) setActive(index);
              }}
              onClick={() => choose(index)}
            >
              <span className="lu-sel-check" aria-hidden="true">
                <CheckIcon />
              </span>
              <span>{option.label}</span>
              {option.note ? <span className="lu-sel-note">{option.note}</span> : null}
            </div>
          ))}
        </div>,
      )}
    </>
  );
}
