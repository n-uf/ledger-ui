// Charts drawn with plain SVG and the kit's tokens, no chart library: a multi-series % of cap trend with a crosshair,
// 30-day sparkbars, and zoned and bullet cap meters. Specific to the showcase for now (the explorations try the
// grammar before a Phase 2 blocks layer owns it). Series colors are the --lab-series-* slots in app.css, validated for
// both themes; status colors stay reserved for watch and over.

import { Checkbox, Segmented } from "@n-uf/ledger-ui/controls";
import {
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Specimen } from "../ui.tsx";
import { Mark } from "./foundations.tsx";
import {
  CAP_PCT,
  capSeries,
  type DayTotal,
  dailyTotals,
  dayDate,
  HISTORY_DAYS,
  money,
  POOLS,
  type PoolId,
  type PoolUsage,
  percent,
  poolUsage,
  STATE_LABEL,
  shortDate,
  WARN_PCT,
} from "./ledger-data.ts";
import { POOL_MARK_PATHS } from "./pool-marks.ts";

// ---------- geometry helpers ----------

/** The element's content width, kept current; `fallback` before the first measurement. */
export function useWidth(ref: RefObject<HTMLElement | null>, fallback = 640): number {
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = (): void => {
      const next = Math.round(el.clientWidth);
      if (next > 0) setWidth((prev) => (prev === next ? prev : next));
    };
    read();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(read) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [ref]);
  return width;
}

