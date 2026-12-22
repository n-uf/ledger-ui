// How @n-uf/hypr-tiling draws in the kit's look: its class slots, its CSS-value strip and variables, and its numbers read
// from the kit's tokens. tiling.css styles the `lu-t-*` classes named here.

import {
  DEFAULT_TILING_LAYOUT_CONFIG,
  type TilingGroupTabStripTheme,
  type TilingInteractionCapabilities,
  type TilingLayoutConfig,
  type TilingStyleVariableValues,
  type TilingTheme,
  tilingStyleVariables,
} from "@n-uf/hypr-tiling";
import type { CSSProperties } from "react";
import { cx } from "../../controls/parts.tsx";

// ---------- the group tab strip and the style variables ----------

/** The group tab strip on the kit's tokens. The strip takes CSS values, not classes. */
export const TILING_STRIP: TilingGroupTabStripTheme = {
  background: "var(--tint)",
  borderColor: "var(--hair)",
  tabColor: "var(--ink2)",
  tabHoverColor: "var(--ink)",
  tabActiveColor: "var(--solid-ink)",
  tabBackground: "transparent",
  tabActiveBackground: "var(--solid)",
  accent: "var(--lu-focus-ring)",
  fontFamily: "var(--sans)",
  fontSize: "var(--fs)",
  letterSpacing: "0",
  radius: "var(--r-ctl)",
  gap: "2px",
  paddingX: "8px",
  controlColor: "var(--mute)",
  controlHoverColor: "var(--ink)",
  railBackground: "transparent",
  railBorderColor: "transparent",
  nestedTabActiveBackground: "var(--solid)",
  nestedTabActiveColor: "var(--solid-ink)",
};

export function createTilingStripTheme(overrides?: TilingGroupTabStripTheme): TilingGroupTabStripTheme {
  return { ...TILING_STRIP, ...overrides };
}

/**
 * The renderer's own CSS variables, for the `style` of the element around it. The swap mark is neutral ink by default,
 * as orange and blue already mean something on a ledger page.
 */
export function tilingVars(overrides?: TilingStyleVariableValues): CSSProperties {
  return tilingStyleVariables({ swapColor: "var(--ink2)", ...overrides });
}

// ---------- the theme ----------

export interface CreateTilingThemeOptions {
  /** Default: `"ledger"`. */
  readonly id?: string;
  /** Default: `"Ledger"`. */
  readonly label?: string;
  /** The app's own class prefix: every slot then has `lu-t-<slot>` and `<prefix>-<slot>`, e.g. `"app-t"`. */
  readonly prefix?: string;
  /** The app's own class for the title of the renderer's top bar, beside `lu-lbl`. */
  readonly titleTextClass?: string;
  /** A class for the pane under a held one. Default: none, so the drop preview alone marks the place. */
  readonly dropTargetClass?: string;
}

/**
 * The renderer's theme in the kit's classes. The renderer joins these strings into React class names, so a slot can hold
 * several classes, the drag slots included.
 */
export function createTilingTheme(options: CreateTilingThemeOptions = {}): TilingTheme {
  const { id = "ledger", label = "Ledger", prefix, titleTextClass, dropTargetClass = "" } = options;
  const slot = (...names: string[]): string =>
    [...names.map((name) => `lu-t-${name}`), ...(prefix ? names.map((name) => `${prefix}-${name}`) : [])].join(" ");
  return {
    id,
    label,
    root: { container: slot("root"), viewport: slot("viewport") },
    paneShell: {
      surface: slot("surf"),
      bodyText: slot("body"),
      subtitleText: slot("sub"),
      invalidDropRing: slot("invalid"),
    },
    paneHeader: {
      base: slot("head"),
      focused: slot("head-on"),
      titleText: slot("spine-t"),
      controlIdle: slot("btn"),
      controlFocus: slot("btn-focus"),
      controlActive: slot("btn", "btn-on"),
      controlIdleEnabled: slot("btn-live"),
      controlActiveEnabled: slot("btn-live"),
      controlDisabled: slot("btn-off"),
      selected: slot("selected"),
      selectedBadge: slot("badge-n"),
    },
    dragChrome: {
      liftedPane: slot("lifted"),
      dropIndicator: slot("drop"),
      sourcePane: slot("source"),
      dropTarget: dropTargetClass,
      dropIntentLayer: slot("intent"),
      cursorBadge: slot("badge"),
      cursorBadgeValid: slot("badge-ok"),
      cursorBadgeInvalid: slot("badge-no"),
      cursorBadgeNeutral: slot("badge-n"),
    },
    divider: {
      base: slot("div"),
      visibleInteractive: slot("div-live"),
      visibleStatic: slot("div-static"),
      hidden: slot("div-hidden"),
    },
    topBar: {
      container: slot("topbar"),
      titleText: cx(slot("topbar-title"), "lu-lbl", titleTextClass),
      pickerGroup: slot("topbar-g"),
      controlGroup: slot("topbar-g"),
      tabBase: slot("tab"),
      tabInactive: slot("tab-off"),
      switcherCard: slot("switch"),
      switcherCardInactive: slot("switch-off"),
    },
    group: { frame: slot("group") },
    // `spine` replaces the pane surface on a folded pane, so it names the surface too.
    fold: { spine: slot("surf", "spine"), spineEnabled: slot("spine-live") },
    resolvePaneAccentSurface: () => "",
    resolveAccentText: () => "",
    // A hook for the app, without a rule here: a focused pane keeps its calm panel line.
    resolveFocusFrame: () => slot("focused"),
    resolveTabActive: () => slot("tab-on"),
  };
}

