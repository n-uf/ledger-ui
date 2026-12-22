// What a pane's title-bar controls say, and the two multi-selection commands an app sends from outside a pane. Pure.

import type { MultiSelectionAction, TilingCommandHandle } from "@n-uf/hypr-tiling";

export interface CollapseControlInput {
  readonly collapsed: boolean;
  /** The renderer's `canToggleCollapse` for this pane. */
  readonly canRun: boolean;
  /** The pane's title. */
  readonly title: string;
}

export interface CollapseControlState {
  /** For `aria-disabled`, never a native `disabled`: the press has to reach the renderer, which says what is short. */
  readonly ariaDisabled: boolean;
  readonly title: string;
  readonly label: string;
}

/**
 * The control that collapses a pane or opens it again. Its name says what a press does now. A collapsed pane with no
 * room to open is marked off but stays pressable: the renderer refuses the press and reports which side is short
 * (`onPaneShort`, `statusContainer`), which this title does not guess at.
 */
export function collapseControl(input: CollapseControlInput): CollapseControlState {
  const { collapsed, canRun, title } = input;
  if (!collapsed) return { ariaDisabled: false, title: `Collapse ${title} to its head`, label: `Collapse ${title}` };
  const label = `Show ${title}`;
  if (canRun) return { ariaDisabled: false, title: label, label };
  return { ariaDisabled: true, title: `Not enough room to open ${title}. Press to see what is short.`, label };
}

export interface GroupActionControlState {
  readonly title: string;
  readonly label: string;
  readonly ariaDisabled: boolean;
  readonly canRun: boolean;
}

/**
 * The control that groups the picked panes, from the renderer's `multiSelectionAction`. Null when there is nothing to
 * group. The title names `shortcut`, by default the renderer's own key; pass null for an app that binds none.
 */
export function groupActionControl(
  action: MultiSelectionAction | null,
  shortcut: string | null = "Alt+G",
): GroupActionControlState | null {
  if (action === null) return null;
  if (action.kind === "unavailable") {
    const label = "Pick one group at most";
    return { title: label, label, ariaDisabled: true, canRun: false };
  }
  const label = action.kind === "group" ? "Group picked panes" : "Add to group";
  return { title: shortcut ? `${label} (${shortcut})` : label, label, ariaDisabled: false, canRun: true };
}

/**
 * Groups the picked panes, in the slot of the pane `host` (its leaf id) when that is one of them. False, and nothing
 * sent, when there is nothing to group.
 */
export function runGroupMultiSelection(handle: TilingCommandHandle | null, host?: string | null): boolean {
  const action = handle?.multiSelection().action ?? null;
  if (!handle || !action || action.kind === "unavailable") return false;
  handle.dispatch(host ? { kind: "group-multi-selection", host } : { kind: "group-multi-selection" });
  return true;
}

/** Unpicks every pane. False, and nothing sent, when none is picked. */
export function clearMultiSelection(handle: TilingCommandHandle | null): boolean {
  if (!handle || handle.multiSelection().entries.length === 0) return false;
  handle.dispatch({ kind: "clear-multi-selection" });
  return true;
}
