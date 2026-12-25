// The Patterns pages: stacked bars, zoned meters, KPI cards, sparkbars and legends on the sample ledger. Every figure
// comes from ledger-data.ts, and every state a check needs is a knob (window.__LEDGER_LAB__.setKnobs).

import { Checkbox, Segmented, Tooltip, TooltipBreakdown } from "@n-uf/ledger-ui/controls";
import {
  KpiCard,
  KpiGrid,
  linearScale,
  type MeterFill,
  MeterGroup,
  type MeterMark,
  MeterRow,
  type MeterZone,
  monotonePath,
  niceScale,
  type PatternTone,
  SeriesLegend,
  type SeriesLegendItem,
  SeriesSwatch,
  type SparkBarBucket,
  SparkBars,
  StackedBar,
  type StackedBarProps,
  type StackedBarSegment,
  seriesPeak,
  share,
  thresholdLines,
  useChartScrub,
  useElementWidth,
  ZonedMeter,
} from "@n-uf/ledger-ui/patterns";
import { type ReactElement, type ReactNode, useRef, useState } from "react";
import { useKnobs } from "../lab.ts";
import { Readout, Specimen } from "../ui.tsx";
import {
  CAP_PCT,
  capSeries,
  type DayTotal,
  dailyTotals,
  dayDate,
  money,
  POOLS,
  type PoolId,
  percent,
  poolUsage,
  seriesColor,
  shortDate,
  WARN_PCT,
} from "./ledger-data.ts";

const POOL_IDS: readonly PoolId[] = POOLS.map((pool) => pool.id);
const MONTH = dailyTotals(POOL_IDS, 30);
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);
const share0 = (part: number, whole: number): string => `${Math.round(share(part, whole) * 100)}%`;

/** A labelled Segmented in the knob bar. */
function Choice<T extends string>(props: {
  id: string;
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}): ReactElement {
  return (
    <span className="lab-knob">
      <span className="lu-lbl" id={props.id}>
        {props.label}
      </span>
      <Segmented<T>
        aria-labelledby={props.id}
        size="sm"
        value={props.value}
        options={props.options.map(([value, label]) => ({ value, label }))}
        onChange={props.onChange}
      />
    </span>
  );
}

function Demo(props: { title: string; note?: string; wide?: boolean; testId?: string; children: ReactNode }) {
  return (
    <div className="lab-demo" data-wide={props.wide ? "" : undefined} data-testid={props.testId}>
      <span className="lu-lbl">{props.title}</span>
      {props.children}
      {props.note ? <p className="lab-note">{props.note}</p> : null}
    </div>
  );
}

// ---------- stacked bar ----------

type BarSize = NonNullable<StackedBarProps["size"]>;

const BASIS: readonly StackedBarSegment[] = [
  { id: "posted", value: 212, tone: "accent", ariaValueText: "Posted $212" },
  { id: "estimate", value: 64, tone: "accent", pattern: "hatch", ariaValueText: "Estimated $64" },
  { id: "credit", value: 38, tone: "neutral", pattern: "stripe", ariaValueText: "Credits $38" },
];
const BASIS_LEGEND: readonly SeriesLegendItem[] = [
  { id: "posted", label: "Posted", tone: "accent" },
  { id: "estimate", label: "Estimated", tone: "accent", swatchKind: "hatch" },
  { id: "credit", label: "Credits", tone: "neutral", swatchKind: "stripe" },
];

