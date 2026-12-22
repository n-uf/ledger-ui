"use client";

import { type ReactElement, type ReactNode, type Ref, useEffect, useRef } from "react";
import { ariaOf, type ControlAriaProps, cx, stateAttributes } from "./parts.tsx";

export interface CheckboxProps extends ControlAriaProps {
  checked: boolean;
  /** Shows a dash; a click still reports `!checked`. */
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  title?: string;
  disabled?: boolean;
  dirty?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  ref?: Ref<HTMLInputElement>;
}

/** A native checkbox in a fixed 15×15 box: one border width in every state, the tick drawn in, not swapped. */
export function Checkbox(props: CheckboxProps): ReactElement {
  const {
    checked,
    indeterminate = false,
    onChange,
    label,
    title,
    disabled,
    dirty,
    invalid,
    id,
    className,
    ref,
  } = props;
  const inner = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (inner.current) inner.current.indeterminate = indeterminate;
  }, [indeterminate]);

  const setRef = (el: HTMLInputElement | null): void => {
    inner.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  };

  const state = indeterminate ? "indeterminate" : checked ? "checked" : "unchecked";
  return (
    <label
      className={cx("lu-cb", className)}
      title={title}
      data-state={state}
      {...stateAttributes({ disabled, dirty, invalid })}
    >
      <span className="lu-cb-control">
        <input
          ref={setRef}
          id={id}
          type="checkbox"
          className="lu-cb-input"
          checked={checked}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-checked={indeterminate ? "mixed" : undefined}
          onChange={(event) => onChange(event.currentTarget.checked)}
          {...ariaOf(props)}
        />
        <span className="lu-cb-box" aria-hidden="true">
          <svg className="lu-cb-tick" viewBox="0 0 12 12" focusable="false" aria-hidden="true">
            <path className="lu-cb-check" d="M2.2 6.4 4.8 8.9 9.8 3.4" />
            <path className="lu-cb-dash" d="M2.5 6h7" />
          </svg>
        </span>
      </span>
      {label === undefined ? null : <span className="lu-cb-label">{label}</span>}
    </label>
  );
}
