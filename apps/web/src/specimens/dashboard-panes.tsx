// The tiling dashboard's panes, one component each. They read the toolbar's filters through dashboard-model.ts and draw
// with the kit's tokens: dense inner cards, 22–24px rows, tabular figures and quiet proportional bars. Five make the
// Overview workspace (KPIs, Cap curves, Pools & 30d, Ledger, Activity), three the Rollups workspace (Pool rollups, Share
// mix, Daily spend) and two the Fleet workspace (Cap headroom, Posting mix).

import { Segmented } from "@n-uf/ledger-ui/controls";
import { type ReactElement, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CapMeter, CapTrendChart, SparkBars, scrub } from "./charts.tsx";
import {
  type ActivityEvent,
  activityEvents,
  CATEGORY_OF_ITEM,
  type Filters,
  filteredRows,
  type Hue,
  peakCap,
  poolLabel,
  REPO_OF_ITEM,
  rollups,
  runways,
  type Share,
  STATUS_HUE,
  STATUS_ORDER,
  STATUS_SHORT,
  type Summary,
  shares,
  spendBasis,
  statusMix,
} from "./dashboard-model.ts";
import {
  dailyTotals,
  dateAt,
  type DayTotal,
  dayDate,
  type LedgerRow,
  type LedgerStatus,
  money,
  POOLS,
  type Pool,
  poolUsage,
  rollingPct,
  STATE_LABEL,
  STATUS_LABEL,
  shortDate,
} from "./ledger-data.ts";
import { POOL_MARK_PATHS, type PoolMarkId } from "./pool-marks.ts";

/** The element's box, kept current. */
export function useSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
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

export function PoolMark(props: { mark: PoolMarkId; size?: number }): ReactElement {
  const size = props.size ?? 14;
  return (
    <svg className="lab-vmark" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={POOL_MARK_PATHS[props.mark]} fill="currentColor" />
    </svg>
  );
}

const POOL_HUE: Readonly<Record<string, Hue>> = { burst: "s1", fleet: "s2", edge: "s3", local: "mute" };
const percent0 = (value: number): string => `${Math.round(value)}%`;

function Dot(props: { hue: Hue }): ReactElement {
  return <span className="lab-dot" data-hue={props.hue} aria-hidden="true" />;
}

/** A proportional bar: each part as wide as its share. */
function Bar(props: {
  parts: readonly { key: string; pct: number; hue: Hue; title: string }[];
  label: string;
}): ReactElement {
  return (
    <span className="lab-mixbar" role="img" aria-label={props.label}>
      {props.parts
        .filter((part) => part.pct > 0)
        .map((part) => (
          <span key={part.key} data-hue={part.hue} title={part.title} style={{ width: `${part.pct}%` }} />
        ))}
    </span>
  );
}

/** A 16px strip of miniature bars on a hairline baseline, with a quiet caption on the right. */
function Micro(props: { values: readonly number[]; caption: string }): ReactElement {
  const { values } = props;
  const max = Math.max(1e-9, ...values);
  const slot = 100 / Math.max(1, values.length);
  const gap = Math.min(0.7, slot * 0.28);
  return (
    <div className="lab-micro">
      <svg className="lab-micro-plot" viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true">
        {values.map((value, i) => {
          const h = Math.max(1, (value / max) * 13);
          return (
            <rect
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length strip of bars, never reordered
              key={i}
              x={i * slot + gap / 2}
              y={15 - h}
              width={slot - gap}
              height={h}
              data-last={i === values.length - 1 ? "" : undefined}
            />
          );
        })}
        <line x1="0" x2="100" y1="15.5" y2="15.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="lab-micro-cap">{props.caption}</span>
    </div>
  );
}

// ---------- KPIs ----------