export function StackedBarSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("stacked-bar", {
    size: "md" as BarSize,
    days: "30" as "7" | "30",
    gap: false,
    room: false,
  });
  const window = MONTH.slice(-Number(knobs.days));
  const pools = POOLS.map((pool) => ({ pool, value: sum(window.map((day) => day.byPool[pool.id])) }));
  const total = sum(pools.map(({ value }) => value));
  return (
    <Specimen
      knobs={
        <>
          <Choice
            id="sb-size"
            label="Size"
            value={knobs.size}
            options={[
              ["xs", "5px"],
              ["sm", "8px"],
              ["md", "10px"],
            ]}
            onChange={(size) => setKnobs({ size })}
          />
          <Choice
            id="sb-days"
            label="Window"
            value={knobs.days}
            options={[
              ["7", "7d"],
              ["30", "30d"],
            ]}
            onChange={(days) => setKnobs({ days })}
          />
          <Checkbox label="Gaps" checked={knobs.gap} onChange={(gap) => setKnobs({ gap })} />
          <Checkbox label="Room left" checked={knobs.room} onChange={(room) => setKnobs({ room })} />
        </>
      }
    >
      <div className="lab-demo-grid lab-pt-grid" data-specimen="stacked-bar">
        <Demo
          wide
          title="Spend by pool"
          testId="sb-pools"
          note="Point at a part for its figures. Another window moves each part to its new width."
        >
          <StackedBar
            aria-label={`Spend by pool, last ${knobs.days} days`}
            size={knobs.size}
            gapPx={knobs.gap ? 2 : 0}
            minSegmentPx={3}
            total={knobs.room ? total * 1.25 : undefined}
            segments={pools.map(({ pool, value }) => ({
              id: pool.id,
              value,
              color: seriesColor(pool),
              ariaValueText: `${pool.label} ${money(value, 0)}`,
            }))}
            renderTooltip={(segment, index) => {
              const { pool, value } = pools[index]!;
              return (
                <TooltipBreakdown
                  heading={pool.label}
                  meta={`${knobs.days} days`}
                  rows={[
                    {
                      id: segment.id,
                      swatch: <SeriesSwatch color={seriesColor(pool)} />,
                      label: "Spend",
                      value: money(value),
                      detail: share0(value, total),
                    },
                  ]}
                />
              );
            }}
          />
          <SeriesLegend
            aria-label="Pools"
            items={pools.map(({ pool, value }) => ({
              id: pool.id,
              label: pool.label,
              color: seriesColor(pool),
              value: share0(value, total),
            }))}
          />
        </Demo>

        <Demo title="Three fills" testId="sb-fills" note="A hatch and a stripe also read without color.">
          <StackedBar aria-label="Spend basis" size={knobs.size} gapPx={knobs.gap ? 2 : 0} segments={BASIS} />
          <SeriesLegend dense items={BASIS_LEGEND} />
        </Demo>

        <Demo title="Least width" testId="sb-least" note="A part that holds anything is at least 3px wide.">
          <StackedBar
            aria-label="Runs by outcome"
            size={knobs.size}
            minSegmentPx={3}
            segments={[
              { id: "passed", value: 4120, tone: "ok", ariaValueText: "4,120 passed" },
              { id: "slow", value: 3, tone: "warn", ariaValueText: "3 slow" },
              { id: "skipped", value: 0, tone: "muted" },
              { id: "failed", value: 1, tone: "danger", ariaValueText: "1 failed" },
            ]}
          />
        </Demo>

        <Demo title="In a footer" testId="sb-foot" note="One tooltip for the whole bar.">
          <div className="lu-foot lab-pt-foot">
            <span>Spend basis</span>
            <div className="lab-pt-inline">
              <StackedBar
                aria-label="Spend basis"
                size="xs"
                segments={BASIS}
                tooltip={
                  <TooltipBreakdown
                    heading="Spend basis"
                    rows={BASIS.map((part, i) => ({
                      id: part.id,
                      swatch: <SeriesSwatch kind={BASIS_LEGEND[i]!.swatchKind} tone={part.tone} />,
                      label: BASIS_LEGEND[i]!.label,
                      value: money(part.value, 0),
                    }))}
                  />
                }
              />
            </div>
            <span className="lu-foot-sep" />
            <span>Dec 21</span>
          </div>
        </Demo>
      </div>
    </Specimen>
  );
}

// ---------- zoned meter ----------

type Reading = "calm" | "near" | "over";

/** What each reading multiplies the sample month by. */
const READING: Readonly<Record<Reading, number>> = { calm: 0.7, near: 1.25, over: 1.75 };
/** The day of the month as a share of it. */
const ELAPSED = 21 / 31;
/** The track is the cap; a fifth of the width past it is for what goes over. */
const CAP_SHARE = 0.8;

const ZONES: readonly MeterZone[] = [
  { id: "calm", widthShare: WARN_PCT / 100 },
  { id: "near", widthShare: 1 - WARN_PCT / 100, tone: "warn" },
];
const ALL_ZONES: readonly MeterZone[] = [
  { id: "neutral", widthShare: 0.25 },
  { id: "tint", widthShare: 0.25, tone: "tint" },
  { id: "warn", widthShare: 0.25, tone: "warn" },
  { id: "danger", widthShare: 0.25, tone: "danger" },
];
const TONES: readonly PatternTone[] = ["accent", "ok", "warn", "danger", "neutral", "ink", "muted"];

