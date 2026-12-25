// A live dashboard on @n-uf/hypr-tiling's TilingRenderer, drawn with the kit's tokens: a filter toolbar of kit controls
// above a bounded workspace of five panes. The start ratios come from fitLayoutToContent (each pane's natural size),
// and measureLayoutLeastExtent gives the least size the layout works at. The panes' chrome is @n-uf/ledger-ui/chrome/tiling
// and tiling.css; the `lab-tl-*` classes beside the kit's are this page's own.

import {
  type TilingCommandHandle,
  TilingDragHandle,
  type TilingLayoutConfig,
  type TilingLayoutNode,
  TilingPaneBody,
  TilingPaneRoot,
  TilingPaneTitleBarContent,
  TilingRenderer,
  type TilingRenderTileProps,
  type TilingTile,
} from "@n-uf/hypr-tiling";
import {
  fitLayoutToContent,
  layoutsEquivalent,
  measureLayoutLeastExtent,
  type TilingLayoutEquivalenceOptions,
  WORKSPACE_KEY_BINDINGS,
} from "@n-uf/hypr-tiling/engine";
import {
  type TilingWorkspace,
  type TilingWorkspaceSet,
  useTilingWorkspaceSetController,
  useTilingWorkspaceTabs,
} from "@n-uf/hypr-tiling/workspaces";
import { EnvBadge } from "@n-uf/ledger-ui/chrome";
import {
  clearMultiSelection,
  createTilingStripTheme,
  createTilingTheme,
  PaneButtons,
  tilingConfigFor,
  tilingInteraction,
  tilingVars,
} from "@n-uf/ledger-ui/chrome/tiling";
import { Checkbox, DateInput } from "@n-uf/ledger-ui/controls";
import { useLook } from "@n-uf/ledger-ui/foundations";
import {
  createContext,
  type ReactElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { lookStore } from "../lab.ts";
import { type Period, PeriodSwitch } from "./charts.tsx";
import {
  activityEvents,
  type Filters,
  filteredRows,
  rollups,
  runways,
  spendBasis,
  summarize,
} from "./dashboard-model.ts";
import {
  Activity,
  Bar,
  Breakdown,
  breakdownRows,
  Curves,
  Daily,
  Forecast,
  Headroom,
  Kpis,
  Ledger,
  PoolRollups,
  PoolsPane,
  PostingMix,
  ShareMix,
  useSize,
  watchlistRows,
} from "./dashboard-panes.tsx";
import {
  AS_OF,
  dailyTotals,
  dateAt,
  EARLIEST_AS_OF,
  indexOf,
  money,
  POOLS,
  type PoolId,
  shortDate,
} from "./ledger-data.ts";
import { useIsPhone } from "./use-phone.ts";

// ---------- the look: the kit's tiling theme, each slot also under a class of this page ----------

const THEME = createTilingTheme({ prefix: "lab-tl" });

/** The active tab is a light chip, as in the workspace tabs above the panes. */
const STRIP = createTilingStripTheme({
  tabColor: "var(--mute)",
  tabHoverColor: "var(--ink2)",
  tabActiveColor: "var(--ink)",
  tabActiveBackground: "var(--panel)",
  fontSize: "var(--fs-s)",
});

const STYLE_VARIABLES = tilingVars({
  swapColor: "var(--blue)",
  swipeChipColor: "var(--active)",
  swipeChipText: "var(--ink)",
  swipeCardSurface: "var(--panel)",
  swipeCardText: "var(--ink)",
});

// ---------- layout ----------

/** Denser than the kit's defaults: five panes on one screen. */
const DESKTOP: TilingLayoutConfig = {
  gapPx: 6,
  handleSizePx: 6,
  minPaneSizePx: 96,
  fold: { minPanePx: { width: 260, height: 96 }, spineSizePx: 18 },
};

const PHONE: TilingLayoutConfig = {
  gapPx: 4,
  handleSizePx: 4,
  minPaneSizePx: 96,
  fold: { minPanePx: { width: 280, height: 120 }, spineSizePx: 16 },
};

const leaf = (id: string): TilingLayoutNode => ({ kind: "leaf", id, tileId: id });

/** The Rollups workspace: the rollup table and the share tables on top, the daily bars across the bottom. */
const ROLLUPS_START: TilingLayoutNode = {
  kind: "split",
  id: "rollups-root",
  axis: "vertical",
  ratio: 0.58,
  first: {
    kind: "split",
    id: "rollups-top",
    axis: "horizontal",
    ratio: 0.54,
    first: leaf("rollups"),
    second: leaf("shares"),
  },
  second: {
    kind: "split",
    id: "rollups-bottom",
    axis: "horizontal",
    ratio: 0.58,
    first: leaf("daily"),
    second: leaf("breakdown"),
  },
};

/** The Fleet workspace: the runway per pool beside the posting mix, and the cap forecast and watchlist across the bottom. */
const FLEET_START: TilingLayoutNode = {
  kind: "split",
  id: "fleet-root",
  axis: "vertical",
  ratio: 0.46,
  first: {
    kind: "split",
    id: "fleet-top",
    axis: "horizontal",
    ratio: 0.52,
    first: leaf("headroom"),
    second: leaf("posting"),
  },
  second: leaf("forecast"),
};

/** The Overview workspace. */
const START: TilingLayoutNode = {
  kind: "split",
  id: "root",
  axis: "vertical",
  ratio: 0.2,
  first: { kind: "leaf", id: "kpis", tileId: "kpis" },
  second: {
    kind: "split",
    id: "body",
    axis: "horizontal",
    ratio: 0.56,
    first: {
      kind: "split",
      id: "left",
      axis: "vertical",
      ratio: 0.48,
      first: { kind: "leaf", id: "curves", tileId: "curves" },
      second: { kind: "leaf", id: "pools", tileId: "pools" },
    },
    second: {
      kind: "split",
      id: "right",
      axis: "vertical",
      // The ledger is the working table: about two thirds of the right column.
      ratio: 0.68,
      first: { kind: "leaf", id: "ledger", tileId: "ledger" },
      second: { kind: "leaf", id: "activity", tileId: "activity" },
    },
  },
};

/** What each pane would like, title bar included; the KPI strip keeps its height, the rest share the room. */
const NATURAL: Readonly<Record<string, { width: number; height: number }>> = {
  kpis: { width: 0, height: 138 },
  curves: { width: 560, height: 300 },
  pools: { width: 420, height: 320 },
  ledger: { width: 460, height: 440 },
  activity: { width: 360, height: 208 },
  rollups: { width: 560, height: 262 },
  shares: { width: 460, height: 262 },
  daily: { width: 580, height: 320 },
  breakdown: { width: 460, height: 320 },
  headroom: { width: 560, height: 324 },
  posting: { width: 520, height: 324 },
  forecast: { width: 960, height: 320 },
};

const MIN_BOX: Readonly<Record<string, { widthPx?: number; heightPx?: number }>> = {
  kpis: { heightPx: 132 },
  curves: { widthPx: 280, heightPx: 150 },
  pools: { widthPx: 260, heightPx: 104 },
  ledger: { widthPx: 280, heightPx: 150 },
  rollups: { widthPx: 300, heightPx: 120 },
  shares: { widthPx: 240, heightPx: 120 },
  daily: { widthPx: 280, heightPx: 140 },
  breakdown: { widthPx: 260, heightPx: 140 },
  headroom: { widthPx: 260, heightPx: 140 },
  posting: { widthPx: 260, heightPx: 140 },
  forecast: { widthPx: 280, heightPx: 140 },
};

/** On a phone the KPI cards stack in one column and the pane scrolls: its strip asks for a short height. */
const PHONE_KPIS = { width: 0, height: 232 };

function fittedLayout(
  layout: TilingLayoutNode,
  size: { width: number; height: number },
  config: TilingLayoutConfig,
  phone: boolean,
): TilingLayoutNode {
  return fitLayoutToContent(layout, size, config, {
    natural: (tileId) => (phone && tileId === "kpis" ? PHONE_KPIS : (NATURAL[tileId] ?? { width: 0, height: 0 })),
    // The KPI strip, the rollup tables and the Fleet's top pair keep their height; the panes under them take what is left.
    grows: (tileId, dimension) =>
      !(["kpis", "rollups", "shares", "headroom", "posting"].includes(tileId) && dimension === "height"),
  }).layout;
}

const WORKSPACE_NAMES = { overview: "Overview", rollups: "Rollups", fleet: "Fleet" } as const;
/** Tab-strip cap for the showcase (host policy passed to `useTilingWorkspaceSetController`). */
const MAX_WORKSPACES = 12;

/** The three curated workspaces, each fitted to the frame. */
function buildDefaults(
  size: { width: number; height: number },
  config: TilingLayoutConfig,
  phone: boolean,
): TilingWorkspaceSet {
  return {
    activeId: "overview",
    workspaces: [
      { id: "overview", name: WORKSPACE_NAMES.overview, layout: fittedLayout(START, size, config, phone) },
      { id: "rollups", name: WORKSPACE_NAMES.rollups, layout: fittedLayout(ROLLUPS_START, size, config, phone) },
      { id: "fleet", name: WORKSPACE_NAMES.fleet, layout: fittedLayout(FLEET_START, size, config, phone) },
    ],
  };
}

const EMPTY_SET: TilingWorkspaceSet = {
  activeId: "overview",
  workspaces: [{ id: "overview", name: "Overview", layout: null }],
};

/** Compares workspace membership, order, names and layout trees, ignoring which workspace is active. */
function workspaceSetsEquivalent(
  a: TilingWorkspaceSet,
  b: TilingWorkspaceSet,
  options?: TilingLayoutEquivalenceOptions,
): boolean {
  if (a.workspaces.length !== b.workspaces.length) return false;
  for (let i = 0; i < a.workspaces.length; i += 1) {
    const wa = a.workspaces[i]!;
    const wb = b.workspaces[i]!;
    if (wa.id !== wb.id || wa.name !== wb.name) return false;
    if (wa.layout === null && wb.layout === null) continue;
    if (wa.layout === null || wb.layout === null) return false;
    if (!layoutsEquivalent(wa.layout, wb.layout, options)) return false;
  }
  return true;
}

function countPanes(node: TilingLayoutNode | null): number {
  if (!node) return 0;
  if (node.kind === "leaf") return 1;
  if (node.kind === "split") return countPanes(node.first) + countPanes(node.second);
  if (node.kind === "group") return node.members.length;
  return 0;
}

// ---------- pane chrome: one calm 26px title bar per pane, its actions shown on hover or focus ----------

/** Each pane's quiet summary on the right of its title bar, from the live filtered data. */
const PaneMeta = createContext<Readonly<Record<string, string>>>({});

/** One pane: its root, the drag-to-swap title bar (title left, summary right, actions on hover), and the body. */
function Pane(props: { args: TilingRenderTileProps }): ReactElement {
  const { args } = props;
  const meta = useContext(PaneMeta)[args.tile.id];
  const title = String(args.tile.title);
  const grouped = Boolean(args.group);
  const cls = ["lu-t-pane lu-t-surf lab-tl-pane"];
  if (grouped) cls.push("lu-t-grouped lab-tl-grouped");
  if (args.isCollapsed) cls.push("lu-t-collapsed");
  if (args.isMaximized) cls.push("lu-t-maximized");
  // hypr-tiling owns the source pane's look (dragChrome.sourcePane); dimming it here would wash out the lifted bar.
  if (args.isDragSource) cls.push("lu-t-held");
  if (args.isInvalidDrop) cls.push("lu-t-invalid");
  if (args.isMultiSelected) cls.push("lu-t-picked");
  return (
    <TilingPaneRoot pane={args} className={cls.join(" ")} data-pane={args.tile.id}>
      <TilingDragHandle
        pane={args}
        className="lu-panel-head lu-t-head lab-tl-head"
        data-tile-handle={args.tile.id}
        title="Drag title to swap"
      >
        <TilingPaneTitleBarContent className="lab-tl-slot">
          <span className="lu-lbl lab-tl-title">{title}</span>
          {meta ? <span className="lab-tl-head-meta lu-num">{meta}</span> : null}
        </TilingPaneTitleBarContent>
        <PaneButtons
          title={title}
          prefix="lab-tl"
          collapsed={args.isCollapsed}
          canCollapse={args.isCollapseEnabled && !grouped}
          canExpand={args.canToggleCollapse}
          maximized={args.isMaximized}
          picked={args.isMultiSelected}
          grouped={grouped}
          groupAction={args.multiSelectionAction}
          onToggleCollapse={args.onToggleCollapse}
          onToggleMaximize={args.onToggleMaximize}
          onTogglePick={args.isMultiSelectGroupingEnabled ? args.onToggleMultiSelect : undefined}
          onGroup={() => args.onGroupMultiSelection(args.leafId)}
        />
      </TilingDragHandle>
      <TilingPaneBody pane={args} className="lu-t-bodybox lab-tl-body">
        {args.tile.content}
      </TilingPaneBody>
    </TilingPaneRoot>
  );
}

const renderTile = (args: TilingRenderTileProps): ReactElement => <Pane args={args} />;

// ---------- the exploration ----------

const ALL_POOLS: readonly PoolId[] = POOLS.map((p) => p.id);

/** The pools as a joined strip of toggles: any mix, and one click on the last one left brings every pool back. */
function PoolToggles(props: { value: readonly PoolId[]; onChange: (next: readonly PoolId[]) => void }): ReactElement {
  const { value, onChange } = props;
  return (
    <fieldset className="lab-pool-toggles" aria-label="Pools" data-pool-toggles="">
      {POOLS.map((pool) => {
        const on = value.includes(pool.id);
        const short = pool.label.replace("n-uf ", "");
        return (
          <button
            key={pool.id}
            type="button"
            className="lab-pool-toggle"
            aria-pressed={on}
            data-pool-toggle={pool.id}
            data-slot={pool.slot}
            title={`${pool.label}: ${on ? "shown" : "hidden"}`}
            onClick={() => {
              if (on && value.length === 1) onChange(ALL_POOLS);
              else onChange(ALL_POOLS.filter((id) => (id === pool.id ? !on : value.includes(id))));
            }}
          >
            <span className="lab-pool-dot" aria-hidden="true" />
            {/* The label's bold width is reserved, so no toggle changes the strip's width. */}
            <span className="lab-pool-text" data-text={short}>
              {short}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}

export function TilingDashboard(): ReactElement {
  const phone = useIsPhone();
  const { look, theme, profile } = useLook(lookStore);
  // A collapsed pane is as tall as its title bar and borders, which the look and the profile set.
  const config = useMemo((): TilingLayoutConfig => {
    void [look, theme, profile];
    const { collapsedExtentPx } = tilingConfigFor(document.documentElement, { phone });
    return { ...(phone ? PHONE : DESKTOP), collapsedExtentPx };
  }, [look, theme, profile, phone]);
  const [selected, setSelected] = useState<readonly PoolId[]>(ALL_POOLS);
  const [period, setPeriod] = useState<Period>("30");
  const [asOf, setAsOf] = useState(AS_OF);
  const [estimates, setEstimates] = useState(true);
  const frame = useRef<HTMLDivElement | null>(null);
  const size = useSize(frame);
  const [status, setStatus] = useState<HTMLDivElement | null>(null);
  const handleRef = useRef<TilingCommandHandle | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const [defaults, setDefaults] = useState<TilingWorkspaceSet | null>(null);
  const [customSet, setCustomSet] = useState<TilingWorkspaceSet | null>(null);
  const [activeId, setActiveId] = useState<string>("overview");
  const [maximized, setMaximized] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  // The curated workspaces: fitted to the frame the first time it has a size.
  useLayoutEffect(() => {
    if (defaults || size.width === 0 || size.height === 0) return;
    setDefaults(buildDefaults(size, config, phone));
  }, [defaults, size, config, phone]);

  const end = indexOf(asOf && asOf >= EARLIEST_AS_OF && asOf <= AS_OF ? asOf : AS_OF);
  const filters: Filters = useMemo(
    () => ({ pools: selected, days: Number(period), end, estimates }),
    [selected, period, end, estimates],
  );
  const summary = summarize(filters);
  const rows = filteredRows(filters);
  const basis = spendBasis(rows);
  const windowTotal = dailyTotals(filters.pools, filters.days, end).reduce((sum, d) => sum + d.total, 0);
  const headroomAt7d = runways(filters).reduce((sum, r) => sum + (r.pool.cap - r.proj7), 0);
  const watchCount = watchlistRows(filters).length;
  const breakdown = breakdownRows(filters);
  const meta: Record<string, string> = {
    kpis: `${money(summary.spent, 0)} MTD${estimates ? ` · ${money(summary.projected, 0)} proj` : ""}`,
    curves: `${filters.days}d · % of cap`,
    pools: `${money(summary.spent, 0)} / ${money(summary.cap, 0)}`,
    ledger: `${rows.length} rows · sort`,
    activity: `${activityEvents(filters.pools, end).length} events`,
    rollups: `${rollups(filters).length} pools · MTD`,
    shares: `${rows.length} lines`,
    daily: `${filters.days}d · ${money(windowTotal, 0)}`,
    headroom: `${money(headroomAt7d, 0)} at 7d pace`,
    posting: `${rows.length} lines`,
    forecast: `${watchCount} to watch`,
    breakdown: `${breakdown.length} items · ${money(
      breakdown.reduce((sum, row) => sum + row.amount, 0),
      0,
    )}`,
  };

  const tiles: TilingTile[] = [
    {
      id: "kpis",
      title: "KPIs",
      description: "Month to date, pace and headroom",
      content: <Kpis filters={filters} summary={summary} />,
      minBBoxPx: MIN_BOX.kpis,
    },
    {
      id: "curves",
      title: "Cap curves",
      description: "Rolling 30-day spend, % of cap",
      content: <Curves filters={filters} />,
      minBBoxPx: MIN_BOX.curves,
    },
    {
      id: "pools",
      title: "Pools & 30d",
      description: "This month and the last 30 days",
      content: <PoolsPane filters={filters} />,
      minBBoxPx: MIN_BOX.pools,
    },
    {
      id: "ledger",
      title: "Ledger",
      description: "Newest first; sort by any column",
      content: <Ledger filters={filters} />,
      minBBoxPx: MIN_BOX.ledger,
    },
    {
      id: "activity",
      title: "Activity",
      description: "Threshold crossings and postings",
      content: <Activity filters={filters} />,
    },
    {
      id: "rollups",
      title: "Pool rollups",
      description: "Each pool against its cap",
      content: <PoolRollups filters={filters} />,
      minBBoxPx: MIN_BOX.rollups,
    },
    {
      id: "shares",
      title: "Share mix",
      description: "Top pools, workloads, repos and statuses",
      content: <ShareMix filters={filters} />,
      minBBoxPx: MIN_BOX.shares,
    },
    {
      id: "daily",
      title: "Daily spend",
      description: "Spend a day, in total and by pool",
      content: <Daily filters={filters} />,
      minBBoxPx: MIN_BOX.daily,
    },
    {
      id: "breakdown",
      title: "Workload breakdown",
      description: "Spend by item and repo across pools",
      content: <Breakdown filters={filters} />,
      minBBoxPx: MIN_BOX.breakdown,
    },
    {
      id: "headroom",
      title: "Cap headroom",
      description: "Runway and month-end spend at each pace",
      content: <Headroom filters={filters} />,
      minBBoxPx: MIN_BOX.headroom,
    },
    {
      id: "posting",
      title: "Posting mix",
      description: "Status and estimate share of the ledger",
      content: <PostingMix filters={filters} />,
      minBBoxPx: MIN_BOX.posting,
    },
    {
      id: "forecast",
      title: "Cap forecast & watchlist",
      description: "Month-end trajectory and threshold items",
      content: <Forecast filters={filters} />,
      minBBoxPx: MIN_BOX.forecast,
    },
  ];

  const equivOptions: TilingLayoutEquivalenceOptions = {
    config,
    tiles,
    ...(size.width > 1 && size.height > 1 ? { container: size } : {}),
  };
  const equivRef = useRef(equivOptions);
  equivRef.current = equivOptions;
  const defaultsRef = useRef(defaults);
  defaultsRef.current = defaults;

  const controllerValue = useMemo<TilingWorkspaceSet>(
    () => customSet ?? (defaults ? { ...defaults, activeId } : EMPTY_SET),
    [customSet, defaults, activeId],
  );
  const handleCommit = useCallback((next: TilingWorkspaceSet) => {
    const base = defaultsRef.current;
    setCustomSet(base && workspaceSetsEquivalent(next, base, equivRef.current) ? null : next);
    setActiveId(next.activeId);
  }, []);
  const ctl = useTilingWorkspaceSetController({
    value: controllerValue,
    onCommit: handleCommit,
    defaults: defaults ?? EMPTY_SET,
    treeDebounceMs: 120,
    maxWorkspaces: MAX_WORKSPACES,
    nextWorkspaceName: (existing) => `Workspace ${existing.length + 1}`,
  });

  useEffect(() => {
    if (renamingId) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renamingId]);
  const startRename = useCallback((ws: TilingWorkspace) => {
    setRenamingId(ws.id);
    setRenameDraft(ws.name);
  }, []);
  const commitRename = (): void => {
    if (!renamingId) return;
    const name = renameDraft.trim();
    if (name.length > 0) ctl.rename(renamingId, name);
    setRenamingId(null);
  };
  const tabs = useTilingWorkspaceTabs({
    workspaces: ctl.set,
    onWorkspacesChange: ctl.onWorkspacesChange,
    idPrefix: "lab-ws",
    onRenameRequest: startRename,
    onCloseRequest: (ws) => {
      if (ctl.set.workspaces.length > 1) ctl.remove(ws.id);
    },
  });
  const { role: _role, className: _className, ...tablistRest } = tabs.tablistProps;
  const canAdd = tabs.tabs.length < MAX_WORKSPACES;

  const reset = (): void => {
    clearMultiSelection(handleRef.current);
    handleRef.current?.dispatch({ kind: "restore" });
    setMaximized(null);
    setRenamingId(null);
    setDefaults(buildDefaults(size, config, phone));
    setCustomSet(null);
    setActiveId("overview");
  };
  // Switching tabs alone is no change; moving, resizing, adding, renaming or closing a workspace, or a maximized pane, is.
  const diverged =
    maximized !== null ||
    (customSet !== null && (defaults === null || !workspaceSetsEquivalent(ctl.set, defaults, equivOptions)));

  const activeLayout = ctl.set.workspaces.find((w) => w.id === ctl.set.activeId)?.layout ?? null;
  const least = activeLayout
    ? {
        width: Math.round(measureLayoutLeastExtent(activeLayout, "horizontal", config, { tiles })),
        height: Math.round(measureLayoutLeastExtent(activeLayout, "vertical", config, { tiles })),
      }
    : { width: 0, height: 0 };

  return (
    <div className="lab-specimen lab-tl" data-tiling-dashboard="">
      <div className="lab-tl-toolbar" data-tl-toolbar="">
        <EnvBadge tone="preview" title="Sample data — interactive showcase, nothing live">
          Demo
        </EnvBadge>
        <div className="lab-ws-strip" data-lab-ws-strip="">
          <div {...tablistRest} role="tablist" className="lab-ws-tabs" aria-label="Workspaces">
            {tabs.tabs.map((tab) => {
              const count = countPanes(tab.workspace.layout);
              const renaming = renamingId === tab.workspace.id;
              return (
                <div
                  key={tab.workspace.id}
                  className={`lab-ws-item${tab.isActive ? " is-active" : ""}${tab.isDropTarget ? " is-drop" : ""}`}
                >
                  {renaming ? (
                    <input
                      ref={renameInputRef}
                      type="text"
                      className="lab-ws-rename"
                      data-lab-ws-rename={tab.workspace.id}
                      aria-label={`Rename workspace ${tab.workspace.name}`}
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.stopPropagation();
                          commitRename();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          setRenamingId(null);
                        }
                      }}
                    />
                  ) : (
                    <button
                      {...tab.tabProps}
                      className={`lab-ws-tab${tab.isActive ? " is-active" : ""}`}
                      data-lab-ws-tab={tab.workspace.id}
                      title={`${tab.workspace.name} (${count} ${count === 1 ? "pane" : "panes"}) · Double-click or F2 to rename`}
                      onDoubleClick={() => startRename(tab.workspace)}
                    >
                      <span className="lab-ws-name">{tab.workspace.name}</span>
                      <span className="lab-ws-count lu-num">{count}</span>
                    </button>
                  )}
                  {tabs.tabs.length > 1 && !renaming ? (
                    <button
                      type="button"
                      className="lab-ws-close"
                      data-lab-ws-close={tab.workspace.id}
                      aria-label={`Close workspace ${tab.workspace.name}`}
                      title={`Close ${tab.workspace.name}`}
                      onClick={() => ctl.remove(tab.workspace.id)}
                    >
                      ×
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className="lab-ws-add"
            data-lab-ws-add=""
            disabled={!canAdd}
            aria-label="New workspace"
            title={canAdd ? "Create a new workspace" : `Maximum ${MAX_WORKSPACES} workspaces`}
            onClick={() => ctl.create()}
          >
            +
          </button>
        </div>
        <span className="lab-ws-sep" aria-hidden="true" />
        <PoolToggles value={selected} onChange={setSelected} />
        <span className="lab-tl-field">
          <span className="lu-lbl">Window</span>
          <PeriodSwitch value={period} onChange={setPeriod} />
        </span>
        <DateInput
          aria-label="As of"
          size="sm"
          value={asOf}
          onChange={(v) => setAsOf(v || AS_OF)}
          today={AS_OF}
          allowClear={false}
        />
        <Checkbox label="Estimates" checked={estimates} onChange={setEstimates} />
        <span className="lab-tl-actions">
          <span
            className="lab-tl-hypr"
            title="Panes, resize, grouping and workspaces are provided by @n-uf/hypr-tiling (separate from @n-uf/ledger-ui)"
          >
            <span className="lab-tl-hypr-note">Tiling by</span>
            <a
              href="https://hypr-tiling.n-uf.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="lu-btn lab-tl-hypr-link"
              data-variant="ghost"
            >
              @n-uf/hypr-tiling <span aria-hidden="true">↗</span>
            </a>
          </span>
          <button type="button" className="lu-btn lab-tl-reset" disabled={!diverged} onClick={reset}>
            Reset layout
          </button>
        </span>
      </div>
      <div ref={frame} className="lab-tl-frame" style={STYLE_VARIABLES}>
        {defaults ? (
          <PaneMeta.Provider value={meta}>
            <TilingRenderer
              ref={handleRef}
              workspaces={ctl.set}
              onWorkspacesChange={ctl.onWorkspacesChange}
              workspaceDefaults={defaults}
              inactiveWorkspaces="keep-mounted"
              orphanTiles="seat-in-active"
              tiles={tiles}
              config={config}
              theme={THEME}
              renderTile={renderTile}
              maximizedLeafId={maximized}
              onMaximizedLeafChange={setMaximized}
              paneIdentity="stable"
              chromeFocusOutline="native"
              statusContainer={status}
              overlayPortalContainer={() => frame.current ?? document.body}
              renderEmptyWorkspace={(ws) => (
                <div className="lu-panel lab-tl-empty" data-tl-empty-ws={ws.id}>
                  <span className="lu-lbl">{ws.name}</span>
                  <p>Empty workspace — drag any pane onto this tab to move it here.</p>
                </div>
              )}
              {...tabs.rendererProps}
              interaction={tilingInteraction(phone, {
                grouping: { groupTabStrip: { theme: STRIP } },
                keyBindings: { bindings: WORKSPACE_KEY_BINDINGS },
                workspaces: {
                  enable: true,
                  followMovedLeaf: true,
                  springLoad: { dwellMs: 420 },
                  switch: {
                    wheelSwipe: true,
                    touchSwipe: true,
                    transition: "slide",
                    cues: { between: "label", ends: "wall" },
                    endLabels: { first: WORKSPACE_NAMES.overview, last: WORKSPACE_NAMES.fleet },
                  },
                },
              })}
            />
          </PaneMeta.Provider>
        ) : null}
        {/* Where the renderer says why a pane cannot open. */}
        <div ref={setStatus} className="lu-t-toast" />
      </div>
      <div className="lab-tl-status" data-tl-status="">
        <div className="lab-tl-status-left lu-mono">
          As of {shortDate(dateAt(end))} · {summary.chosen.length} pool{summary.chosen.length === 1 ? "" : "s"} · Spend
          basis{" "}
          <Bar
            size="xs"
            label={`Spend basis: ${Math.round(basis.postedPct)}% posted, ${Math.round(basis.estimatePct)}% estimate`}
            parts={[
              { key: "posted", pct: basis.postedPct, hue: "mute", title: `${Math.round(basis.postedPct)}% posted` },
              {
                key: "estimate",
                pct: basis.estimatePct,
                hue: "orange",
                title: `${Math.round(basis.estimatePct)}% estimate`,
              },
            ]}
          />{" "}
          ·{" "}
          <span data-least={`${least.width}x${least.height}`}>
            {least.width}×{least.height} min · {size.width}×{size.height}
          </span>
        </div>
        <span className="lab-tl-status-right">Drag pane to tab · Alt+1–3 · Alt+G group · Esc restore</span>
      </div>
    </div>
  );
}
