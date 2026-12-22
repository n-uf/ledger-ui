// A live dashboard on @n-uf/hypr-tiling's TilingRenderer, drawn with the kit's tokens: a filter toolbar of kit controls
// above a bounded workspace of five panes. The start ratios come from fitLayoutToContent (each pane's natural size),
// and measureLayoutLeastExtent gives the least size the layout works at. The private showcase may use the tiling
// package; the published @n-uf/ledger-ui never imports it (packages/ledger-ui/test/boundaries.test.ts holds that).

import {
  fitLayoutToContent,
  layoutsEquivalent,
  measureLayoutLeastExtent,
  resolveTilingTheme,
  type TilingGroupTabStripTheme,
  type TilingLayoutConfig,
  type TilingLayoutNode,
  TilingRenderer,
  type TilingTheme,
  type TilingTile,
  tilingStyleVariables,
} from "@n-uf/hypr-tiling";
import { Checkbox, DateInput, Select } from "@n-uf/ledger-ui/controls";
import { VENDOR_SVG_PATHS, type VendorMarkId } from "@n-uf/ledger-ui/foundations";
import {
  type ReactElement,
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Readout, Specimen } from "../ui.tsx";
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
    dropTarget: "lab-tl-target",
  },
  group: { frame: "lab-tl-group" },
  fold: { spine: "lab-tl-spine", spineEnabled: "lab-tl-spine-live" },
  resolvePaneAccentSurface: () => "",
  resolveAccentText: () => "lab-tl-accent",
  resolveFocusFrame: () => "lab-tl-focus-frame",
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
    ratio: 0.58,
    first: {
      kind: "split",
      id: "left",
      axis: "vertical",
      ratio: 0.55,
      first: { kind: "leaf", id: "curves", tileId: "curves" },
      second: { kind: "leaf", id: "pools", tileId: "pools" },
    },
    second: {
      kind: "split",
      id: "right",
      axis: "vertical",
      ratio: 0.6,
      first: { kind: "leaf", id: "ledger", tileId: "ledger" },
      second: { kind: "leaf", id: "activity", tileId: "activity" },
    },
  },
};

/** What each pane would like, title bar included; the KPI strip keeps its height, the rest share the room. */
const NATURAL: Readonly<Record<string, { width: number; height: number }>> = {
  kpis: { width: 0, height: 124 },
  curves: { width: 560, height: 300 },
  pools: { width: 420, height: 250 },
  ledger: { width: 460, height: 300 },
  activity: { width: 360, height: 170 },
};

const MIN_BOX: Readonly<Record<string, { widthPx?: number; heightPx?: number }>> = {
  kpis: { heightPx: 108 },
  curves: { widthPx: 280, heightPx: 170 },
  pools: { widthPx: 260, heightPx: 150 },
  ledger: { widthPx: 280, heightPx: 150 },
};

/** On a phone the KPIs wrap to two rows: their strip asks for that much. */
const PHONE_KPIS = { width: 0, height: 196 };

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

function Kpis(props: { filters: Filters }): ReactElement {
  const { pools, days, end, estimates } = props.filters;
  const chosen = POOLS.filter((p) => pools.includes(p.id));
  const usages = chosen.map((pool) => poolUsage(pool, end));
  // Without estimates, today's figure (an estimate until it posts) stays out of the totals.
  const today = estimates ? 0 : chosen.reduce((sum, p) => sum + dailySpend(p.id, end), 0);
  const spent = usages.reduce((sum, u) => sum + u.spent, 0) - today;
  const projected = usages.reduce((sum, u) => sum + u.projected, 0);
  const cap = chosen.reduce((sum, p) => sum + p.cap, 0);
  const headroom = cap - projected;
  const window = dailyTotals(pools, days, end);
  const avg = window.reduce((sum, d) => sum + d.total, 0) / Math.max(1, window.length);
  const hot = usages.filter((u) => u.projectedPct >= WARN_PCT).length;
  const items = [
    { id: "spent", label: "Spend, month to date", value: money(spent, 0), note: `${shortDate(dateAt(end))}` },
    {
      id: "projected",
      label: "Projected, month end",
      value: estimates ? money(projected, 0) : "—",
      note: estimates ? `of ${money(cap, 0)} cap` : "estimates off",
    },
    {
      id: "headroom",
      label: "Headroom",
      value: estimates ? money(headroom, 0) : "—",
      note: estimates ? (headroom < 0 ? "over cap" : "left at this pace") : "estimates off",
      tone: estimates && headroom < 0 ? "red" : undefined,
    },
    { id: "avg", label: `Average a day, ${days}d`, value: money(avg), note: `${hot} of ${chosen.length} pools ≥ 80%` },
  ];
  return (
    <div className="lab-kpis">
      {items.map((item) => (
        <div key={item.id} className="lab-kpi" data-kpi={item.id} data-tone={item.tone}>
          <span className="lu-lbl">{item.label}</span>
          <span className="lab-kpi-value lu-num">{item.value}</span>
          <span className="lab-kpi-note">{item.note}</span>
        </div>
      ))}
    </div>
  );
}