function toneOf(spent: number): PatternTone {
  return spent > 1 ? "danger" : spent >= WARN_PCT / 100 ? "warn" : "accent";
}

export function ZonedMeterSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("zoned-meter", { reading: "near" as Reading, zones: true, stale: false });
  const [raised, setRaised] = useState(0);
  const marks: readonly MeterMark[] = [
    { id: "warn", at: WARN_PCT / 100, kind: "divider" },
    { id: "cap", at: 1, tone: "danger" },
    { id: "today", at: ELAPSED, kind: "elapsed" },
  ];
  return (
    <Specimen
      knobs={
        <>
          <Choice
            id="zm-reading"
            label="Reading"
            value={knobs.reading}
            options={[
              ["calm", "Calm"],
              ["near", "Near"],
              ["over", "Over"],
            ]}
            onChange={(reading) => setKnobs({ reading })}
          />
          <Checkbox label="Zones" checked={knobs.zones} onChange={(zones) => setKnobs({ zones })} />
          <Checkbox label="Stale" checked={knobs.stale} onChange={(stale) => setKnobs({ stale })} />
        </>
      }
    >
      <div className="lab-demo-grid lab-pt-grid" data-specimen="zoned-meter">
        <Demo
          wide
          title="Pools against their caps"
          testId="zm-pools"
          note="The dashed mark is 80%, the red one the cap, the tall one today. What goes over the cap runs on past it."
        >
          <MeterGroup className="lab-pt-meters">
            {POOLS.map((pool) => {
              const spent = (poolUsage(pool).pct / 100) * READING[knobs.reading];
              const over = Math.max(0, spent - 1);
              return (
                <MeterRow
                  key={pool.id}
                  label={pool.label}
                  figure={percent(spent * 100)}
                  action={
                    <button
                      type="button"
                      className="lu-btn lab-pt-act"
                      aria-label={`Raise the cap of ${pool.label}`}
                      onClick={() => setRaised(raised + 1)}
                    >
                      Raise
                    </button>
                  }
                  meter={
                    <ZonedMeter
                      aria-label={`${pool.label}: ${percent(spent * 100)} of its cap, ${Math.round(ELAPSED * 100)}% of the month gone`}
                      capShare={CAP_SHARE}
                      segments={[{ id: "spent", x1: Math.min(1, spent), tone: toneOf(spent) }]}
                      overflow={{ share: over }}
                      zones={knobs.zones ? ZONES : undefined}
                      marks={marks}
                      stale={knobs.stale}
                    />
                  }
                />
              );
            })}
          </MeterGroup>
          <Readout label="Raised">
            <span data-testid="zm-raised">{raised}</span>
          </Readout>
        </Demo>

        <Demo
          title="Touching fills"
          testId="zm-seams"
          note="No seam where two fills meet, and only the ends of a run are round."
        >
          <ZonedMeter
            aria-label="Fixed, usage and estimate"
            stale={knobs.stale}
            segments={seamFills(knobs.reading)}
            marks={[{ id: "before", at: 0.62, kind: "ghost" }]}
          />
          <SeriesLegend
            dense
            items={[
              { id: "fixed", label: "Fixed", tone: "neutral" },
              { id: "usage", label: "Usage", tone: "accent" },
              { id: "estimate", label: "Estimated", tone: "accent", swatchKind: "hatch" },
            ]}
          />
        </Demo>

        <Demo
          title="Every tone on every zone"
          testId="zm-tones"
          note="Neutral, tint, warn and danger, a quarter each. Every fill reads on all four at 3:1."
        >
          <MeterGroup className="lab-pt-meters">
            {TONES.map((tone, i) => (
              <MeterRow
                key={tone}
                label={tone}
                meter={
                  <ZonedMeter
                    aria-label={`Tone ${tone}`}
                    zones={ALL_ZONES}
                    segments={[{ id: "fill", x1: 0.2 + i * 0.12, tone }]}
                    stale={knobs.stale}
                  />
                }
              />
            ))}
          </MeterGroup>
        </Demo>
      </div>
    </Specimen>
  );
}

function seamFills(reading: Reading): readonly MeterFill[] {
  const k = READING[reading] / READING.over;
  return [
    { id: "fixed", x1: 0.3 * k, tone: "neutral" },
    { id: "usage", x1: 0.7 * k, tone: "accent" },
    { id: "estimate", x1: 0.9 * k, tone: "accent", pattern: "hatch" },
  ];
}

// ---------- KPI grid ----------