/** A monotone cubic path through the points (Fritsch–Carlson): smooth, and never overshoots a data point. */
export function monotonePath(points: readonly (readonly [number, number])[]): string {
  const n = points.length;
  if (n === 0) return "";
  const f = (v: number): string => (Math.round(v * 100) / 100).toString();
  if (n === 1) return `M${f(points[0]![0])},${f(points[0]![1])}`;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = points[i + 1]![0] - points[i]![0];
    m[i] = dx[i]! === 0 ? 0 : (points[i + 1]![1] - points[i]![1]) / dx[i]!;
  }
  const t: number[] = [m[0]!];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1]! * m[i]! <= 0 ? 0 : (m[i - 1]! + m[i]!) / 2;
  t[n - 1] = m[n - 2]!;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i]! / m[i]!;
    const b = t[i + 1]! / m[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      t[i] = tau * a * m[i]!;
      t[i + 1] = tau * b * m[i]!;
    }
  }
  let d = `M${f(points[0]![0])},${f(points[0]![1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[i + 1]!;
    const h = dx[i]! / 3;
    d += `C${f(x0 + h)},${f(y0 + t[i]! * h)},${f(x1 - h)},${f(y1 - t[i + 1]! * h)},${f(x1)},${f(y1)}`;
  }
  return d;
}

/** Keys a scrubber answers: arrows one step, Page keys a week, Home and End the ends. Null for others. */
export function scrub(key: string, current: number, last: number): number | null {
  const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, PageUp: -7, PageDown: 7 };
  if (key === "Home") return 0;
  if (key === "End") return last;
  const d = step[key];
  return d === undefined ? null : Math.min(last, Math.max(0, current + d));
}

/** Labels at the right end of each line, pushed apart so none overlaps the next. */
function spreadLabels(ys: readonly number[], gap: number, top: number, bottom: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  const placed = order.map((o) => o.y);
  for (let k = 1; k < placed.length; k++) placed[k] = Math.max(placed[k]!, placed[k - 1]! + gap);
  const over = (placed[placed.length - 1] ?? 0) - bottom;
  if (over > 0) for (let k = 0; k < placed.length; k++) placed[k] = placed[k]! - over;
  for (let k = 0; k < placed.length; k++) placed[k] = Math.max(top, placed[k]!);
  const out: number[] = [];
  order.forEach((o, k) => {
    out[o.i] = placed[k]!;
  });
  return out;
}

// ---------- cap trend ----------

export interface CapTrendChartProps {
  readonly days: number;
  readonly visible: readonly PoolId[];
  /** The last day shown, as a sample index. Default: the last day of the sample. */
  readonly end?: number;
  readonly height?: number;
  readonly label: string;
}

/**
 * Rolling 30-day spend as % of each pool's cap: one 2px line per pool, dashed neutral lines at 80% and 100%, a
 * crosshair that follows the pointer or the arrow keys, and a readout in tabular figures. A hidden pool fades out
 * and keeps its color; the y scale covers every pool, so toggling one never rescales the others.
 */
export function CapTrendChart(props: CapTrendChartProps): ReactElement {
  const { days, visible, end = HISTORY_DAYS - 1, height = 240, label } = props;
  const wrap = useRef<HTMLDivElement | null>(null);
  const width = useWidth(wrap);
  const [active, setActive] = useState<number | null>(null);
  const series = useMemo(() => POOLS.map((pool) => ({ pool, points: capSeries(pool, days, end) })), [days, end]);
  const last = days - 1;
  const at = active === null ? last : Math.min(active, last);

  const narrow = width < 420;
  const M = { l: 38, r: narrow ? 70 : 88, t: 10, b: 24 };
  const plotW = Math.max(40, width - M.l - M.r);
  const plotH = height - M.t - M.b;
  const peak = Math.max(...series.flatMap((s) => s.points.map((p) => p.pct)));
  const ymax = Math.max(120, Math.ceil((peak + 4) / 20) * 20);
  const x = (i: number): number => M.l + (last === 0 ? 0 : (i / last) * plotW);
  const y = (v: number): number => M.t + (1 - v / ymax) * plotH;

  const ticks = Math.max(2, Math.min(6, Math.floor(plotW / 84)));
  const xTicks = [...new Set(Array.from({ length: ticks }, (_, k) => Math.round((k / (ticks - 1)) * last)))];
  const shown = series.filter((s) => visible.includes(s.pool.id));
  const labelYs = spreadLabels(
    shown.map((s) => y(s.points[last]!.pct)),
    14,
    M.t + 4,
    height - M.b,
  );

  const pick = (clientX: number): void => {
    const rect = wrap.current?.getBoundingClientRect();
    if (!rect) return;
    const i = Math.round(((clientX - rect.left - M.l) / plotW) * last);
    setActive(Math.min(last, Math.max(0, i)));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const next = scrub(event.key, at, last);
    if (next === null) return;
    event.preventDefault();
    setActive(next);
  };

  const date = series[0]?.points[at]?.date ?? "";
  const valueText = `${shortDate(date)}: ${series
    .map((s) => `${s.pool.label} ${visible.includes(s.pool.id) ? percent(s.points[at]!.pct) : "hidden"}`)
    .join(", ")}`;

  return (
    <div className="lab-trend">
      <div className="lab-chart-readout" aria-hidden="true">
        <span className="lab-readout-date lu-mono">{dayDate(date)}</span>
        {series.map((s) => (
          <span key={s.pool.id} className="lab-readout-item" data-off={visible.includes(s.pool.id) ? undefined : ""}>
            <span className="lab-series-swatch" data-slot={s.pool.slot} />
            <span className="lab-readout-name">{s.pool.label}</span>
            <span className="lab-readout-value lu-num">
              {visible.includes(s.pool.id) ? percent(s.points[at]!.pct) : "—"}
            </span>
          </span>
        ))}
      </div>
      <div
        ref={wrap}
        className="lab-chart-plot"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at}
        aria-valuetext={valueText}
        onKeyDown={onKeyDown}
        onPointerMove={(event) => pick(event.clientX)}
        onPointerDown={(event) => pick(event.clientX)}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        style={{ height }}
      >
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          <g className="lab-chart-grid">
            {[0, 50].map((v) => (
              <line key={v} x1={M.l} x2={M.l + plotW} y1={y(v)} y2={y(v)} />
            ))}
          </g>
          <g className="lab-chart-thresholds">
            {[WARN_PCT, CAP_PCT].map((v) => (
              <line key={v} x1={M.l} x2={M.l + plotW} y1={y(v)} y2={y(v)} data-at={v} />
            ))}
          </g>
          <g className="lab-chart-axis">
            {[0, 50, WARN_PCT, CAP_PCT, ...(ymax > 120 ? [ymax] : [])].map((v) => (
              <text key={v} x={M.l - 6} y={y(v)} dy="0.32em" textAnchor="end">
                {v}%
              </text>
            ))}
            {xTicks.map((i, k) => (
              <text
                key={i}
                x={x(i)}
                y={height - 6}
                textAnchor={k === 0 ? "start" : k === xTicks.length - 1 ? "end" : "middle"}
              >
                {shortDate(series[0]!.points[i]!.date)}
              </text>
            ))}
          </g>
          <g key={days} className="lab-chart-lines">
            {series.map((s) => (
              <path
                key={s.pool.id}
                className="lab-line"
                data-slot={s.pool.slot}
                data-off={visible.includes(s.pool.id) ? undefined : ""}
                d={monotonePath(s.points.map((p, i) => [x(i), y(p.pct)] as const))}
              />
            ))}
          </g>
          <g className="lab-chart-ends">
            {shown.map((s, k) => (
              <g key={s.pool.id} transform={`translate(${M.l + plotW + 8} ${labelYs[k]})`}>
                <line x1={0} x2={8} y1={0} y2={0} className="lab-line-key" data-slot={s.pool.slot} />
                <text x={12} dy="0.32em">
                  {s.pool.label}
                </text>
              </g>
            ))}
          </g>
          <g className="lab-crosshair" data-live={active === null ? undefined : ""}>
            <line x1={x(at)} x2={x(at)} y1={M.t} y2={M.t + plotH} />
            {shown.map((s) => (
              <circle key={s.pool.id} cx={x(at)} cy={y(s.points[at]!.pct)} r={4} data-slot={s.pool.slot} />
            ))}
          </g>
        </svg>
      </div>
    </div>
  );
}

// ---------- sparkbars ----------

export interface SparkBarsProps {
  readonly data: readonly DayTotal[];
  readonly label: string;
  readonly height?: number;
  readonly slot?: 1 | 2 | 3;
}

/** One bar per day, anchored on a hairline baseline, with a date and value readout on hover or arrow keys. */
export function SparkBars(props: SparkBarsProps): ReactElement {
  const { data, label, height = 72, slot = 1 } = props;
  const wrap = useRef<HTMLDivElement | null>(null);
  const width = useWidth(wrap, 320);
  const [active, setActive] = useState<number | null>(null);
  const last = data.length - 1;
  const at = active === null ? last : Math.min(active, last);
  const max = Math.max(1, ...data.map((d) => d.total));
  const slotW = width / data.length;
  const barW = Math.max(1, Math.min(14, slotW * 0.65));
  const base = height - 1;
  const total = data.reduce((sum, d) => sum + d.total, 0);

  const pick = (clientX: number): void => {
    const rect = wrap.current?.getBoundingClientRect();
    if (!rect) return;
    setActive(Math.min(last, Math.max(0, Math.floor(((clientX - rect.left) / width) * data.length))));
  };

  const bar = (i: number, value: number): string => {
    const x0 = i * slotW + (slotW - barW) / 2;
    const top = base - Math.max(1.5, (value / max) * (height - 6));
    const r = Math.min(2, barW / 2, base - top);
    return `M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + barW - r}Q${x0 + barW},${top} ${x0 + barW},${top + r}V${base}Z`;
  };

  const point = data[at];
  return (
    <div className="lab-spark">
      <div className="lab-chart-readout" aria-hidden="true">
        <span className="lab-readout-date lu-mono">{point ? dayDate(point.date) : ""}</span>
        <span className="lab-readout-value lu-num">{point ? money(point.total) : ""}</span>
        <span className="lab-readout-total">
          {data.length}-day total <span className="lu-num">{money(total, 0)}</span>
        </span>
      </div>
      <div
        ref={wrap}
        className="lab-spark-plot"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at}
        aria-valuetext={point ? `${dayDate(point.date)}: ${money(point.total)}` : ""}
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
        style={{ height }}
      >
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          {height >= 64 ? (
            <line
              className="lab-spark-ref"
              x1={0}
              x2={width}
              y1={Math.round(base - (height - 6) / 2) + 0.5}
              y2={Math.round(base - (height - 6) / 2) + 0.5}
            />
          ) : null}
          {data.map((d, i) => (
            <path
              key={d.date}
              className="lab-spark-bar"
              data-slot={slot}
              data-active={i === at && active !== null ? "" : undefined}
              data-last={i === last ? "" : undefined}
              d={bar(i, d.total)}
            />
          ))}
          <line className="lab-spark-base" x1={0} x2={width} y1={base + 0.5} y2={base + 0.5} />
        </svg>
      </div>
    </div>
  );
}

// ---------- meters ----------

const METER_MAX = 120;
const pos = (pct: number): string => `${(Math.min(METER_MAX, Math.max(0, pct)) / METER_MAX) * 100}%`;

/**
 * A pool's month: the fill is spent so far, the tick at 80% warns, the one at 100% is the cap, and the marker is
 * where the month ends at the last week's pace. "zoned" tints the calm, watch and over bands; "bullet" is a thin bar
 * with the cap as its target. The state is named in words as well as color.
 */
export function CapMeter(props: { usage: PoolUsage; variant?: "zoned" | "bullet"; endLabel?: string }): ReactElement {
  const { usage, variant = "zoned", endLabel } = props;
  const { pool } = usage;
  return (
    <div className="lab-meter" data-variant={variant} data-state={usage.state} data-pool={pool.id}>
      <div className="lab-meter-head">
        <span className="lab-meter-name">
          <Mark d={POOL_MARK_PATHS[pool.mark]} size={14} label="" />
          {pool.label}
        </span>
        <span className="lab-meter-figs lu-num">
          {money(usage.spent, 0)} <span className="lab-meter-of">of {money(pool.cap, 0)}</span>
        </span>
        <span
          className="lu-chip lab-meter-chip"
          data-tone={usage.state === "over" ? "red" : usage.state === "watch" ? "orange" : undefined}
        >
          {STATE_LABEL[usage.state]}
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a native <meter> cannot hold the zones, ticks and pace marker */}
      <div
        className="lab-meter-track"
        role="meter"
        aria-label={`${pool.label} spend this month`}
        aria-valuemin={0}
        aria-valuemax={METER_MAX}
        aria-valuenow={Math.round(usage.pct)}
        aria-valuetext={`${percent(usage.pct)} of cap, ${percent(usage.projectedPct)} at this pace by month end`}
      >
        {variant === "zoned" ? (
          <span className="lab-meter-bands" aria-hidden="true">
            <span className="lab-zone" data-zone="calm" style={{ left: 0, width: pos(WARN_PCT) }} />
            <span
              className="lab-zone"
              data-zone="watch"
              style={{ left: pos(WARN_PCT), width: `${(20 / METER_MAX) * 100}%` }}
            />
            <span className="lab-zone" data-zone="over" style={{ left: pos(CAP_PCT), right: 0 }} />
          </span>
        ) : null}
        <span className="lab-meter-fill" style={{ width: pos(usage.pct) }} />
        <span className="lab-meter-tick" data-at="80" style={{ left: pos(WARN_PCT) }} />
        <span className="lab-meter-tick" data-at="100" style={{ left: pos(CAP_PCT) }} />
        <span className="lab-meter-pace" style={{ left: `clamp(4px, ${pos(usage.projectedPct)}, calc(100% - 4px))` }} />
      </div>
      <div className="lab-meter-foot">
        <span className="lu-num">{percent(usage.pct)}</span>
        <span>
          Pace <span className="lu-num">{percent(usage.projectedPct)}</span>
          {endLabel ? ` by ${endLabel}` : ""}
        </span>
      </div>
    </div>
  );
}

// ---------- the exploration ----------

type Period = "7" | "30" | "90";
const PERIODS = [
  { value: "7", label: "7d" },
  { value: "30", label: "30d" },
  { value: "90", label: "90d" },
] as const;

/** Every pool as a checkbox whose label is its legend entry. */
export function SeriesToggles(props: {
  visible: readonly PoolId[];
  onChange: (visible: PoolId[]) => void;
}): ReactElement {
  return (
    <span className="lab-series-toggles">
      {POOLS.map((pool) => (
        <Checkbox
          key={pool.id}
          checked={props.visible.includes(pool.id)}
          onChange={(on) =>
            props.onChange(POOLS.map((p) => p.id).filter((id) => (id === pool.id ? on : props.visible.includes(id))))
          }
          label={
            <span className="lab-legend">
              <span className="lab-series-swatch" data-slot={pool.slot} />
              {pool.label}
            </span>
          }
        />
      ))}
    </span>
  );
}

export function PeriodSwitch(props: { value: Period; onChange: (value: Period) => void }): ReactElement {
  return (
    <Segmented<Period>
      aria-label="Period"
      size="sm"
      value={props.value}
      options={PERIODS.map((p) => ({ value: p.value, label: p.label }))}
      onChange={props.onChange}
    />
  );
}

export type { Period };

const ALL_POOLS: PoolId[] = POOLS.map((p) => p.id);

export function ChartsExploration(): ReactElement {
  const [period, setPeriod] = useState<Period>("30");
  const [visible, setVisible] = useState<PoolId[]>(ALL_POOLS);
  const totals = useMemo(() => dailyTotals(ALL_POOLS, 30), []);
  const usages = POOLS.map((pool) => poolUsage(pool));
  return (
    <Specimen>
      <div className="lab-charts" data-charts="">
        <section className="lu-panel lab-chart-card" data-chart="trend">
          <header className="lab-chart-head">
            <div className="lab-chart-heading">
              <h2 className="lab-chart-title">Cap utilization</h2>
              <p className="lab-chart-sub">Rolling 30-day spend as a share of each pool's monthly cap · sample data</p>
            </div>
            <div className="lab-chart-controls">
              <SeriesToggles visible={visible} onChange={setVisible} />
              <PeriodSwitch value={period} onChange={setPeriod} />
            </div>
          </header>
          <CapTrendChart days={Number(period)} visible={visible} label="Cap utilization by day" />
        </section>
        <div className="lab-chart-row">
          <section className="lu-panel lab-chart-card" data-chart="spark">
            <header className="lab-chart-head">
              <div className="lab-chart-heading">
                <h2 className="lab-chart-title">Daily spend</h2>
                <p className="lab-chart-sub">All pools, last 30 days</p>
              </div>
            </header>
            <SparkBars data={totals} label="Daily spend, last 30 days" />
            <div className="lab-spark-pools">
              {POOLS.map((pool) => (
                <div key={pool.id} className="lab-spark-pool">
                  <span className="lab-legend">
                    <span className="lab-series-swatch" data-slot={pool.slot} />
                    {pool.label}
                  </span>
                  <SparkBars
                    data={totals.map((d) => ({ ...d, total: d.byPool[pool.id] }))}
                    label={`${pool.label} daily spend, last 30 days`}
                    height={34}
                    slot={pool.slot}
                  />
                </div>
              ))}
            </div>
          </section>
          <section className="lu-panel lab-chart-card" data-chart="meters">
            <header className="lab-chart-head">
              <div className="lab-chart-heading">
                <h2 className="lab-chart-title">Pools this month</h2>
                <p className="lab-chart-sub">Spend so far, 80% and cap ticks, and the pace marker for Dec 31</p>
              </div>
            </header>
            <div className="lab-meters">
              {usages.map((usage) => (
                <CapMeter key={usage.pool.id} usage={usage} endLabel="Dec 31" />
              ))}
            </div>
            <div className="lab-meters" data-variant="bullet">
              <span className="lu-lbl">Bullet</span>
              {usages.map((usage) => (
                <CapMeter key={usage.pool.id} usage={usage} variant="bullet" />
              ))}
            </div>
          </section>
        </div>
        <p className="lab-note">
          Hover or focus a chart and use the arrow keys (Page keys for a week, Home and End for the ends). Toggle a pool
          and it fades in place; the scale stays, so the others never jump.
        </p>
      </div>
    </Specimen>
  );
}
