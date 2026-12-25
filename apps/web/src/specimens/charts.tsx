// Charts on the kit's patterns, no chart library: a multi-series % of cap trend with a crosshair on the math and the
// scrub hook, 30-day sparkbars, and zoned and bullet cap meters. What is left here is the showcase's own: the axes, the
// readouts, the pace marker and the hatched band past the cap. Series colors are the --lab-series-* slots in
// explorations.css, validated for both themes; status colors stay reserved for watch and over.

import { Checkbox, Segmented } from "@n-uf/ledger-ui/controls";
import {
  columnBandLayout,
  SparkBars as KitSparkBars,
  linearScale,
  type MeterFill,
  monotonePath,
  SeriesSwatch,
  seriesPeak,
  spreadLabels,
  useChartScrub,
  useElementWidth,
  ZonedMeter,
} from "@n-uf/ledger-ui/patterns";
import { type ReactElement, type RefCallback, type RefObject, useCallback, useMemo, useRef, useState } from "react";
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
  type Pool,
  type PoolId,
  type PoolState,
  type PoolUsage,
  percent,
  poolUsage,
  STATE_LABEL,
  seriesColor,
  shortDate,
  WARN_PCT,
} from "./ledger-data.ts";
import { POOL_MARK_PATHS } from "./pool-marks.ts";

/** One ref callback for an element that is measured and scrubbed at once. */
export function useSurfaceRef(
  box: RefObject<HTMLDivElement | null>,
  surfaceRef: RefCallback<HTMLElement | SVGSVGElement>,
): RefCallback<HTMLDivElement> {
  return useCallback(
    (el: HTMLDivElement | null) => {
      box.current = el;
      surfaceRef(el);
    },
    [box, surfaceRef],
  );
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
  const box = useRef<HTMLDivElement | null>(null);
  const width = useElementWidth(box);
  const series = useMemo(() => POOLS.map((pool) => ({ pool, points: capSeries(pool, days, end) })), [days, end]);
  const last = days - 1;

  const narrow = width < 420;
  const M = { l: 38, r: narrow ? 70 : 88, t: 10, b: 24 };
  const plotW = Math.max(40, width - M.l - M.r);
  const plotH = height - M.t - M.b;
  const peak = seriesPeak(series.map((s) => ({ values: s.points.map((p) => p.pct) })));
  const ymax = Math.max(120, Math.ceil((peak + 4) / 20) * 20);
  const x = (i: number): number => M.l + (last === 0 ? 0 : (i / last) * plotW);
  const rise = linearScale(ymax, plotH);
  const y = (v: number): number => M.t + plotH - rise(v);

  // A slider says its own value, so nothing is announced beside it.
  const { surfaceRef, activeIndex, surfaceProps } = useChartScrub({
    count: days,
    getLocalRect: (i) => ({ x: x(i), y: M.t, width: 0, height: plotH }),
  });
  const attach = useSurfaceRef(box, surfaceRef);
  const at = activeIndex ?? last;

  const ticks = Math.max(2, Math.min(6, Math.floor(plotW / 84)));
  const xTicks = [...new Set(Array.from({ length: ticks }, (_, k) => Math.round((k / (ticks - 1)) * last)))];
  const shown = series.filter((s) => visible.includes(s.pool.id));
  const labelYs = spreadLabels(
    shown.map((s) => y(s.points[last]!.pct)),
    14,
    M.t + 4,
    height - M.b,
  );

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
            <SeriesSwatch kind="line" color={seriesColor(s.pool)} />
            <span className="lab-readout-name">{s.pool.label}</span>
            <span className="lab-readout-value lu-num">
              {visible.includes(s.pool.id) ? percent(s.points[at]!.pct) : "—"}
            </span>
          </span>
        ))}
      </div>
      <div
        {...surfaceProps}
        ref={attach}
        className="lab-chart-plot"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at}
        aria-valuetext={valueText}
        onPointerDown={surfaceProps.onPointerMove}
      >
        <svg width="100%" height={height} aria-hidden="true">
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
          <g className="lab-crosshair" data-live={activeIndex === null ? undefined : ""}>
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

export interface SpendBarsProps {
  readonly data: readonly DayTotal[];
  /** The pools each day stacks, from the baseline up. */
  readonly pools: readonly Pool[];
  readonly label: string;
  readonly height?: number;
}

/** The widest a bar gets, px: a week in a wide pane is seven bars, not seven blocks. */
const BAR_MAX = 14;

/**
 * One kit bar per day on a hairline baseline, stacked by pool, with a date and value readout on hover or arrow keys. The
 * plot is a slider here, so the bars inside it are the kit's plain ones, and the other days dim while one is read.
 */