function Lines(props: { rows: readonly (readonly [string, string])[] }): ReactElement {
  return (
    <dl className="lab-pt-lines">
      {props.rows.map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd className="lu-num">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function KpiGridSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("kpi-grid", { height: "short" as "short" | "tall" });
  const usages = POOLS.map((pool) => poolUsage(pool));
  const spent = sum(usages.map((usage) => usage.spent));
  const cap = sum(POOLS.map((pool) => pool.cap));
  const week = MONTH.slice(-14);
  return (
    <Specimen
      knobs={
        <Choice
          id="kpi-height"
          label="Details"
          value={knobs.height}
          options={[
            ["short", "Short"],
            ["tall", "Tall"],
          ]}
          onChange={(height) => setKnobs({ height })}
        />
      }
    >
      <div className="lab-pt-kpis" data-specimen="kpi-grid" data-height={knobs.height}>
        <KpiGrid>
          <KpiCard
            className="lu-panel lab-pt-kpi"
            label="Spend"
            meta="Dec"
            value={money(spent, 0)}
            visual={
              <SparkBars
                aria-label="Daily spend, last 14 days"
                height={28}
                buckets={week.map((day) => ({ id: day.date, value: day.total }))}
              />
            }
            detailLabel="Spend by day"
          >
            <Lines rows={week.toReversed().map((day) => [shortDate(day.date), money(day.total)] as const)} />
          </KpiCard>
          <KpiCard
            className="lu-panel lab-pt-kpi"
            label="Of the cap"
            meta={`of ${money(cap, 0)}`}
            value={percent((spent / cap) * 100)}
            visual={
              <ZonedMeter
                aria-label={`${percent((spent / cap) * 100)} of the cap`}
                segments={[{ id: "spent", x1: spent / cap, tone: toneOf(spent / cap) }]}
                marks={[{ id: "today", at: ELAPSED, kind: "elapsed" }]}
              />
            }
          >
            <Lines rows={usages.map((usage) => [usage.pool.label, percent(usage.pct)] as const)} />
          </KpiCard>
          <KpiCard
            className="lu-panel lab-pt-kpi"
            label="Basis"
            value={money(314, 0)}
            visual={<StackedBar aria-label="Spend basis" segments={BASIS} />}
          >
            <SeriesLegend dense items={BASIS_LEGEND} />
          </KpiCard>
          <KpiCard className="lu-panel lab-pt-kpi" label="Runs" meta="today" value="1,284" />
        </KpiGrid>
      </div>
      <p className="lab-note">
        Label, value and chart keep their rows whatever a card leaves out. Details scroll on their own: with more below
        they fade, and then take the focus too.
      </p>
    </Specimen>
  );
}

// ---------- sparkbars ----------

/** A free day in the sample, to point at a column with nothing in it. */
const FREE_DAY = 11;

const DAYS: readonly SparkBarBucket[] = MONTH.map((day, i) => {
  const usage = i === FREE_DAY ? 0 : day.byPool.fleet + day.byPool.edge;
  const fixed = i === FREE_DAY ? 0 : day.byPool.burst;
  const high = i !== FREE_DAY && day.total > 40;
  return {
    id: day.date,
    segments: [
      { id: "fixed", value: fixed, tone: "neutral" },
      { id: "usage", value: usage, tone: "accent" },
    ],
    ticks: high ? [{ id: "high", tone: "danger" }] : [],
    dividerBefore: day.date.endsWith("-01"),
    muted: i >= MONTH.length - 2,
    ariaValueText: `${dayDate(day.date)}: ${money(fixed + usage)}`,
  };
});

function dayRows(bucket: SparkBarBucket) {
  const [fixed, usage] = bucket.segments!;
  return [
    { id: "fixed", swatch: <SeriesSwatch tone="neutral" />, label: "Fixed", value: money(fixed!.value) },
    { id: "usage", swatch: <SeriesSwatch tone="accent" />, label: "Usage", value: money(usage!.value) },
  ];
}

const OWN = { height: 112, left: 34, right: 8, top: 8, bottom: 6 } as const;

/** A chart of the app's own on the same parts: the kit's scale, path and scrubbing, and its tooltip on a slice. */
function OwnChart(): ReactElement {
  const box = useRef<HTMLDivElement | null>(null);
  const width = useElementWidth(box, 320);
  const pool = POOLS[0]!;
  const points = capSeries(pool, 30);
  const { height, left, right, top, bottom } = OWN;
  const plotH = height - top - bottom;
  const scale = niceScale(Math.max(CAP_PCT * 1.1, seriesPeak([{ values: points.map((point) => point.pct) }])), 4);
  const rise = linearScale(scale.max, plotH);
  const yOf = (pct: number): number => top + plotH - rise(pct);
  const xOf = (i: number): number => left + (i / (points.length - 1)) * Math.max(0, width - left - right);
  const words = (i: number): string => `${dayDate(points[i]!.date)}: ${percent(points[i]!.pct)} of the cap`;
  const lines = thresholdLines([0.5, WARN_PCT / 100], (at) => yOf(at * CAP_PCT), yOf(CAP_PCT), top + plotH);

  const { surfaceRef, activeIndex, anchorRect, clear, surfaceProps } = useChartScrub({
    count: points.length,
    getLocalRect: (i) => ({ x: xOf(i), y: 0, width: 0, height }),
    getAnnouncement: words,
  });
  const at = activeIndex ?? points.length - 1;

  return (
    <div ref={box} className="lab-pt-wide">
      <div
        ref={surfaceRef}
        className="lab-pt-own"
        role="application"
        aria-label={`${pool.label}, share of the cap by day`}
        {...surfaceProps}
      >
        <svg className="lab-pt-own-svg" width="100%" height={height} aria-hidden="true">
          {[0, CAP_PCT].map((pct) => (
            <g key={pct}>
              <line className="lab-pt-axis" x1={left} x2={width - right} y1={yOf(pct)} y2={yOf(pct)} />
              <text className="lab-pt-text" x={left - 6} y={yOf(pct)} dy="0.32em" textAnchor="end">
                {pct}%
              </text>
            </g>
          ))}
          {lines.map((line) => (
            <g key={line.share}>
              <line className="lab-pt-axis" data-dashed="" x1={left} x2={width - right} y1={line.y} y2={line.y} />
              {line.placement === null ? null : (
                <text className="lab-pt-text" x={left - 6} y={line.y} dy="0.32em" textAnchor="end">
                  {line.share * 100}%
                </text>
              )}
            </g>
          ))}
          <path className="lab-pt-line" d={monotonePath(points.map((point, i) => [xOf(i), yOf(point.pct)] as const))} />
          <g className="lab-pt-cursor" data-active={activeIndex === null ? undefined : ""}>
            <line x1={xOf(at)} x2={xOf(at)} y1={top} y2={top + plotH} />
            <circle cx={xOf(at)} cy={yOf(points[at]!.pct)} r={4} />
          </g>
        </svg>
      </div>
      <Tooltip
        open={activeIndex !== null}
        onOpenChange={(open) => {
          if (!open) clear();
        }}
        anchorRef={box}
        anchorRect={anchorRect}
        interactive={false}
        content={
          activeIndex === null ? null : (
            <TooltipBreakdown
              heading={dayDate(points[activeIndex]!.date)}
              rows={[
                {
                  id: pool.id,
                  swatch: <SeriesSwatch kind="line" color={seriesColor(pool)} />,
                  label: pool.label,
                  value: percent(points[activeIndex]!.pct),
                },
              ]}
            />
          )
        }
      />
    </div>
  );
}

export function SparkBarsSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("spark-bars", { ticks: true, days: "30" as "14" | "30" });
  const [active, setActive] = useState<number | null>(null);
  const buckets = DAYS.slice(-Number(knobs.days));
  const shown = active === null ? undefined : buckets[active];
  return (
    <Specimen
      knobs={
        <>
          <Choice
            id="sp-days"
            label="Window"
            value={knobs.days}
            options={[
              ["14", "14d"],
              ["30", "30d"],
            ]}
            onChange={(days) => setKnobs({ days })}
          />
          <Checkbox label="Tick band" checked={knobs.ticks} onChange={(ticks) => setKnobs({ ticks })} />
        </>
      }
    >
      <div className="lab-demo-grid lab-pt-grid" data-specimen="spark-bars">
        <Demo
          wide
          title="Daily spend"
          testId="sp-daily"
          note="Point anywhere above a day, one with no spend too, or press Tab and use the arrow, Page, Home and End keys. Escape lets go. The last two days are not final."
        >
          <SparkBars
            aria-label={`Daily spend, last ${knobs.days} days`}
            height={72}
            tickBandPx={knobs.ticks ? 3 : 0}
            buckets={buckets}
            onActiveIndexChange={setActive}
            renderTooltip={(bucket, index) => (
              <TooltipBreakdown
                heading={dayDate(bucket.id)}
                meta={money(sum(bucket.segments!.map((segment) => segment.value)))}
                rows={dayRows(bucket)}
                note={index >= buckets.length - 2 ? "Not final" : undefined}
              />
            )}
          />
          <div className="lab-row">
            <SeriesLegend
              dense
              items={[
                { id: "fixed", label: "Fixed", tone: "neutral" },
                { id: "usage", label: "Usage", tone: "accent" },
              ]}
            />
            <Readout label="Day">
              <span className="lab-pt-day" data-testid="sp-active" data-index={active ?? undefined}>
                {shown ? shortDate(shown.id) : "—"}
              </span>
            </Readout>
          </div>
        </Demo>

        <Demo title="To look at" testId="sp-plain" note="Without a tooltip it is one image, and no Tab stop.">
          <SparkBars
            aria-label="Runs an hour, today"
            buckets={[3, 1, 0, 0, 2, 9, 14, 22, 31, 28, 24, 26, 30, 18, 7, 4].map((value, hour) => ({
              id: `${hour}h`,
              value,
            }))}
          />
        </Demo>

        <Demo
          title="A chart of your own"
          testId="sp-own"
          note="useChartScrub, a tooltip on its anchorRect and the path and scale functions."
        >
          <OwnChart />
        </Demo>
      </div>
    </Specimen>
  );
}

// ---------- series legend ----------

const KINDS: readonly SeriesLegendItem[] = [
  { id: "rect", label: "Posted", tone: "accent" },
  { id: "hatch", label: "Estimated", tone: "accent", swatchKind: "hatch" },
  { id: "stripe", label: "Credits", tone: "neutral", swatchKind: "stripe" },
  { id: "line", label: "Pace", tone: "ink", swatchKind: "line" },
  { id: "dashed", label: "Last month", tone: "muted", swatchKind: "dashed" },
];

/** The tallest day with every pool shown: hiding one never rescales the others. */
const PEAK = Math.max(...MONTH.map((day) => day.total));

function poolBucket(day: DayTotal, hidden: ReadonlySet<string>): SparkBarBucket {
  return {
    id: day.date,
    segments: POOLS.map((pool) => ({
      id: pool.id,
      value: hidden.has(pool.id) ? 0 : day.byPool[pool.id],
      color: seriesColor(pool),
    })),
  };
}

export function SeriesLegendSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("series-legend", { dense: false });
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const shown = POOLS.filter((pool) => !hidden.has(pool.id));
  return (
    <Specimen knobs={<Checkbox label="Dense" checked={knobs.dense} onChange={(dense) => setKnobs({ dense })} />}>
      <div className="lab-demo-grid lab-pt-grid" data-specimen="series-legend">
        <Demo
          wide
          title="Spend by pool"
          testId="sl-pools"
          note="A click hides a pool or shows it again. With Alt or Command it shows alone, and once more brings all of them back. No name moves, and the scale stays."
        >
          <SparkBars
            aria-label={`Daily spend of ${shown.map((pool) => pool.label).join(", ") || "no pool"}, last 30 days`}
            height={72}
            max={PEAK}
            buckets={MONTH.map((day) => poolBucket(day, hidden))}
          />
          <div className="lab-row">
            <SeriesLegend
              aria-label="Pools shown"
              dense={knobs.dense}
              items={POOLS.map((pool) => ({ id: pool.id, label: pool.label, color: seriesColor(pool) }))}
              hidden={hidden}
              onHiddenChange={setHidden}
            />
            <span className="lab-sibling" data-sibling="">
              Sibling
            </span>
          </div>
        </Demo>

        <Demo title="To read" testId="sl-kinds" note="Five swatches, each drawn like the mark it names.">
          <SeriesLegend aria-label="Marks" dense={knobs.dense} items={KINDS} />
        </Demo>

        <Demo title="In a tooltip" testId="sl-tip" note="The same swatch beside the same name.">
          <Tooltip
            content={
              <TooltipBreakdown
                heading="Dec 21"
                rows={KINDS.map((item) => ({
                  id: item.id,
                  swatch: <SeriesSwatch kind={item.swatchKind} tone={item.tone} />,
                  label: item.label,
                }))}
              />
            }
          >
            <button type="button" className="lu-btn">
              Marks
            </button>
          </Tooltip>
        </Demo>
      </div>
    </Specimen>
  );
}
