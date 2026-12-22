"use client";

import { type MultiSelectionAction, TilingPaneAction } from "@n-uf/hypr-tiling";
import type { ComponentPropsWithoutRef, ReactElement } from "react";
import { cx } from "../../controls/parts.tsx";
import { collapseControl, groupActionControl } from "./controls.ts";

// ---------- icons ----------

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** The two stacked tabs of a group: the one behind, and the one in front. */
const TAB_BACK = "M8 8V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2";
const TAB_FRONT = "M4 10a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z";

export type PaneActionIconKind = "collapse" | "expand" | "maximize" | "restore" | "group";

const PATHS: Readonly<Record<PaneActionIconKind, string>> = {
  collapse: "m18 15-6-6-6 6",
  expand: "m6 9 6 6 6-6",
  maximize: "M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3",
  restore: "M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3",
  group: `${TAB_BACK}${TAB_FRONT}`,
};

export function PaneActionIcon(props: { kind: PaneActionIconKind; className?: string }): ReactElement {
  return (
    <svg className={props.className} viewBox="0 0 24 24" width={12} height={12} aria-hidden="true" {...STROKE}>
      <path d={PATHS[props.kind]} />
    </svg>
  );
}

/** The group icon with a plus on its front tab; picked, that tab is filled and the plus is cut out of it. */
export function PickPaneIcon(props: { picked?: boolean; className?: string }): ReactElement {
  const { picked = false, className } = props;
  return (
    <svg className={className} viewBox="0 0 24 24" width={12} height={12} aria-hidden="true" {...STROKE}>
      <path d={TAB_BACK} />
      <path d={TAB_FRONT} fill={picked ? "currentColor" : "none"} />
      <path d="M10 11.5v5M7.5 14h5" stroke={picked ? "var(--tint)" : "currentColor"} />
    </svg>
  );
}

const DOTS = [5, 12, 19].flatMap((cx) => [9, 15].map((cy) => ({ cx, cy })));

/**
 * The grip of a pane without a title bar. It only draws: put it inside the renderer's `TilingDragHandle`, which takes the
 * press and the name (`aria-label`).
 */
export function PaneGrip(props: { className?: string; title?: string }): ReactElement {
  return (
    <span className={cx("lu-t-grip", props.className)} title={props.title}>
      <svg viewBox="0 0 24 24" width={14} height={14} aria-hidden="true" fill="currentColor">
        {DOTS.map((dot) => (
          <circle key={`${dot.cx},${dot.cy}`} {...dot} r={1.4} />
        ))}
      </svg>
    </span>
  );
}

// ---------- buttons ----------

export interface PaneButtonsProps {
  /** The pane's title, for the buttons' names. */
  readonly title: string;
  readonly collapsed: boolean;
  /** Whether there is a collapse button at all. Default: true. */
  readonly canCollapse?: boolean;
  /** The renderer's `canToggleCollapse`: false marks the button of a collapsed pane off, still pressable. Default: true. */
  readonly canExpand?: boolean;
  readonly maximized: boolean;
  readonly picked?: boolean;
  /** The pane is a member of a tab group: picking it picks the group, and the pick button says so. */
  readonly grouped?: boolean;
  /** The renderer's `multiSelectionAction`. The group button shows while the pane is picked and this is not null. */
  readonly groupAction?: MultiSelectionAction | null;
  /** The key the group button's title names. Default: `"Alt+G"`; null for none. */
  readonly groupShortcut?: string | null;
  /** The app's own class prefix: each `lu-t-btn` also has `<prefix>-btn`. */
  readonly prefix?: string;
  /** More props for the collapse button, e.g. an app's `data-` hook. Its state, name and press stay the kit's. */
  readonly collapseButtonProps?: ComponentPropsWithoutRef<"button"> & {
    readonly [hook: `data-${string}`]: string | number | boolean | undefined;
  };
  /** Pass it straight to the renderer, also when the pane cannot open: the renderer then says what is short. */
  readonly onToggleCollapse: () => void;
  readonly onToggleMaximize: () => void;
  /** Without it there is no pick button. */
  readonly onTogglePick?: () => void;
  readonly onGroup?: () => void;
}

/** The title-bar buttons of one pane: group, pick, collapse and maximize. */
export function PaneButtons(props: PaneButtonsProps): ReactElement {
  const { title, collapsed, maximized, picked = false, grouped = false, prefix, onGroup, onTogglePick } = props;
  const own = (...names: string[]): string =>
    cx(...names.map((name) => `lu-t-${name}`), ...(prefix ? names.map((name) => `${prefix}-${name}`) : []));
  const group = picked && onGroup ? groupActionControl(props.groupAction ?? null, props.groupShortcut) : null;
  const fold = collapseControl({ collapsed, canRun: props.canExpand ?? true, title });
  const { className, disabled: _never, onClick, ...collapseRest } = props.collapseButtonProps ?? {};
  const pickLabel = grouped
    ? picked
      ? "Unpick group"
      : "Pick group for grouping"
    : picked
      ? `Unpick ${title}`
      : `Pick ${title} for grouping`;
  return (
    <span className={own("btns")}>
      {group ? (
        <TilingPaneAction
          className={own("btn", "btn-group")}
          aria-disabled={group.ariaDisabled || undefined}
          title={group.title}
          aria-label={group.label}
          onClick={() => {
            if (group.canRun) onGroup?.();
          }}
        >
          <PaneActionIcon kind="group" />
        </TilingPaneAction>
      ) : null}
      {onTogglePick ? (
        <TilingPaneAction
          className={own("btn", "btn-pick")}
          title={picked ? "Unpick" : "Pick for grouping"}
          aria-label={pickLabel}
          aria-pressed={Boolean(picked)}
          onClick={() => onTogglePick()}
        >
          <PickPaneIcon picked={picked} />
        </TilingPaneAction>
      ) : null}
      {(props.canCollapse ?? true) ? (
        <TilingPaneAction
          {...collapseRest}
          className={cx(own("btn"), className)}
          aria-disabled={fold.ariaDisabled || undefined}
          title={fold.title}
          aria-expanded={!collapsed}
          aria-label={fold.label}
          onClick={(event) => {
            onClick?.(event);
            props.onToggleCollapse();
          }}
        >
          <PaneActionIcon kind={collapsed ? "expand" : "collapse"} />
        </TilingPaneAction>
      ) : null}
      <TilingPaneAction
        className={own("btn")}
        title={maximized ? "Restore the layout" : `Maximize ${title}`}
        aria-pressed={maximized}
        aria-label={`Maximize ${title}`}
        onClick={() => props.onToggleMaximize()}
      >
        <PaneActionIcon kind={maximized ? "restore" : "maximize"} />
      </TilingPaneAction>
    </span>
  );
}