export function SpendBars(props: SpendBarsProps): ReactElement {
  const { data, pools, label, height = 72 } = props;
  const box = useRef<HTMLDivElement | null>(null);
  const width = useElementWidth(box, 320);
  const last = data.length - 1;
  const totals = data.map((d) => pools.reduce((sum, pool) => sum + d.byPool[pool.id], 0));
  const slot = width / Math.max(1, data.length);
  const gapPx = Math.max(Math.min(2, slot * 0.35), slot - BAR_MAX);
  const bands = columnBandLayout(data.length, width, { gap: gapPx });

  const { surfaceRef, activeIndex, surfaceProps } = useChartScrub({
    count: data.length,
    getLocalRect: (i) => {
      const band = bands[i];
      return band ? { x: band.x, y: 0, width: band.width, height } : null;
    },
  });
  const attach = useSurfaceRef(box, surfaceRef);
  const at = activeIndex ?? last;
  const point = data[at];

  return (
    <div className="lab-spark">
      <div className="lab-chart-readout" aria-hidden="true">
        <span className="lab-readout-date lu-mono">{point ? dayDate(point.date) : ""}</span>
        <span className="lab-readout-value lu-num">{point ? money(totals[at]!) : ""}</span>
        <span className="lab-readout-total">
          {data.length}-day total{" "}
          <span className="lu-num">
            {money(
              totals.reduce((a, b) => a + b, 0),
              0,
            )}
          </span>
        </span>
      </div>
      <div
        {...surfaceProps}
        ref={attach}
        className="lab-spark-plot"
        data-half={height >= 64 ? "" : undefined}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at}
        aria-valuetext={point ? `${dayDate(point.date)}: ${money(totals[at]!)}` : ""}
        onPointerDown={surfaceProps.onPointerMove}
      >
        <KitSparkBars
          // The baseline is the plot's own border.
          height={height - 1}
          gapPx={gapPx}
          barRadius={2}
          buckets={data.map((d, i) => ({
            id: d.date,
            segments: pools.map((pool) => ({ id: pool.id, value: d.byPool[pool.id], color: seriesColor(pool) })),
            muted: activeIndex !== null && i !== activeIndex,
          }))}
        />
      </div>
    </div>
  );
}

// ---------- meters ----------

/** The scale runs to 120%: the track is the cap, and the rest of the width is for what goes past it. */
const METER_MAX = 120;
const METER_CAP = CAP_PCT / METER_MAX;
const pos = (pct: number): string => `${(Math.min(METER_MAX, Math.max(0, pct)) / METER_MAX) * 100}%`;
const STATE_PAINT: Readonly<Record<PoolState, Pick<MeterFill, "tone" | "color">>> = {
  calm: { color: "var(--fixed)" },
  watch: { tone: "warn" },
  over: { tone: "danger" },
};

/**
 * A pool's month on the kit's meter: the fill is spent so far, the mark at 80% warns, the one at 100% is the cap, and the
 * pointer above is where the month ends at the last week's pace. "zoned" lays the watch tint and the hatched over band
 * under it; "bullet" is the bar alone. The state is named in words as well as color.
 */
export function CapMeter(props: { usage: PoolUsage; variant?: "zoned" | "bullet"; endLabel?: string }): ReactElement {
  const { usage, variant = "zoned", endLabel } = props;
  const { pool, state } = usage;
  const spent = usage.pct / CAP_PCT;
  return (
    <div className="lab-meter" data-variant={variant} data-state={state} data-pool={pool.id}>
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
          data-tone={state === "over" ? "red" : state === "watch" ? "orange" : undefined}
        >
          {STATE_LABEL[state]}
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a native <meter> cannot hold the zones, marks and pace marker */}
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
            <span className="lab-zone" data-zone="watch" />
            <span className="lab-zone" data-zone="over" />
          </span>
        ) : null}
        <ZonedMeter
          capShare={METER_CAP}
          segments={[{ id: "spent", x1: Math.min(1, spent), ...STATE_PAINT[state] }]}
          overflow={{ share: Math.max(0, spent - 1) }}
          marks={[
            { id: "warn", at: WARN_PCT / CAP_PCT },
            { id: "cap", at: 1 },
          ]}
        />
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
function SeriesToggles(props: { visible: readonly PoolId[]; onChange: (visible: PoolId[]) => void }): ReactElement {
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
              <SeriesSwatch kind="line" color={seriesColor(pool)} />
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
            <SpendBars data={totals} pools={POOLS} label="Daily spend, last 30 days" />
            <div className="lab-spark-pools">
              {POOLS.map((pool) => (
                <div key={pool.id} className="lab-spark-pool">
                  <span className="lab-legend">
                    <SeriesSwatch color={seriesColor(pool)} />
                    {pool.label}
                  </span>
                  <SpendBars
                    data={totals}
                    pools={[pool]}
                    label={`${pool.label} daily spend, last 30 days`}
                    height={34}
                  />
                </div>
              ))}
            </div>
          </section>
          <section className="lu-panel lab-chart-card" data-chart="meters">
            <header className="lab-chart-head">
              <div className="lab-chart-heading">
                <h2 className="lab-chart-title">Pools this month</h2>
                <p className="lab-chart-sub">Spend so far, 80% and cap marks, and the pace marker for Dec 31</p>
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