// ---------- interaction ----------

/**
 * What a ledger board lets people do with its panes: collapse, maximize, drag to swap or insert, and group from the
 * title bars. A drop never groups. A phone has no grouping: folding is the way to see more there.
 *
 * `overrides` replaces whole capabilities, except `grouping`, `maximize`, `paneSwitching` and `paneTitleBarControls`,
 * whose own fields it merges (and the fields of `grouping.groupTabStrip`).
 */
export function tilingInteraction(
  phone: boolean,
  overrides: TilingInteractionCapabilities = {},
): TilingInteractionCapabilities {
  const { grouping, maximize, paneSwitching, paneTitleBarControls, ...rest } = overrides;
  const strip = { height: 28, theme: TILING_STRIP };
  return {
    resizeHandlesVisible: true,
    ...rest,
    paneSwitching: {
      showTabStrip: false,
      showSwitcherOverlay: false,
      showContentToggle: false,
      multiSelectGrouping: !phone,
      ...paneSwitching,
    },
    paneTitleBarControls: { sizing: false, acquireSpace: false, collapse: true, ...paneTitleBarControls },
    maximize: { enable: true, keepGroupTabStrip: true, ...maximize },
    grouping:
      typeof grouping === "boolean"
        ? grouping
        : {
            enable: !phone,
            groupOnDrop: false,
            showGroupTabStrip: true,
            ...grouping,
            groupTabStrip: { ...strip, ...grouping?.groupTabStrip },
          },
  };
}

// ---------- layout numbers ----------

/** The kit's lengths a board is laid out with, in px: `--bw`, `--ph-h` and `--gap`. */
export interface TilingMetrics {
  readonly bw: number;
  readonly ph: number;
  readonly gap: number;
}

export interface TilingConfigOptions {
  readonly phone: boolean;
  /** The least a resize leaves a pane. Default: 180. */
  readonly minPaneSizePx?: number;
  /** On a phone, a pane narrower than this folds. Default: 240. */
  readonly phoneMinPaneWidthPx?: number;
  /** On a phone, a pane shorter than this folds. Default: 180. */
  readonly phoneMinPaneHeightPx?: number;
  /** On a desktop, a pane narrower or shorter than this folds. Default: 180. */
  readonly desktopMinPanePx?: number;
  /** Default: 24. */
  readonly phoneSpineSizePx?: number;
  /** Default: 20. */
  readonly desktopSpineSizePx?: number;
  /** Used where the host has no `--bw`. Default: 1. */
  readonly fallbackBwPx?: number;
  /** Used where the host has no `--ph-h`. Default: 26. */
  readonly fallbackPhPx?: number;
  /** Used where the host has no `--gap`. Default: 8. */
  readonly fallbackGapPx?: number;
}

/** The widest a divider is drawn; the rest of the gap stays empty. */
const HANDLE_PX = 4;

/**
 * The renderer's `config`. A collapsed pane is its title bar and its two borders, and on a desktop the gutter between two
 * panes (gap and handle together) is the kit's `--gap`.
 */
export function computeTilingConfig(metrics: TilingMetrics, options: TilingConfigOptions): TilingLayoutConfig {
  const base: TilingLayoutConfig = {
    ...DEFAULT_TILING_LAYOUT_CONFIG,
    minPaneSizePx: options.minPaneSizePx ?? 180,
    collapsedExtentPx: metrics.ph + 2 * metrics.bw,
    resizeFloor: "body",
    collapseBodyMode: "keep-mounted",
  };
  if (options.phone) {
    return {
      ...base,
      gapPx: 2,
      handleSizePx: 2,
      fold: {
        minPanePx: { width: options.phoneMinPaneWidthPx ?? 240, height: options.phoneMinPaneHeightPx ?? 180 },
        spineSizePx: options.phoneSpineSizePx ?? 24,
      },
    };
  }
  const gap = Math.max(0, metrics.gap);
  const handle = Math.min(HANDLE_PX, gap);
  return {
    ...base,
    gapPx: gap - handle,
    handleSizePx: handle,
    fold: { minPanePx: options.desktopMinPanePx ?? 180, spineSizePx: options.desktopSpineSizePx ?? 20 },
  };
}

/** `computeTilingConfig` with the tokens `host` has: call it again when the look or the profile changes. */
export function tilingConfigFor(host: HTMLElement | null, options: TilingConfigOptions): TilingLayoutConfig {
  const style = host ? getComputedStyle(host) : null;
  // A token of 0 counts: the expressive Air look has no panel borders.
  const px = (name: string, fallback: number): number => {
    const value = Number.parseFloat(style?.getPropertyValue(name) ?? "");
    return Number.isFinite(value) ? value : fallback;
  };
  return computeTilingConfig(
    {
      bw: px("--bw", options.fallbackBwPx ?? 1),
      ph: px("--ph-h", options.fallbackPhPx ?? 26),
      gap: px("--gap", options.fallbackGapPx ?? 8),
    },
    options,
  );
}
