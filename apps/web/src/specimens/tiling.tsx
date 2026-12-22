// A live dashboard on @n-uf/hypr-tiling's TilingRenderer, drawn with the kit's tokens: a filter toolbar of kit controls
// above a bounded workspace of five panes. The start ratios come from fitLayoutToContent (each pane's natural size),
// and measureLayoutLeastExtent gives the least size the layout works at. The private showcase may use the tiling
// package; the published @n-uf/ledger-ui never imports it (packages/ledger-ui/test/boundaries.test.ts holds that).

import {
  fitLayoutToContent,
  layoutsEquivalent,
  measureLayoutLeastExtent,
  resolveTilingTheme,
  TilingDragHandle,
  type TilingGroupTabStripTheme,
  type TilingLayoutConfig,
  type TilingLayoutNode,
  TilingPaneAction,
  TilingPaneBody,
  TilingPaneRoot,
  TilingPaneTitleBarContent,
  TilingRenderer,
  type TilingRenderTileProps,
  type TilingTheme,
  type TilingTile,
  tilingStyleVariables,
} from "@n-uf/hypr-tiling";
import { Checkbox, DateInput, Select } from "@n-uf/ledger-ui/controls";
import { VENDOR_SVG_PATHS, type VendorMarkId } from "@n-uf/ledger-ui/foundations";
import {
  createContext,
  type ReactElement,
  type RefObject,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { CapMeter, CapTrendChart, type Period, PeriodSwitch, SparkBars } from "./charts.tsx";
import {
  AS_OF,
  dailySpend,
  dailyTotals,
  dateAt,
  EARLIEST_AS_OF,
  indexOf,
  type LedgerRow,
  type LedgerStatus,
  ledgerRows,
  money,
  POOLS,
  type PoolId,
  poolUsage,
  STATUS_LABEL,
  shortDate,
  stateOf,
  WARN_PCT,
} from "./ledger-data.ts";

// ---------- the look: hypr-tiling's theme channels, filled with lab classes over kit tokens ----------

const base = resolveTilingTheme("clean-flat");

/** Class strings only (no Tailwind here): app.css gives each class its kit tokens. */
const LEDGER_THEME: TilingTheme = {
  ...base,
  id: "ledger",
  label: "ledger",
  root: { container: "lab-tl-root", viewport: "lab-tl-viewport" },
  paneShell: {
    surface: "lab-tl-pane",
    bodyText: "lab-tl-body",
    subtitleText: "lab-tl-sub",
    invalidDropRing: "lab-tl-invalid",
  },
  paneHeader: {
    ...base.paneHeader,
    base: "lab-tl-head",
    focused: "lab-tl-head-focused",
    titleText: "lab-tl-title",
    controlIdle: "lab-tl-ctl",
    controlFocus: "lab-tl-ctl-focus",
    controlIdleEnabled: "lab-tl-ctl-live",
    controlActive: "lab-tl-ctl-on",
    controlDisabled: "lab-tl-ctl-off",
    selected: "lab-tl-selected",
    selectedBadge: "lab-tl-badge",
  },
  divider: {
    base: "lab-tl-div",
    visibleInteractive: "lab-tl-div-live",
    visibleStatic: "lab-tl-div-static",
    hidden: "lab-tl-div-hidden",
  },
  dragChrome: {
    ...base.dragChrome,
    liftedPane: "lab-tl-lifted",
    dropIndicator: "lab-tl-drop",
    sourcePane: "lab-tl-source",
    // The snap preview (dropIndicator) is the only drop cue: no border lingers around the target pane.
    dropTarget: "",
  },
  group: { frame: "lab-tl-group" },
  fold: { spine: "lab-tl-spine", spineEnabled: "lab-tl-spine-live" },
  resolvePaneAccentSurface: () => "",
  resolveAccentText: () => "lab-tl-accent",
  // No frame on focus: every pane keeps its calm panel line, and only a keyboard focus ring shows (app CSS).
  resolveFocusFrame: () => "",
  resolveTabActive: () => "lab-tl-tab-on",
};

/** The group and pane tab strips take CSS values, so they take the kit's variables directly. */
const STRIP: TilingGroupTabStripTheme = {
  background: "var(--tint)",
  borderColor: "var(--hair)",
  tabColor: "var(--mute)",
  tabHoverColor: "var(--ink2)",
  tabActiveColor: "var(--ink)",
  tabBackground: "transparent",
  tabActiveBackground: "var(--panel)",
  accent: "var(--ink2)",
  fontFamily: "var(--sans)",
  fontSize: "var(--fs-s)",
  radius: "var(--r-ctl)",
  controlColor: "var(--mute)",
  controlHoverColor: "var(--ink)",
};

const STYLE_VARIABLES = tilingStyleVariables({
  swapColor: "var(--blue)",
  swipeChipColor: "var(--active)",
  swipeChipText: "var(--ink)",
  swipeCardSurface: "var(--panel)",
  swipeCardText: "var(--ink)",
});

// ---------- layout ----------

/** A collapsed pane is its 26px title bar plus the pane's two 1px borders. */
const COLLAPSED_PX = 28;

const DESKTOP: TilingLayoutConfig = {
  gapPx: 6,
  handleSizePx: 6,
  minPaneSizePx: 96,
  collapsedExtentPx: COLLAPSED_PX,
  fold: { minPanePx: { width: 260, height: 96 }, spineSizePx: 18 },
};

const PHONE: TilingLayoutConfig = {
  gapPx: 4,
  handleSizePx: 4,
  minPaneSizePx: 96,
  collapsedExtentPx: COLLAPSED_PX,
  fold: { minPanePx: { width: 280, height: 120 }, spineSizePx: 16 },
};

const PHONE_QUERY = "(max-width: 640px)";

function useIsPhone(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = matchMedia(PHONE_QUERY);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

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
  kpis: { width: 0, height: 122 },
  curves: { width: 560, height: 300 },
  pools: { width: 420, height: 290 },
  ledger: { width: 460, height: 440 },
  activity: { width: 360, height: 208 },
};

const MIN_BOX: Readonly<Record<string, { widthPx?: number; heightPx?: number }>> = {
  kpis: { heightPx: 108 },
  curves: { widthPx: 280, heightPx: 150 },
  pools: { widthPx: 260, heightPx: 126 },
  ledger: { widthPx: 280, heightPx: 150 },
};

/** On a phone the KPIs wrap to two rows: their strip asks for that much. */
const PHONE_KPIS = { width: 0, height: 232 };

function fitted(size: { width: number; height: number }, config: TilingLayoutConfig, phone: boolean): TilingLayoutNode {
  return fitLayoutToContent(START, size, config, {
    natural: (tileId) => (phone && tileId === "kpis" ? PHONE_KPIS : (NATURAL[tileId] ?? { width: 0, height: 0 })),
    grows: (tileId, dimension) => !(tileId === "kpis" && dimension === "height"),
  }).layout;
}

/** The element's box, kept current. */
function useSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = (): void => {
      const width = Math.round(el.clientWidth);
      const height = Math.round(el.clientHeight);
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    read();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(read) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [ref]);
  return size;
}

