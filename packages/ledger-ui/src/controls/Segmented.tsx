"use client";

import {
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactElement,
  type Ref,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ariaOf, type ControlAriaProps, type ControlSize, cx, stateAttributes } from "./parts.tsx";

export interface SegmentedOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
  readonly title?: string;
  /** The option's name when the label alone is too short to say it. */
  readonly "aria-label"?: string;
  /** More attributes for the option's button: `data-*` hooks, a class, handlers. The kit's own props win. */
  readonly optionProps?: Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "type" | "role" | "aria-checked" | "disabled" | "tabIndex" | "onClick" | "children"
  > &
    Record<`data-${string}`, string | number | boolean | undefined>;
}

export interface SegmentedProps<T extends string = string> extends ControlAriaProps {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  size?: ControlSize;
  disabled?: boolean;
  dirty?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/**
 * The index a key moves to: arrows step to the next enabled option (wrapping), Home and End go to the first and last
 * enabled one. Any other key, or no enabled option, keeps `currentIdx`. At most one pass over the options.
 */
export function nextSegmentedIndex<T extends string>(
  options: readonly SegmentedOption<T>[],
  currentIdx: number,
  key: string,
): number {
  const n = options.length;
  if (n === 0) return currentIdx;
  const enabled = (i: number): boolean => options[i] !== undefined && !options[i]!.disabled;
  if (key === "Home" || key === "End") {
    for (let k = 0; k < n; k++) {
      const i = key === "Home" ? k : n - 1 - k;
      if (enabled(i)) return i;
    }
    return currentIdx;
  }
  const step = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  if (step === 0) return currentIdx;
  const start = currentIdx >= 0 && currentIdx < n ? currentIdx : step === 1 ? -1 : n;
  for (let k = 1; k <= n; k++) {
    const i = (((start + step * k) % n) + n) % n;
    if (enabled(i)) return i;
  }
  return currentIdx;
}

interface Thumb {
  readonly x: number;
  readonly width: number;
}

/**
 * A radio group drawn as one strip. The chosen option's label turns bold over an invisible bold copy of itself, so no
 * width changes; one thumb slides behind the options (not on the first paint).
 */
export function Segmented<T extends string = string>(props: SegmentedProps<T>): ReactElement {
  const { value, options, onChange, size = "md", disabled, dirty, invalid, id, className, ref } = props;
  const root = useRef<HTMLDivElement | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [thumb, setThumb] = useState<Thumb | null>(null);
  const [instant, setInstant] = useState(true);
  const selected = options.findIndex((option) => option.value === value);

  const setRef = (el: HTMLDivElement | null): void => {
    root.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  };

  const measure = useCallback(() => {
    const button = selected >= 0 ? buttons.current[selected] : null;
    if (!button) {
      setThumb(null);
      return;
    }
    const rootEl = root.current;
    if (!rootEl) return;
    // Subpixel geometry from the rects, relative to the root's padding box: offsetLeft/offsetWidth round to integers.
    const rootRect = rootEl.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    const border = Number.parseFloat(getComputedStyle(rootEl).borderLeftWidth) || rootEl.clientLeft || 0;
    // An ancestor's transform (a popup scaling in) scales both rects the same: divide it out.
    const scale = rootEl.offsetWidth > 0 && rootRect.width > 0 ? rootRect.width / rootEl.offsetWidth : 1;
    const next = { x: (rect.left - rootRect.left) / scale - border, width: rect.width / scale };
    setThumb((prev) =>
      prev && Math.abs(prev.x - next.x) < 0.01 && Math.abs(prev.width - next.width) < 0.01 ? prev : next,
    );
  }, [selected]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: new options or a new size move the buttons; re-measure
  useLayoutEffect(() => {
    measure();
  }, [measure, options, size]);

  useLayoutEffect(() => {
    // The first placement is instant; after one frame the thumb slides.
    const frame = requestAnimationFrame(() => setInstant(false));
    const el = root.current;
    const observer = typeof ResizeObserver === "function" && el ? new ResizeObserver(() => measure()) : null;
    if (el) observer?.observe(el);
    for (const button of buttons.current) if (button) observer?.observe(button);
    let alive = true;
    if (typeof document !== "undefined" && document.fonts) {
      void document.fonts.ready.then(() => {
        if (alive) measure();
      });
    }
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [measure]);

  // The tab stop: the chosen option, unless it is disabled (a disabled button takes no focus), then the first enabled.
  const focusIndex = selected >= 0 && !options[selected]?.disabled ? selected : nextSegmentedIndex(options, -1, "Home");

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled) return;
    const from = selected >= 0 ? selected : focusIndex;
    const next = nextSegmentedIndex(options, from, event.key);
    if (next === from || !options[next]) return;
    event.preventDefault();
    onChange(options[next]!.value);
    buttons.current[next]?.focus();
  };

  return (
    <div
      ref={setRef}
      id={id}
      role="radiogroup"
      className={cx("lu-seg", className)}
      aria-disabled={disabled || undefined}
      aria-invalid={invalid || undefined}
      onKeyDown={onKeyDown}
      {...ariaOf(props)}
      {...stateAttributes({ disabled, dirty, invalid, size })}
    >
      <span
        className="lu-seg-thumb"
        aria-hidden="true"
        data-instant={instant ? "" : undefined}
        data-hidden={thumb ? undefined : ""}
        style={thumb ? { transform: `translate3d(${thumb.x}px, 0, 0)`, width: thumb.width } : undefined}
      />
      {options.map((option, index) => {
        const on = index === selected;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a button styled as a segment; a native radio cannot hold the bold spacer
          <button
            {...option.optionProps}
            key={option.value}
            ref={(el) => {
              buttons.current[index] = el;
            }}
            type="button"
            role="radio"
            className={cx("lu-seg-opt", option.optionProps?.className)}
            aria-label={option["aria-label"] ?? option.optionProps?.["aria-label"]}
            aria-checked={on}
            data-state={on ? "on" : "off"}
            title={option.title ?? option.optionProps?.title}
            disabled={disabled || option.disabled}
            tabIndex={index === focusIndex ? 0 : -1}
            onClick={() => {
              if (!on) onChange(option.value);
            }}
          >
            <span className="lu-seg-txt">{option.label}</span>
            <span className="lu-seg-spacer" aria-hidden="true">
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
