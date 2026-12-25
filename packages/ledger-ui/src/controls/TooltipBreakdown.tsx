"use client";

import { type CSSProperties, isValidElement, type ReactElement, type ReactNode } from "react";
import { cx } from "./parts.tsx";

/** A CSS color or background, a background with its own frame, or an element of your own. */
export type TooltipSwatch = string | { readonly background: string; readonly borderColor?: string } | ReactElement;

export type TooltipRowTone = "default" | "muted" | "accent" | "warn" | "danger";

export interface TooltipBreakdownRow {
  /** The row's React key. Default: its index. */
  readonly id?: string;
  readonly swatch?: TooltipSwatch;
  readonly label: ReactNode;
  /** The row's figure, right-aligned with tabular digits. */
  readonly value?: ReactNode;
  /** A quieter figure after it. */
  readonly detail?: ReactNode;
  readonly tone?: TooltipRowTone;
}

export interface TooltipBreakdownProps {
  readonly heading?: ReactNode;
  /** Muted, on the heading's line at the right: a count, a unit, "Estimated". */
  readonly meta?: ReactNode;
  readonly rows: readonly TooltipBreakdownRow[];
  readonly note?: ReactNode;
  readonly className?: string;
}

function has(node: ReactNode): boolean {
  return node !== null && node !== undefined && typeof node !== "boolean" && node !== "";
}

function Swatch({ swatch }: { swatch: TooltipSwatch }): ReactElement {
  if (isValidElement(swatch)) {
    return (
      <span className="lu-tip-mark" aria-hidden="true">
        {swatch}
      </span>
    );
  }
  const { background, borderColor } = typeof swatch === "string" ? { background: swatch } : swatch;
  const style: CSSProperties = borderColor
    ? { background, boxShadow: `inset 0 0 0 1px ${borderColor}` }
    : { background };
  return <span className="lu-tip-swatch" aria-hidden="true" style={style} />;
}

/** A tooltip's content as a small table: a heading, rows of swatch, label, value and detail, and a note. */
export function TooltipBreakdown(props: TooltipBreakdownProps): ReactElement {
  const { heading, meta, rows, note, className } = props;
  return (
    <div className={cx("lu-tip-breakdown", className)}>
      {has(heading) || has(meta) ? (
        <div className="lu-tip-head" data-divided={rows.length > 0 ? "" : undefined}>
          <span className="lu-tip-heading">{heading}</span>
          {has(meta) ? <span className="lu-tip-meta">{meta}</span> : null}
        </div>
      ) : null}
      {rows.length > 0 ? (
        <div className="lu-tip-grid">
          {rows.map((row, index) => (
            <div key={row.id ?? index} className={cx("lu-tip-row", `lu-tip-row-${row.tone ?? "default"}`)}>
              {row.swatch ? <Swatch swatch={row.swatch} /> : null}
              {/* The spaces are for textContent and a copied row: a grid draws nothing for them. */}
              <span className="lu-tip-label">{row.label}</span>
              {has(row.value) ? (
                <>
                  {" "}
                  <span className="lu-tip-value">{row.value}</span>
                </>
              ) : null}
              {has(row.detail) ? (
                <>
                  {" "}
                  <span className="lu-tip-detail">{row.detail}</span>
                </>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {has(note) ? <div className="lu-tip-note">{note}</div> : null}
    </div>
  );
}