// ---------- panes ----------

interface Filters {
  readonly pools: readonly PoolId[];
  readonly days: number;
  readonly end: number;
  readonly estimates: boolean;
}

function VendorMark(props: { vendor: VendorMarkId; size?: number }): ReactElement {
  const size = props.size ?? 14;
  return (
    <svg className="lab-vmark" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={VENDOR_SVG_PATHS[props.vendor]} fill="currentColor" />
    </svg>
  );
}

/** The figures the KPI cards and every pane's header summary read, from the live filters. */
function summarize(filters: Filters) {
  const { pools, days, end, estimates } = filters;
  const chosen = POOLS.filter((p) => pools.includes(p.id));
  const usages = chosen.map((pool) => poolUsage(pool, end));
  // Without estimates, today's figure (an estimate until it posts) stays out of the totals.
  const today = estimates ? 0 : chosen.reduce((sum, p) => sum + dailySpend(p.id, end), 0);
  const spent = usages.reduce((sum, u) => sum + u.spent, 0) - today;
  const projected = usages.reduce((sum, u) => sum + u.projected, 0);
  const cap = chosen.reduce((sum, p) => sum + p.cap, 0);
  const window = dailyTotals(pools, days, end);
  const avg = window.reduce((sum, d) => sum + d.total, 0) / Math.max(1, window.length);
  const pace = cap > 0 ? (projected / cap) * 100 : 0;
  return {
    chosen,
    spent,
    projected,
    cap,
    headroom: cap - projected,
    avg,
    pace,
    status: stateOf(pace),
    over: usages.filter((u) => u.state === "over").length,
    hot: usages.filter((u) => u.projectedPct >= WARN_PCT).length,
  };
}