export function Kpis(props: { filters: Filters; summary: Summary }): ReactElement {
  const { pools, days, end, estimates } = props.filters;
  const s = props.summary;
  const rows = useMemo(() => filteredRows(props.filters), [props.filters]);
  const mix = statusMix(rows);
  const window = dailyTotals(pools, days, end);
  const dayOfMonth = Number(dateAt(end).slice(8, 10));
  const mtd = dailyTotals(pools, dayOfMonth, end).reduce<number[]>((acc, d) => {
    acc.push((acc[acc.length - 1] ?? 0) + d.total);
    return acc;
  }, []);
  const paceSeries = window.map((_, k) => {
    const i = end - (window.length - 1) + k;
    const cap = s.chosen.reduce((sum, p) => sum + p.cap, 0) || 1;
    return s.chosen.reduce((sum, p) => sum + rollingPct(p, i) * p.cap, 0) / cap;
  });
  const avgSeries = window.map((_, k) => {
    const from = Math.max(0, k - 6);
    const part = window.slice(from, k + 1);
    return part.reduce((sum, d) => sum + d.total, 0) / part.length;
  });
  const count = (status: LedgerStatus): number => mix.find((m) => m.status === status)?.count ?? 0;
  const cards: readonly {
    id: string;
    label: string;
    value: string;
    tone?: string;
    rows?: readonly (readonly [string, string])[];
    chips?: ReactElement;
    micro: ReactElement;
  }[] = [
    {
      id: "spent",
      label: "Spend MTD",
      value: money(s.spent, 0),
      rows: [
        ["As of", shortDate(dateAt(end))],
        ["Pools", `${s.chosen.length} / ${POOLS.length}`],
      ],
      micro: <Micro values={window.map((d) => d.total)} caption={`${days}d daily $`} />,
    },
    {
      id: "projected",
      label: "Projected",
      value: estimates ? money(s.projected, 0) : "—",
      rows: [
        ["Monthly cap", money(s.cap, 0)],
        ["Cap pace", estimates ? `${s.pace.toFixed(1)}%` : "off"],
      ],
      micro: <Micro values={paceSeries} caption="cap pace %" />,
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
      micro: <Micro values={mtd} caption="MTD $" />,
    },
    {
      id: "avg",
      label: "Avg / day",
      value: money(s.avg),
      rows: [
        ["Window", `${days}d`],
        ["≥ 80%", `${s.hot} of ${s.chosen.length}`],
      ],
      micro: <Micro values={avgSeries} caption="daily avg" />,
    },
    {
      id: "status",
      label: "Status mix",
      value: String(rows.length),
      chips: (
        <span className="lab-kpi-chips">
          <span className="lu-chip" data-tone="red">
            Over cap: {count("over")}
          </span>
          <span className="lu-chip" data-tone="blue">
            Pending: {count("pending")}
          </span>
          <span className="lu-chip">Estimate: {count("estimate")}</span>
        </span>
      ),
      micro: (
        <div className="lab-micro">
          <Bar
            label="Ledger lines by status"
            parts={mix.map((m) => ({
              key: m.status,
              pct: m.pct,
              hue: STATUS_HUE[m.status],
              title: `${STATUS_LABEL[m.status]}: ${m.count}`,
            }))}
          />
          <span className="lab-micro-cap">lines</span>
        </div>
      ),
    },
  ];
  return (
    <div className="lab-kpis-host">
      <div className="lab-kpis">
        {cards.map((card) => (
          <div key={card.id} className="lab-kpi" data-kpi={card.id} data-tone={card.tone}>
            <div className="lab-kpi-top">
              <span className="lu-lbl">{card.label}</span>
              <span className="lab-kpi-value lu-num">{card.value}</span>
            </div>
            {card.chips ?? (
              <dl className="lab-kpi-rows">
                {card.rows?.map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd className="lu-num">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {card.micro}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Cap curves ----------

type CurveMode = "cap" | "daily";

const CURVE_MODES = [
  { value: "cap", label: "Cap %" },
  { value: "daily", label: "Daily $" },
] as const;

export function Curves(props: { filters: Filters }): ReactElement {
  const { filters } = props;
  const [mode, setMode] = useState<CurveMode>("cap");
  const box = useRef<HTMLDivElement | null>(null);
  const { height } = useSize(box);
  const peak = peakCap(filters);
  const window = dailyTotals(filters.pools, filters.days, filters.end);
  const peakDay = window.reduce((best, d) => (d.total > best.total ? d : best), window[0]!);
  const usages = POOLS.filter((p) => filters.pools.includes(p.id)).map((pool) => poolUsage(pool, filters.end));
  return (
    <div className="lab-curves">
      <div className="lab-curves-head">
        <Segmented<CurveMode>
          aria-label="Chart mode"
          size="sm"
          value={mode}
          options={CURVE_MODES.map((m) => ({ value: m.value, label: m.label }))}
          onChange={setMode}
        />
        <span className="lab-curves-peak lu-num">
          {mode === "cap" && peak
            ? `Peak ${peak.pct.toFixed(1)}% · ${peak.pool.label} · ${shortDate(peak.date)}`
            : peakDay
              ? `Peak day ${money(peakDay.total)} · ${shortDate(peakDay.date)}`
              : ""}
        </span>
      </div>
      <div ref={box} className="lab-chart-box lab-curves-plot">
        {mode === "cap" ? (
          <CapTrendChart
            days={filters.days}
            visible={filters.pools}
            end={filters.end}
            height={Math.max(72, height - 38)}
            label="Cap utilization by day"
          />
        ) : (
          <SparkBars
            data={window}
            label={`Daily spend, last ${filters.days} days`}
            height={Math.max(56, height - 44)}
          />
        )}
      </div>
      <div className="lab-curves-tiles">
        {usages.map((u) => (
          <div key={u.pool.id} className="lab-curves-tile" data-slot={u.pool.slot}>
            <span className="lu-lbl">{u.pool.label}</span>
            <span className="lu-num">
              {money(u.spent, 0)} <span className="lab-muted">({percent0(u.pct)})</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Pools & 30d ----------

function MixRow(props: { label: string; parts: readonly Share[] | readonly MixPart[] }): ReactElement {
  const parts = props.parts as readonly MixPart[];
  const top = parts.reduce((best, part) => (part.pct > best.pct ? part : best), parts[0]!);
  return (
    <div className="lab-mixrow">
      <span className="lu-lbl">{props.label}</span>
      <Bar
        label={`${props.label} share`}
        parts={parts.map((part) => ({
          key: part.key,
          pct: part.pct,
          hue: part.hue,
          title: `${part.label}: ${percent0(part.pct)}`,
        }))}
      />
      <span className="lab-mixtop">
        {top ? (
          <>
            {top.label} <span className="lu-num">{percent0(top.pct)}</span>
          </>
        ) : null}
      </span>
    </div>
  );
}

interface MixPart {
  readonly key: string;
  readonly label: string;
  readonly pct: number;
  readonly hue: Hue;
}

export function PoolsPane(props: { filters: Filters }): ReactElement {
  const { pools, end } = props.filters;
  const chosen = POOLS.filter((p) => pools.includes(p.id));
  const totals = dailyTotals(pools, 30, end);
  const rows = useMemo(() => filteredRows(props.filters), [props.filters]);
  const byPool = shares(
    rows,
    (row) => row.pool ?? "local",
    (key) => POOLS.find((p) => p.id === key)?.label ?? "Local",
    4,
    (key) => POOL_HUE[key] ?? "mute",
  );
  const byStatus: readonly MixPart[] = statusMix(rows).map((m) => ({
    key: m.status,
    label: STATUS_LABEL[m.status],
    pct: m.pct,
    hue: STATUS_HUE[m.status],
  }));
  const byCategory = shares(
    rows,
    (row) => CATEGORY_OF_ITEM[row.item] ?? "Other",
    (key) => key,
    4,
  );
  return (
    <div className="lab-tl-pools">
      <div className="lab-meters">
        {chosen.map((pool) => (
          <CapMeter key={pool.id} usage={poolUsage(pool, end)} />
        ))}
      </div>
      <div className="lab-mix">
        <MixRow label="Pool" parts={byPool} />
        <MixRow label="Status" parts={byStatus} />
        <MixRow label="Category" parts={byCategory} />
      </div>
      <div className="lab-tl-spark">
        <DailySpendChart data={totals} pools={chosen} label="Daily spend, last 30 days" heading="Last 30 days" />
      </div>
    </div>
  );
}

// ---------- Ledger ----------

type SortKey = "date" | "pool" | "amount" | "status";

const STATUS_TONE: Readonly<Record<LedgerStatus, string | undefined>> = {
  posted: undefined,
  pending: "blue",
  estimate: undefined,
  over: "red",
};

export function Ledger(props: { filters: Filters }): ReactElement {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "date", dir: -1 });
  const { filters } = props;
  const rows = useMemo(() => {
    const all = filteredRows(filters);
    const value = (row: LedgerRow): string | number =>
      sort.key === "amount"
        ? row.amount
        : sort.key === "pool"
          ? row.mark
          : sort.key === "status"
            ? row.status
            : row.date;
    return [...all].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      return (x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1) * sort.dir;
    });
  }, [filters, sort]);
  const mix = statusMix(rows);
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
    <div className="lab-ledger-pane">
      <div className="lab-ledger-dist" data-ledger-dist="">
        <Bar
          label="Ledger lines by status"
          parts={mix.map((m) => ({
            key: m.status,
            pct: m.pct,
            hue: STATUS_HUE[m.status],
            title: `${STATUS_LABEL[m.status]}: ${m.count} of ${rows.length}`,
          }))}
        />
        <span className="lab-ledger-dist-text">
          {mix
            .filter((m) => m.count > 0)
            .map((m) => `${percent0(m.pct)} ${STATUS_SHORT[m.status]}`)
            .join(" · ")}
        </span>
      </div>
      <div className="lab-ledger-wrap">
        <table className="lab-ledger">
          <thead>
            <tr>
              {header("date", "Date")}
              {header("pool", "Pool")}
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
                  <span className="lab-poolcell">
                    <PoolMark mark={row.mark} />
                    {poolLabel(row)}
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
    </div>
  );
}

// ---------- Activity ----------

export function Activity(props: { filters: Filters }): ReactElement {
  const { pools, end } = props.filters;
  const events: readonly ActivityEvent[] = useMemo(() => activityEvents(pools, end), [pools, end]);
  return (
    <ol className="lab-activity">
      {events.map((event) => (
        <li key={event.id} data-tone={event.tone}>
          <span className="lab-activity-dot" aria-hidden="true" />
          <span className="lab-activity-date lu-mono">{shortDate(event.date)}</span>
          <PoolMark mark={event.mark} size={12} />
          <span className="lab-activity-text">{event.text}</span>
          <span className="lab-activity-amount lu-num">{money(event.amount)}</span>
        </li>
      ))}
    </ol>
  );
}

// ---------- Rollups workspace ----------

const STATE_TONE: Readonly<Record<string, string | undefined>> = { calm: "green", watch: "orange", over: "red" };

export function PoolRollups(props: { filters: Filters }): ReactElement {
  const { filters } = props;
  const list = rollups(filters);
  const total = list.reduce(
    (acc, r) => ({
      spent: acc.spent + r.usage.spent,
      cap: acc.cap + r.pool.cap,
      projected: acc.projected + r.usage.projected,
      avg: acc.avg + r.avgDay,
    }),
    { spent: 0, cap: 0, projected: 0, avg: 0 },
  );
  return (
    <div className="lab-ledger-pane">
      <div className="lab-ledger-wrap">
        <table className="lab-ledger lab-rollups" data-rollups="">
          <thead>
            <tr>
              <th>Pool</th>
              <th data-align="end">MTD</th>
              <th data-align="end">Cap</th>
              <th data-align="end">% of cap</th>
              <th data-align="end">Pace</th>
              <th data-align="end">Avg/day</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.pool.id}>
                <td>
                  <span className="lab-poolcell">
                    <PoolMark mark={r.pool.mark} />
                    {r.pool.label}
                  </span>
                </td>
                <td className="lu-num">{money(r.usage.spent, 0)}</td>
                <td className="lu-num">{money(r.pool.cap, 0)}</td>
                <td className="lu-num">{r.usage.pct.toFixed(1)}%</td>
                <td className="lu-num">{r.usage.projectedPct.toFixed(1)}%</td>
                <td className="lu-num">{money(r.avgDay)}</td>
                <td>
                  <span className="lu-chip" data-tone={STATE_TONE[r.usage.state]}>
                    {STATE_LABEL[r.usage.state]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              <td className="lu-num">{money(total.spent, 0)}</td>
              <td className="lu-num">{money(total.cap, 0)}</td>
              <td className="lu-num">{total.cap ? ((total.spent / total.cap) * 100).toFixed(1) : "0.0"}%</td>
              <td className="lu-num">{total.cap ? ((total.projected / total.cap) * 100).toFixed(1) : "0.0"}%</td>
              <td className="lu-num">{money(total.avg)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function ShareTable(props: { title: string; list: readonly Share[]; hueOf?: (share: Share) => Hue }): ReactElement {
  return (
    <section className="lab-share" data-share={props.title}>
      <h3 className="lu-lbl">{props.title}</h3>
      <ul>
        {props.list.map((share) => (
          <li key={share.key}>
            <Dot hue={props.hueOf ? props.hueOf(share) : share.hue} />
            <span className="lab-share-name">{share.label}</span>
            <span className="lab-share-pct lu-num">{percent0(share.pct)}</span>
            <span className="lab-share-amt lu-num">{money(share.amount, 0)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ShareMix(props: { filters: Filters }): ReactElement {
  const rows = useMemo(() => filteredRows(props.filters), [props.filters]);
  const byPool = shares(
    rows,
    (row) => row.pool ?? "local",
    (key) => POOLS.find((p) => p.id === key)?.label ?? "Local",
    4,
    (key) => POOL_HUE[key] ?? "mute",
  );
  const byWorkload = shares(
    rows,
    (row) => row.item,
    (key) => key,
  );
  const byRepo = shares(
    rows,
    (row) => REPO_OF_ITEM[row.item] ?? "n-uf/ledger-ui",
    (key) => key,
  );
  const byStatus = (() => {
    const mix = statusMix(rows);
    return shares(
      rows,
      (row) => row.status,
      (key) => STATUS_LABEL[key as LedgerStatus],
      4,
      (key) => STATUS_HUE[key as LedgerStatus],
    ).map((share) => ({ ...share, pct: mix.find((m) => m.status === share.key)?.pct ?? share.pct }));
  })();
  return (
    <div className="lab-shares">
      <ShareTable title="Top pools" list={byPool} />
      <ShareTable title="Top workloads" list={byWorkload} />
      <ShareTable title="Top repos" list={byRepo} />
      <ShareTable title="By status" list={byStatus} />
    </div>
  );
}

/** A round top-of-scale value at or above `max`: 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 or 10 times a power of ten. */
function niceCeil(max: number): number {
  const target = Math.max(1, max * 1.04);
  const pow = 10 ** Math.floor(Math.log10(target));
  const mult = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => pow * m >= target) ?? 10;
  return pow * mult;
}

const DAILY_M = { l: 40, r: 16, t: 12, b: 22 } as const;

/**
 * Daily spend as stacked bars by pool (bottom to top in pool order) on a framed plot with three dollar gridlines,
 * date ticks, a dashed window-average line and a readout above it. Pointer or arrow keys scrub a day: its column is
 * highlighted and the other days dim a little. Bars stay slim however wide the pane is.
 */
export function DailySpendChart(props: {
  data: readonly DayTotal[];
  pools: readonly Pool[];
  label: string;
  /** A quiet caption at the start of the readout line. */
  heading?: string;
}): ReactElement {
  const { data, pools, label, heading } = props;
  const plot = useRef<HTMLDivElement | null>(null);
  const { width, height } = useSize(plot);
  const [active, setActive] = useState<number | null>(null);
  const last = data.length - 1;
  const at = active === null ? last : Math.min(active, last);
  const total = data.reduce((sum, d) => sum + d.total, 0);
  const avg = data.length ? total / data.length : 0;
  const top = niceCeil(Math.max(0, ...data.map((d) => d.total)));
  const plotW = Math.max(40, width - DAILY_M.l - DAILY_M.r);
  const plotH = Math.max(20, height - DAILY_M.t - DAILY_M.b);
  const slot = plotW / Math.max(1, data.length);
  const barW = Math.max(2, Math.min(18, slot * 0.62));
  const y = (v: number): number => DAILY_M.t + (1 - v / top) * plotH;
  const baseY = y(0);
  const ticks = Math.max(2, Math.min(5, Math.floor(plotW / 90)));
  const xTicks = [...new Set(Array.from({ length: ticks }, (_, k) => Math.round((k / (ticks - 1)) * last)))];
  const day = data[at];

  const pick = (clientX: number): void => {
    const rect = plot.current?.getBoundingClientRect();
    if (!rect) return;
    setActive(Math.min(last, Math.max(0, Math.floor((clientX - rect.left - DAILY_M.l) / slot))));
  };

  return (
    <div className="lab-dsc">
      <div className="lab-dsc-readout" aria-hidden="true">
        {heading ? <span className="lu-lbl lab-dsc-heading">{heading}</span> : null}
        <span className="lab-dsc-day">
          <span className="lab-readout-date lu-mono">{day ? dayDate(day.date) : ""}</span>
          <span className="lab-readout-value lu-num">{day ? money(day.total) : ""}</span>
        </span>
        <span className="lab-dsc-split">
          {pools.map((pool) => (
            <span key={pool.id} className="lab-dsc-part" data-slot={pool.slot}>
              <span className="lab-series-swatch" data-slot={pool.slot} />
              <span className="lu-num">{day ? money(day.byPool[pool.id], 0) : ""}</span>
            </span>
          ))}
        </span>
        <span className="lab-readout-total">
          {data.length}-day total <span className="lu-num">{money(total, 0)}</span> · avg{" "}
          <span className="lu-num">{money(avg)}</span>/d
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a scrubbable plot has no native element */}
      <div
        ref={plot}
        className="lab-dsc-plot"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at}
        aria-valuetext={day ? `${dayDate(day.date)}: ${money(day.total)}` : ""}
        onKeyDown={(event) => {
          const next = scrub(event.key, at, last);
          if (next === null) return;
          event.preventDefault();
          setActive(next);
        }}
        onPointerMove={(event) => pick(event.clientX)}
        onPointerDown={(event) => pick(event.clientX)}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
      >
        {width > 0 && height > 0 ? (
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
            <g className="lab-dsc-grid">
              {[0, top / 2, top].map((v) => (
                <line key={v} x1={DAILY_M.l} x2={DAILY_M.l + plotW} y1={Math.round(y(v)) + 0.5} y2={Math.round(y(v)) + 0.5} />
              ))}
            </g>
            <g className="lab-dsc-axis">
              {[0, top / 2, top].map((v) => (
                <text key={v} x={DAILY_M.l - 6} y={Math.round(y(v)) + 0.5} dy="0.32em" textAnchor="end">
                  {money(v, 0)}
                </text>
              ))}
              {xTicks.map((i) => (
                <text key={i} x={DAILY_M.l + (i + 0.5) * slot} y={height - 6} textAnchor="middle">
                  {shortDate(data[i]!.date)}
                </text>
              ))}
            </g>
            <rect
              className="lab-dsc-hl"
              data-live={active === null ? undefined : ""}
              x={DAILY_M.l + at * slot}
              y={DAILY_M.t}
              width={slot}
              height={plotH}
            />
            <g className="lab-dsc-bars">
              {data.map((d, i) => {
                const x0 = DAILY_M.l + i * slot + (slot - barW) / 2;
                let acc = 0;
                const parts = pools
                  .map((pool) => ({ pool, value: d.byPool[pool.id] }))
                  .filter((part) => part.value > 0);
                return (
                  <g
                    key={d.date}
                    className="lab-dsc-day-bars"
                    data-dim={active !== null && i !== at ? "" : undefined}
                  >
                    {parts.map((part, k) => {
                      const y1 = y(acc);
                      acc += part.value;
                      const y0 = y(acc);
                      const bottom = k === 0 ? y1 : y1 - 1;
                      const h = Math.max(0, bottom - y0);
                      const cap = k === parts.length - 1 ? Math.min(2, barW / 2, h) : 0;
                      const path = `M${x0},${bottom}V${y0 + cap}${cap ? `Q${x0},${y0} ${x0 + cap},${y0}H${x0 + barW - cap}Q${x0 + barW},${y0} ${x0 + barW},${y0 + cap}` : `V${y0}H${x0 + barW}`}V${bottom}Z`;
                      return <path key={part.pool.id} className="lab-dsc-seg" data-slot={part.pool.slot} d={path} />;
                    })}
                  </g>
                );
              })}
            </g>
            <line className="lab-dsc-base" x1={DAILY_M.l} x2={DAILY_M.l + plotW} y1={baseY + 0.5} y2={baseY + 0.5} />
            <g className="lab-dsc-avg">
              <line x1={DAILY_M.l} x2={DAILY_M.l + plotW} y1={Math.round(y(avg)) + 0.5} y2={Math.round(y(avg)) + 0.5} />
              <text x={DAILY_M.l + plotW - 4} y={Math.round(y(avg)) - 5} textAnchor="end">
                Avg {money(avg, 0)}/d
              </text>
            </g>
          </svg>
        ) : null}
      </div>
    </div>
  );
}

export function Daily(props: { filters: Filters }): ReactElement {
  const { filters } = props;
  const chosen: readonly Pool[] = POOLS.filter((p) => filters.pools.includes(p.id));
  const data = dailyTotals(filters.pools, filters.days, filters.end);
  const grand = data.reduce((sum, d) => sum + d.total, 0);
  const sums = chosen.map((pool) => ({ pool, total: data.reduce((sum, d) => sum + d.byPool[pool.id], 0) }));
  return (
    <div className="lab-daily">
      <DailySpendChart data={data} pools={chosen} label={`Daily spend, last ${filters.days} days`} />
      <div className="lab-curves-tiles lab-daily-tiles">
        {sums.map(({ pool, total }) => (
          <div key={pool.id} className="lab-curves-tile" data-slot={pool.slot}>
            <span className="lab-daily-name">
              <PoolMark mark={pool.mark} size={12} />
              {pool.label}
            </span>
            <span className="lu-num">
              {money(total, 0)} <span className="lab-muted">{percent0(grand > 0 ? (total / grand) * 100 : 0)}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Workload breakdown ----------

export interface BreakdownRow {
  readonly item: string;
  readonly repo: string;
  readonly lines: number;
  readonly amount: number;
  readonly pct: number;
}

/** The ledger lines grouped by workload, biggest spend first. */
export function breakdownRows(filters: Filters): readonly BreakdownRow[] {
  const rows = filteredRows(filters);
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  const groups = new Map<string, { lines: number; amount: number }>();
  for (const row of rows) {
    const group = groups.get(row.item) ?? { lines: 0, amount: 0 };
    group.lines += 1;
    group.amount += row.amount;
    groups.set(row.item, group);
  }
  return [...groups.entries()]
    .map(([item, g]) => ({
      item,
      repo: REPO_OF_ITEM[item] ?? "n-uf",
      lines: g.lines,
      amount: g.amount,
      pct: total > 0 ? (g.amount / total) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount || (a.item < b.item ? -1 : 1));
}

const isWeekend = (iso: string): boolean => {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
};

export function Breakdown(props: { filters: Filters }): ReactElement {
  const { filters } = props;
  const list = breakdownRows(filters);
  const days = dailyTotals(filters.pools, filters.days, filters.end);
  const peak = days.reduce((best, d) => (d.total > best.total ? d : best), days[0]!);
  const sorted = days.map((d) => d.total).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length === 0 ? 0 : sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  const avgOf = (set: readonly DayTotal[]): number =>
    set.length ? set.reduce((sum, d) => sum + d.total, 0) / set.length : 0;
  const weekday = avgOf(days.filter((d) => !isWeekend(d.date)));
  const weekend = avgOf(days.filter((d) => isWeekend(d.date)));
  return (
    <div className="lab-breakdown">
      <div className="lab-breakdown-strip lu-num">
        <span>
          Peak day <b>{peak ? shortDate(peak.date) : "—"}</b> {peak ? money(peak.total, 0) : ""}
        </span>
        <span>
          Median <b>{money(median, 0)}</b>/d
        </span>
        <span>
          Weekday <b>{money(weekday, 0)}</b> vs weekend <b>{money(weekend, 0)}</b>
        </span>
      </div>
      <div className="lab-ledger-wrap">
        <table className="lab-ledger">
          <thead>
            <tr>
              <th>Workload</th>
              <th data-align="end">Lines</th>
              <th data-align="end">Share</th>
              <th data-align="end">Amount</th>
              <th data-align="end">Avg</th>
            </tr>
          </thead>
          <tbody>
            {list.map((row) => (
              <tr key={row.item}>
                <td>
                  <span className="lab-wl-name">
                    {row.item}
                    <span className="lab-wl-repo">{row.repo}</span>
                  </span>
                </td>
                <td className="lu-num">{row.lines}</td>
                <td className="lu-num">
                  <span className="lab-wl-share">
                    <span className="lab-wl-bar" aria-hidden="true">
                      <span style={{ width: `${list[0] && list[0].pct > 0 ? (row.pct / list[0].pct) * 100 : 0}%` }} />
                    </span>
                    {percent0(row.pct)}
                  </span>
                </td>
                <td className="lu-num">{money(row.amount, 0)}</td>
                <td className="lu-num">{money(row.amount / row.lines)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Cap forecast & watchlist ----------

/** The ledger lines that need a look: over cap, pending or estimated, newest first. */
export function watchlistRows(filters: Filters): readonly LedgerRow[] {
  return filteredRows(filters)
    .filter((row) => row.status === "over" || row.status === "pending" || row.status === "estimate")
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1));
}

export function Forecast(props: { filters: Filters }): ReactElement {
  const { filters } = props;
  const box = useRef<HTMLDivElement | null>(null);
  const { height } = useSize(box);
  const rows = watchlistRows(filters);
  return (
    <div className="lab-forecast">
      <section className="lab-forecast-trend" aria-label="Cap trajectory">
        <h3 className="lab-forecast-title lu-lbl">Cap trajectory · % of cap, rolling 30d</h3>
        <div ref={box} className="lab-forecast-plot">
          <CapTrendChart
            days={filters.days}
            visible={filters.pools}
            end={filters.end}
            height={Math.max(96, height - 30)}
            label="Cap trajectory by day"
          />
        </div>
      </section>
      <section className="lab-forecast-watch" aria-label="Attention watchlist">
        <h3 className="lab-forecast-title lu-lbl">
          Attention watchlist <span className="lu-num">{rows.length}</span>
        </h3>
        <div className="lab-ledger-wrap">
          <table className="lab-ledger">
            <thead>
              <tr>
                <th>Date</th>
                <th>Pool</th>
                <th>Item</th>
                <th data-align="end">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5}>Nothing needs attention.</td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} data-status={row.status}>
                    <td className="lu-mono">{shortDate(row.date)}</td>
                    <td>
                      <span className="lab-poolcell">
                        <PoolMark mark={row.mark} />
                        {poolLabel(row)}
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
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ---------- Fleet workspace ----------

export function Headroom(props: { filters: Filters }): ReactElement {
  const list = runways(props.filters);
  const bar = (label: string, value: number, cap: number, over: boolean, hue: Hue): ReactElement => {
    const pct = cap > 0 ? (value / cap) * 100 : 0;
    return (
      <div className="lab-runbar">
        <span className="lab-runbar-label">{label}</span>
        <span className="lab-runbar-track" data-over={over || undefined}>
          <span data-hue={over ? "red" : hue} style={{ width: `${Math.min(120, pct) / 1.2}%` }} />
          <i aria-hidden="true" style={{ left: `${100 / 1.2}%` }} />
        </span>
        <span className="lab-runbar-val lu-num">
          {money(value, 0)} <span className="lab-muted">{pct.toFixed(0)}%</span>
        </span>
      </div>
    );
  };
  return (
    <div className="lab-runways">
      {list.map((r) => {
        const hue = POOL_HUE[r.pool.id] ?? "s1";
        return (
          <section key={r.pool.id} className="lab-runway" data-runway={r.pool.id}>
            <header>
              <span className="lab-poolcell">
                <PoolMark mark={r.pool.mark} />
                {r.pool.label}
              </span>
              <span className="lu-chip" data-tone={STATE_TONE[r.usage.state]}>
                {STATE_LABEL[r.usage.state]}
              </span>
            </header>
            {bar("Spent", r.usage.spent, r.pool.cap, false, hue)}
            {bar("30d pace", r.proj30, r.pool.cap, r.proj30 > r.pool.cap, hue)}
            {bar("7d pace", r.proj7, r.pool.cap, r.proj7 > r.pool.cap, hue)}
            <dl className="lab-runway-facts">
              <div>
                <dt>Left</dt>
                <dd className="lu-num">{money(r.left, 0)}</dd>
              </div>
              <div>
                <dt>7d / 30d avg</dt>
                <dd className="lu-num">
                  {money(r.avg7)} / {money(r.avg30)}
                </dd>
              </div>
              <div>
                <dt>Runway</dt>
                <dd className="lu-num">
                  {r.runwayDays === null
                    ? "past month end"
                    : r.runwayDays === 0
                      ? "cap reached"
                      : `${Math.floor(r.runwayDays)}d of ${r.usage.daysLeft}d left`}
                </dd>
              </div>
            </dl>
          </section>
        );
      })}
    </div>
  );
}

export function PostingMix(props: { filters: Filters }): ReactElement {
  const rows = useMemo(() => filteredRows(props.filters), [props.filters]);
  const mix = statusMix(rows);
  const basis = spendBasis(rows);
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  // Lines per pool and status, the biggest pool first.
  const byPool = [...new Set(rows.map((row) => row.pool ?? "local"))]
    .map((key) => {
      const of = rows.filter((row) => (row.pool ?? "local") === key);
      const counts = Object.fromEntries(
        STATUS_ORDER.map((status) => [status, of.filter((row) => row.status === status).length]),
      ) as Record<LedgerStatus, number>;
      return { key, label: of[0] ? poolLabel(of[0]) : key, counts, total: of.length };
    })
    .sort((a, b) => b.total - a.total);
  return (
    <div className="lab-posting">
      <Bar
        label="Ledger lines by status"
        parts={mix.map((m) => ({
          key: m.status,
          pct: m.pct,
          hue: STATUS_HUE[m.status],
          title: `${STATUS_LABEL[m.status]}: ${m.count}`,
        }))}
      />
      <table className="lab-ledger lab-posting-table">
        <thead>
          <tr>
            <th>Status</th>
            <th data-align="end">Lines</th>
            <th data-align="end">Share</th>
            <th data-align="end">Amount</th>
            <th data-align="end">Avg line</th>
          </tr>
        </thead>
        <tbody>
          {mix.map((m) => (
            <tr key={m.status}>
              <td>
                <span className="lab-poolcell">
                  <Dot hue={STATUS_HUE[m.status]} />
                  {STATUS_LABEL[m.status]}
                </span>
              </td>
              <td className="lu-num">{m.count}</td>
              <td className="lu-num">{percent0(m.pct)}</td>
              <td className="lu-num">{money(m.amount, 0)}</td>
              <td className="lu-num">{m.count ? money(m.amount / m.count) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="lab-ledger lab-posting-table" data-posting-by-pool="">
        <thead>
          <tr>
            <th>By pool</th>
            {STATUS_ORDER.map((status) => (
              <th key={status} data-align="end">
                {STATUS_SHORT[status]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {byPool.map((entry) => (
            <tr key={entry.key}>
              <td>
                <span className="lab-poolcell">
                  <Dot hue={POOL_HUE[entry.key] ?? "mute"} />
                  {entry.label}
                </span>
              </td>
              {STATUS_ORDER.map((status) => (
                <td key={status} className="lu-num">
                  {entry.counts[status]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="lab-basis">
        <span className="lu-lbl">Spend basis</span>
        <Bar
          label="Posted and estimated spend"
          parts={[
            { key: "posted", pct: basis.postedPct, hue: "mute", title: `Posted: ${percent0(basis.postedPct)}` },
            {
              key: "estimate",
              pct: basis.estimatePct,
              hue: "orange",
              title: `Estimate: ${percent0(basis.estimatePct)}`,
            },
          ]}
        />
        <span className="lab-basis-text lu-num">
          {percent0(basis.postedPct)} posted · {percent0(basis.estimatePct)} estimate of {money(total, 0)}
        </span>
      </div>
    </div>
  );
}

export { Bar, Micro };
