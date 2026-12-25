"use client";

import type { ReactElement, ReactNode, Ref } from "react";
import { type UseCopyFlashOptions, useCopyFlash } from "./copy.ts";
import { ariaOf, type ControlAriaProps, type ControlSize, cx, dataPropsOf } from "./parts.tsx";

export interface FlashLabelProps {
  readonly label: ReactNode;
  readonly copied: boolean;
  /** Default: "✓ Copied". */
  readonly copiedLabel?: ReactNode;
  /** Where the shorter of the two stands in the width of the longer. Default: "center". */
  readonly align?: "center" | "start" | "end";
  readonly className?: string;
}

/**
 * Two labels in one place, as wide as the wider, so showing the other one moves nothing. Screen readers keep reading
 * `label`: that something was copied is announced, not found in a name that changes back.
 */
export function FlashLabel(props: FlashLabelProps): ReactElement {
  const { label, copied, copiedLabel = "✓ Copied", align = "center", className } = props;
  return (
    <span className={cx("lu-flash", className)} data-copied={copied ? "" : undefined} data-align={align}>
      <span className="lu-flash-label">{label}</span>
      <span className="lu-flash-copied" aria-hidden="true">
        {copiedLabel}
      </span>
    </span>
  );
}

export interface CopyButtonProps extends ControlAriaProps {
  /** For the button. What the kit sets itself (`data-size`, `data-copied`) wins. */
  readonly [key: `data-${string}`]: string | number | boolean | undefined;
  /** What to copy. A function is called on the click, for text that is costly or changes. */
  readonly text: string | (() => string);
  /** Default: "Copy". */
  readonly label?: ReactNode;
  /** Default: "✓ Copied". */
  readonly copiedLabel?: ReactNode;
  /** What screen readers hear once it is copied. Default: "Copied to clipboard". */
  readonly announcement?: string;
  readonly size?: ControlSize;
  readonly disabled?: boolean;
  /** How long `copiedLabel` shows. Default: 1500. */
  readonly durationMs?: number;
  readonly writeText?: UseCopyFlashOptions["writeText"];
  /** Called after each try, with whether it worked. Show a failure yourself: the button then says nothing. */
  readonly onCopy?: (ok: boolean) => void;
  /** Before the label. For a button that is only an icon, give it as `label` and set `aria-label`. */
  readonly icon?: ReactNode;
  readonly className?: string;
  readonly ref?: Ref<HTMLButtonElement>;
}

/** A button that copies `text` and says so in its own place. */
export function CopyButton(props: CopyButtonProps): ReactElement {
  const { text, label = "Copy", icon, onCopy, size = "md" } = props;
  const { copied, copy } = useCopyFlash({ durationMs: props.durationMs, writeText: props.writeText });
  return (
    <button
      ref={props.ref}
      type="button"
      className={cx("lu-btn lu-copy", props.className)}
      {...dataPropsOf(props)}
      data-size={size}
      data-copied={copied ? "" : undefined}
      disabled={props.disabled}
      onClick={async () => {
        const ok = await copy(typeof text === "function" ? text() : text, props.announcement);
        onCopy?.(ok);
      }}
      {...ariaOf(props)}
    >
      {icon ? (
        <span className="lu-copy-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <FlashLabel label={label} copied={copied} copiedLabel={props.copiedLabel} />
    </button>
  );
}