type Summary = ReturnType<typeof summarize>;

function Kpis(props: { filters: Filters; summary: Summary }): ReactElement {
  const { days, end, estimates } = props.filters;
  const s = props.summary;
  const items = [
    {
      id: "spent",
      label: "Spend MTD",
      value: money(s.spent, 0),
      rows: [
        ["As of", shortDate(dateAt(end))],
        ["Pools", `${s.chosen.length} / ${POOLS.length}`],
      ],
    },
    {
      id: "projected",
      label: "Projected",
      value: estimates ? money(s.projected, 0) : "—",
      rows: [
        ["Monthly cap", money(s.cap, 0)],
        ["Cap pace", estimates ? `${s.pace.toFixed(1)}%` : "off"],
      ],
    },
    {
      id: "headroom",
      label: "Headroom",
      value: estimates ? money(s.headroom, 0) : "—",
      tone: estimates && s.headroom < 0 ? "red" : undefined,
      rows: [
        ["Over cap", String(s.over)],
        ["Status", estimates ? { calm: "Calm", watch: "Watch", over: "Over" }[s.status] : "off"],
      ],
    },
    {
      id: "avg",
      label: "Avg a day",
      value: money(s.avg),
      rows: [
        ["Window", `${days}d`],
        ["≥ 80%", `${s.hot} of ${s.chosen.length}`],
      ],
    },
  ];
  return (
    <div className="lab-kpis">
      {items.map((item) => (
        <div key={item.id} className="lab-kpi" data-kpi={item.id} data-tone={item.tone}>
          <div className="lab-kpi-top">
            <span className="lu-lbl">{item.label}</span>
            <span className="lab-kpi-value lu-num">{item.value}</span>
          </div>
          <dl className="lab-kpi-rows">
            {item.rows.map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd className="lu-num">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

function Curves(props: { filters: Filters }): ReactElement {
  const box = useRef<HTMLDivElement | null>(null);
  const { height } = useSize(box);
  return (
    <div ref={box} className="lab-tl-fill lab-chart-box">
      <CapTrendChart
        days={props.filters.days}
        visible={props.filters.pools}
        end={props.filters.end}
        height={Math.max(72, height - 38)}
        label="Cap utilization by day"
      />
    </div>
  );
}

function PoolsPane(props: { filters: Filters }): ReactElement {
  const { pools, end } = props.filters;
  const chosen = POOLS.filter((p) => pools.includes(p.id));
  const totals = dailyTotals(pools, 30, end);
  return (
    <div className="lab-tl-pools">
      <div className="lab-meters">
        {chosen.map((pool) => (
          <CapMeter key={pool.id} usage={poolUsage(pool, end)} />
        ))}
      </div>
      <div className="lab-tl-spark">
        <span className="lu-lbl">Last 30 days</span>
        <SparkBars data={totals} label="Daily spend, last 30 days" height={48} />
      </div>
    </div>
  );
}

type SortKey = "date" | "vendor" | "amount" | "status";

const STATUS_TONE: Readonly<Record<LedgerStatus, string | undefined>> = {
  posted: undefined,
  pending: "blue",
  estimate: undefined,
  over: "red",
};

/** The ledger's rows under the filters, newest first as the data comes. */
function filteredRows(filters: Filters): readonly LedgerRow[] {
  const { pools, end, estimates } = filters;
  return ledgerRows(end).filter(
    (row) => (row.pool === null || pools.includes(row.pool)) && (estimates || row.status !== "estimate"),
  );
}

function Ledger(props: { filters: Filters }): ReactElement {
  const { pools, end, estimates } = props.filters;
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "date", dir: -1 });
  const rows = useMemo(() => {
    const all = filteredRows({ pools, days: 0, end, estimates });
    const value = (row: LedgerRow): string | number =>
      sort.key === "amount"
        ? row.amount
        : sort.key === "vendor"
          ? row.vendor
          : sort.key === "status"
            ? row.status
            : row.date;
    return [...all].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      return (x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1) * sort.dir;
    });
  }, [pools, end, estimates, sort]);
  const header = (key: SortKey, label: string, align?: "end"): ReactElement => {
    const on = sort.key === key;
    return (
      <th aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"} data-align={align}>
        <button
          type="button"
          className="lab-th-btn"
          onClick={() =>
            setSort({ key, dir: on ? (sort.dir === 1 ? -1 : 1) : key === "amount" || key === "date" ? -1 : 1 })
          }
        >
          {label}
          <span className="lab-th-arrow" data-dir={on ? sort.dir : undefined} aria-hidden="true">
            <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true">
              <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </span>
        </button>
      </th>
    );
  };
  return (
    <div className="lab-ledger-wrap">
      <table className="lab-ledger">
        <thead>
          <tr>
            {header("date", "Date")}
            {header("vendor", "Vendor")}
            <th>Item</th>
            {header("amount", "Amount", "end")}
            {header("status", "Status")}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-status={row.status}>
              <td className="lu-mono">{shortDate(row.date)}</td>
              <td>
                <span className="lab-vendor">
                  <VendorMark vendor={row.vendor} />
                  {row.vendor === "local" ? "Local" : (POOLS.find((p) => p.id === row.pool)?.label ?? row.vendor)}
                </span>
              </td>
              <td className="lab-ledger-item">{row.item}</td>
              <td className="lu-num">
                <span className={row.status === "estimate" ? "lu-est" : undefined}>{money(row.amount)}</span>
              </td>
              <td>
                <span className="lu-chip" data-tone={STATUS_TONE[row.status]}>
                  {STATUS_LABEL[row.status]}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface ActivityEvent {
  readonly id: string;
  readonly date: string;
  readonly vendor: VendorMarkId;
  readonly text: string;
  /** What the event is about: a posting's day, or the pool's projected month for a threshold crossing. */
  readonly amount: number;
  readonly tone?: string;
}

/** Threshold crossings and postings of the chosen pools over the last two weeks, newest first. */
function activityEvents(pools: readonly PoolId[], end: number): readonly ActivityEvent[] {
  const out: ActivityEvent[] = [];
  for (let back = 0; back < 14 && out.length < 9; back++) {
    const i = end - back;
    for (const pool of POOLS.filter((p) => pools.includes(p.id))) {
      const before = poolUsage(pool, i - 1).projectedPct;
      const now = poolUsage(pool, i);
      if (before < 100 && now.projectedPct >= 100)
        out.push({
          id: `${i}-${pool.id}-over`,
          date: dateAt(i),
          vendor: pool.vendor,
          text: `${pool.label} pace crossed its cap`,
          amount: now.projected,
          tone: "red",
        });
      else if (before < WARN_PCT && now.projectedPct >= WARN_PCT)
        out.push({
          id: `${i}-${pool.id}-warn`,
          date: dateAt(i),
          vendor: pool.vendor,
          text: `${pool.label} pace passed 80%`,
          amount: now.projected,
          tone: "orange",
        });
      else if (back % 4 === 0)
        out.push({
          id: `${i}-${pool.id}-post`,
          date: dateAt(i),
          vendor: pool.vendor,
          text: `${pool.label} posted`,
          amount: dailySpend(pool.id, i),
        });
    }
  }
  return out;
}

function Activity(props: { filters: Filters }): ReactElement {
  const { pools, end } = props.filters;
  const events = useMemo(() => activityEvents(pools, end), [pools, end]);
  return (
    <ol className="lab-activity">
      {events.map((event) => (
        <li key={event.id} data-tone={event.tone}>
          <span className="lab-activity-dot" aria-hidden="true" />
          <span className="lab-activity-date lu-mono">{shortDate(event.date)}</span>
          <VendorMark vendor={event.vendor} size={12} />
          <span className="lab-activity-text">{event.text}</span>
          <span className="lab-activity-amount lu-num">{money(event.amount)}</span>
        </li>
      ))}
    </ol>
  );
}

// ---------- pane chrome: one calm 26px title bar per pane, its actions shown on hover or focus ----------

/** Each pane's quiet summary on the right of its title bar, from the live filtered data. */
const PaneMeta = createContext<Readonly<Record<string, string>>>({});

function Glyph(props: { d: string }): ReactElement {
  return (
    <svg
      viewBox="0 0 12 12"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      aria-hidden="true"
    >
      <path d={props.d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const GLYPH = {
  pick: "M2.5 2.5h7v7h-7z",
  picked: "M2.5 2.5h7v7h-7zM4.2 6.1 5.5 7.4 7.9 4.6",
  group: "M1.8 1.8h3.4v3.4H1.8zM6.8 6.8h3.4v3.4H6.8zM5.2 3.5h1.3v3.3",
  collapse: "M2.5 4.5 6 8l3.5-3.5",
  expand: "M2.5 7.5 6 4l3.5 3.5",
  maximize: "M2.2 5V2.2H5M7 2.2h2.8V5M9.8 7v2.8H7M5 9.8H2.2V7",
  restore: "M4.5 1.8v2.7H1.8M7.5 1.8v2.7h2.7M7.5 10.2V7.5h2.7M4.5 10.2V7.5H1.8",
} as const;

function PaneActions(props: { args: TilingRenderTileProps; title: string }): ReactElement {
  const { args, title } = props;
  const grouped = Boolean(args.group);
  const groupAction = args.isMultiSelected ? args.multiSelectionAction : null;
  const canGroup = groupAction?.kind === "group" || groupAction?.kind === "add-to-group";
  return (
    <span className="lab-tl-btns">
      {args.isMultiSelected && groupAction ? (
        <TilingPaneAction
          className="lab-tl-btn lab-tl-btn-group"
          aria-disabled={canGroup ? undefined : true}
          title={canGroup ? "Group the picked panes (Alt+G)" : "Several groups are picked; groups never merge"}
          aria-label="Group the picked panes"
          onClick={() => {
            if (canGroup) args.onGroupMultiSelection(args.leafId);
          }}
        >
          <Glyph d={GLYPH.group} />
        </TilingPaneAction>
      ) : null}
      {args.isMultiSelectGroupingEnabled ? (
        <TilingPaneAction
          className="lab-tl-btn lab-tl-btn-pick"
          title={args.isMultiSelected ? "Unpick" : "Pick for grouping (Alt+click)"}
          aria-label={args.isMultiSelected ? `Unpick ${title}` : `Pick ${title} for grouping`}
          aria-pressed={args.isMultiSelected}
          onClick={() => args.onToggleMultiSelect()}
        >
          <Glyph d={args.isMultiSelected ? GLYPH.picked : GLYPH.pick} />
        </TilingPaneAction>
      ) : null}
      {args.isCollapseEnabled && !grouped ? (
        <TilingPaneAction
          className="lab-tl-btn"
          aria-disabled={args.canToggleCollapse ? undefined : true}
          title={args.isCollapsed ? `Expand ${title}` : `Collapse ${title}`}
          aria-label={args.isCollapsed ? `Expand ${title}` : `Collapse ${title}`}
          aria-expanded={!args.isCollapsed}
          onClick={() => {
            if (args.canToggleCollapse) args.onToggleCollapse();
          }}
        >
          <Glyph d={args.isCollapsed ? GLYPH.expand : GLYPH.collapse} />
        </TilingPaneAction>
      ) : null}
      {args.isMaximizeEnabled ? (
        <TilingPaneAction
          className="lab-tl-btn"
          title={args.isMaximized ? "Restore the layout (Esc)" : `Maximize ${title}`}
          aria-label={args.isMaximized ? `Restore ${title}` : `Maximize ${title}`}
          aria-pressed={args.isMaximized}
          onClick={() => args.onToggleMaximize()}
        >
          <Glyph d={args.isMaximized ? GLYPH.restore : GLYPH.maximize} />
        </TilingPaneAction>
      ) : null}
    </span>
  );
}

/** One pane: its root, the drag-to-swap title bar (title left, summary right, actions on hover), and the body. */
function Pane(props: { args: TilingRenderTileProps }): ReactElement {
  const { args } = props;
  const meta = useContext(PaneMeta)[args.tile.id];
  const title = String(args.tile.title);
  const cls = ["lab-tl-pane"];
  if (args.group) cls.push("lab-tl-grouped");
  if (args.isCollapsed) cls.push("lab-tl-collapsed");
  if (args.isMaximized) cls.push("lab-tl-maximized");
  // hypr-tiling owns the source pane's look (dragChrome.sourcePane); dimming it here would wash out the lifted bar.
  if (args.isDragSource) cls.push("lab-tl-held");
  if (args.isInvalidDrop) cls.push("lab-tl-invalid");
  if (args.isMultiSelected) cls.push("lab-tl-picked");
  return (
    <TilingPaneRoot pane={args} className={cls.join(" ")} data-pane={args.tile.id}>
      <TilingDragHandle
        pane={args}
        className="lu-panel-head lab-tl-head"
        data-tile-handle={args.tile.id}
        title="Drag title to swap"
      >
        <TilingPaneTitleBarContent className="lab-tl-slot">
          <span className="lu-lbl lab-tl-title">{title}</span>
          {meta ? <span className="lab-tl-head-meta lu-num">{meta}</span> : null}
        </TilingPaneTitleBarContent>
        <PaneActions args={args} title={title} />
      </TilingDragHandle>
      <TilingPaneBody pane={args} className="lab-tl-body">
        {args.tile.content}
      </TilingPaneBody>
    </TilingPaneRoot>
  );
}

const renderTile = (args: TilingRenderTileProps): ReactElement => <Pane args={args} />;

// ---------- the exploration ----------

const POOL_FILTER = [
  { value: "all", label: "All pools" },
  ...POOLS.map((pool) => ({ value: pool.id, label: pool.label })),
] as const;

type PoolFilter = (typeof POOL_FILTER)[number]["value"];

export function TilingDashboard(): ReactElement {
  const phone = useIsPhone();
  const config = phone ? PHONE : DESKTOP;
  const [poolFilter, setPoolFilter] = useState<PoolFilter>("all");
  const [period, setPeriod] = useState<Period>("30");
  const [asOf, setAsOf] = useState(AS_OF);
  const [estimates, setEstimates] = useState(true);
  const frame = useRef<HTMLDivElement | null>(null);
  const size = useSize(frame);
  const [start, setStart] = useState<TilingLayoutNode | null>(null);
  const [layout, setLayout] = useState<TilingLayoutNode>(START);
  const [maximized, setMaximized] = useState<string | null>(null);

  // The start layout: fitted to the frame the first time it has a size.
  useLayoutEffect(() => {
    if (start || size.width === 0 || size.height === 0) return;
    const next = fitted(size, config, phone);
    setStart(next);
    setLayout(next);
  }, [start, size, config, phone]);

  const end = indexOf(asOf && asOf >= EARLIEST_AS_OF && asOf <= AS_OF ? asOf : AS_OF);
  const filters: Filters = {
    pools: poolFilter === "all" ? POOLS.map((p) => p.id) : [poolFilter],
    days: Number(period),
    end,
    estimates,
  };

  const summary = summarize(filters);
  const meta: Record<string, string> = {
    kpis: `${money(summary.spent, 0)} MTD${estimates ? ` · ${money(summary.projected, 0)} proj` : ""}`,
    curves: `${filters.days}d · % of cap`,
    pools: `${money(summary.spent, 0)} / ${money(summary.cap, 0)}`,
    ledger: `${filteredRows(filters).length} rows · sort`,
    activity: `${activityEvents(filters.pools, end).length} events`,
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
  ];

  const least = {
    width: Math.round(measureLayoutLeastExtent(layout, "horizontal", config, { tiles })),
    height: Math.round(measureLayoutLeastExtent(layout, "vertical", config, { tiles })),
  };
  const diverged = start !== null && (maximized !== null || !layoutsEquivalent(layout, start));

  return (
    <div className="lab-specimen lab-tl" data-tiling-dashboard="">
      <div className="lab-tl-toolbar" data-tl-toolbar="">
        <Select<PoolFilter>
          aria-label="Pool"
          size="sm"
          value={poolFilter}
          options={POOL_FILTER.map((o) => ({ value: o.value, label: o.label }))}
          onChange={setPoolFilter}
        />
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
          <a
            href="https://hypr-tiling.n-uf.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="lu-btn lab-tl-hypr-link"
            data-variant="ghost"
            title="Tiling engine: @n-uf/hypr-tiling"
          >
            @n-uf/hypr-tiling <span aria-hidden="true">↗</span>
          </a>
          <button
            type="button"
            className="lu-btn lab-tl-reset"
            disabled={!diverged}
            onClick={() => {
              const next = fitted(size, config, phone);
              setStart(next);
              setLayout(next);
              setMaximized(null);
            }}
          >
            Reset layout
          </button>
        </span>
      </div>
      <div ref={frame} className="lab-tl-frame" style={STYLE_VARIABLES}>
        {start ? (
          <PaneMeta.Provider value={meta}>
            <TilingRenderer
              layout={layout}
              onLayoutChange={setLayout}
              tiles={tiles}
              config={config}
              theme={LEDGER_THEME}
              renderTile={renderTile}
              maximizedLeafId={maximized}
              onMaximizedLeafChange={setMaximized}
              interaction={{
                // Collapse and maximize in each title bar; the pin and grow-toward controls stay off here.
                paneTitleBarControls: { sizing: false, acquireSpace: false, collapse: true },
                grouping: { enable: !phone, groupTabStrip: { theme: STRIP } },
                // The pane tabs show only while one pane is maximized, to switch between them.
                paneSwitching: { showTabStrip: "maximized", tabStrip: { theme: STRIP } },
              }}
            />
          </PaneMeta.Provider>
        ) : null}
      </div>
      <div className="lab-tl-status" data-tl-status="">
        <span className="lab-tl-status-left lu-mono">
          As of {shortDate(dateAt(end))} · {summary.chosen.length} pool{summary.chosen.length === 1 ? "" : "s"} ·{" "}
          <span data-least={`${least.width}x${least.height}`}>
            {least.width}×{least.height} min · {size.width}×{size.height}
          </span>
        </span>
        <span className="lab-tl-status-right">Drag title to swap · Alt+G group · Esc restore</span>
      </div>
    </div>
  );
}