function Curves(props: { filters: Filters }): ReactElement {
  const box = useRef<HTMLDivElement | null>(null);
  const { height } = useSize(box);
  return (
    <div ref={box} className="lab-tl-fill">
      <CapTrendChart
        days={props.filters.days}
        visible={props.filters.pools}
        end={props.filters.end}
        height={Math.max(110, height - 30)}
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

function Ledger(props: { filters: Filters }): ReactElement {
  const { pools, end, estimates } = props.filters;
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "date", dir: -1 });
  const rows = useMemo(() => {
    const all = ledgerRows(end).filter(
      (row) => (row.pool === null || pools.includes(row.pool)) && (estimates || row.status !== "estimate"),
    );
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

function Activity(props: { filters: Filters }): ReactElement {
  const { pools, end } = props.filters;
  const events = useMemo(() => {
    const out: { id: string; date: string; vendor: VendorMarkId; text: string; tone?: string }[] = [];
    for (let back = 0; back < 14 && out.length < 9; back++) {
      const i = end - back;
      for (const pool of POOLS.filter((p) => pools.includes(p.id))) {
        const before = poolUsage(pool, i - 1).projectedPct;
        const now = poolUsage(pool, i).projectedPct;
        if (before < 100 && now >= 100)
          out.push({
            id: `${i}-${pool.id}-over`,
            date: dateAt(i),
            vendor: pool.vendor,
            text: `${pool.label} pace crossed its cap`,
            tone: "red",
          });
        else if (before < WARN_PCT && now >= WARN_PCT)
          out.push({
            id: `${i}-${pool.id}-warn`,
            date: dateAt(i),
            vendor: pool.vendor,
            text: `${pool.label} pace passed 80%`,
            tone: "orange",
          });
        else if (back % 4 === 0)
          out.push({
            id: `${i}-${pool.id}-post`,
            date: dateAt(i),
            vendor: pool.vendor,
            text: `${pool.label} posted ${money(dailySpend(pool.id, i))}`,
          });
      }
    }
    return out;
  }, [pools, end]);
  return (
    <ol className="lab-activity">
      {events.map((event) => (
        <li key={event.id} data-tone={event.tone}>
          <span className="lab-activity-dot" aria-hidden="true" />
          <span className="lab-activity-date lu-mono">{shortDate(event.date)}</span>
          <VendorMark vendor={event.vendor} size={12} />
          <span className="lab-activity-text">{event.text}</span>
        </li>
      ))}
    </ol>
  );
}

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

  const tiles: TilingTile[] = [
    {
      id: "kpis",
      title: "KPIs",
      description: "Month to date, pace and headroom",
      content: <Kpis filters={filters} />,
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
    <Specimen
      knobs={
        <>
          <Readout label="Least size">
            <span data-least={`${least.width}x${least.height}`}>
              {least.width} × {least.height}px
            </span>
          </Readout>
          <Readout label="Frame">
            <span>
              {size.width} × {size.height}px
            </span>
          </Readout>
        </>
      }
    >
      <div className="lab-tl" data-tiling-dashboard="">
        <div className="lab-toolbar lu-panel lab-tl-toolbar" data-tl-toolbar="">
          <span className="lu-lbl">Filters</span>
          <Select<PoolFilter>
            aria-label="Pool"
            size="sm"
            value={poolFilter}
            options={POOL_FILTER.map((o) => ({ value: o.value, label: o.label }))}
            onChange={setPoolFilter}
          />
          <PeriodSwitch value={period} onChange={setPeriod} />
          <DateInput
            aria-label="As of"
            size="sm"
            value={asOf}
            onChange={(v) => setAsOf(v || AS_OF)}
            today={AS_OF}
            allowClear={false}
          />
          <Checkbox label="Estimates" checked={estimates} onChange={setEstimates} />
          <button
            type="button"
            className="lu-btn lab-tl-reset"
            data-variant="ghost"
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
        </div>
        <div ref={frame} className="lab-tl-frame" style={STYLE_VARIABLES}>
          {start ? (
            <TilingRenderer
              layout={layout}
              onLayoutChange={setLayout}
              tiles={tiles}
              config={config}
              theme={LEDGER_THEME}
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
          ) : null}
        </div>
        <p className="lab-note">
          Drag a title bar to swap panes, drag a gutter to resize, collapse Activity from its title bar, maximize a pane
          (Escape restores), select panes with Alt and press Alt+G to group them as tabs. Under 640px the workspace
          folds: the pane in focus stays open and the others become spines. Sample data.
        </p>
      </div>
    </Specimen>
  );
}
