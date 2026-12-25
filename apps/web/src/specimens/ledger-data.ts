// Sample data for the Charts and Tiling dashboard explorations: three compute pools with daily spend over 120 days,
// generated from a fixed seed so every run, screenshot and check sees the same figures. The pages say "sample data".

import { shiftIsoDate, splitIsoDate } from "@n-uf/ledger-ui/dates";
import type { PoolMarkId } from "./pool-marks.ts";

export type PoolId = "burst" | "fleet" | "edge";
export type PoolState = "calm" | "watch" | "over";

export interface Pool {
  readonly id: PoolId;
  readonly label: string;
  readonly mark: PoolMarkId;
  /** The monthly cap in dollars. */
  readonly cap: number;
  /** Its categorical slot, 1–3: color follows the pool, never its rank. */
  readonly slot: 1 | 2 | 3;
}

export const POOLS: readonly Pool[] = [
  { id: "burst", label: "n-uf Burst", mark: "burst", cap: 480, slot: 1 },
  { id: "fleet", label: "n-uf Fleet", mark: "fleet", cap: 320, slot: 2 },
  { id: "edge", label: "n-uf Edge", mark: "edge", cap: 180, slot: 3 },
];

/** A pool's color in a chart: its slot in explorations.css, which follows the theme. */
export function seriesColor(pool: Pool): string {
  return `var(--lab-series-${pool.slot})`;
}

/** The last day of the sample. */
export const AS_OF = "2026-12-21";
/** Days of history before AS_OF, AS_OF included. */
export const HISTORY_DAYS = 120;
/** The earliest "as of" a page may choose: 90-day windows still fit. */
export const EARLIEST_AS_OF = shiftIsoDate(AS_OF, -(HISTORY_DAYS - 91));

export const WARN_PCT = 80;
export const CAP_PCT = 100;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The ISO date of day `i`, where day HISTORY_DAYS - 1 is AS_OF. */
export function dateAt(i: number): string {
  return shiftIsoDate(AS_OF, i - (HISTORY_DAYS - 1));
}

/** The index of an ISO date in the sample, clamped into it. */
export function indexOf(iso: string): number {
  const a = Date.UTC(...(isoParts(AS_OF) as [number, number, number]));
  const b = Date.UTC(...(isoParts(iso) as [number, number, number]));
  const i = HISTORY_DAYS - 1 - Math.round((a - b) / 86_400_000);
  return Math.min(HISTORY_DAYS - 1, Math.max(0, i));
}

function isoParts(iso: string): [number, number, number] {
  const p = splitIsoDate(iso);
  return p ? [p.year, p.month - 1, p.day] : [2026, 11, 21];
}

function weekday(iso: string): number {
  return new Date(Date.UTC(...isoParts(iso))).getUTCDay();
}

/** Each pool's base daily spend, its drift over the sample, and how noisy it is. */
const SHAPES: Readonly<Record<PoolId, { base: number; drift: number; noise: number; seed: number }>> = {
  burst: { base: 12.4, drift: 0.55, noise: 0.32, seed: 11 },
  fleet: { base: 8.6, drift: -0.08, noise: 0.28, seed: 23 },
  edge: { base: 4.1, drift: 0.85, noise: 0.45, seed: 37 },
};

/** Daily spend in dollars, HISTORY_DAYS long, per pool. */
const DAILY: Readonly<Record<PoolId, readonly number[]>> = Object.fromEntries(
  POOLS.map((pool) => {
    const shape = SHAPES[pool.id];
    const rand = mulberry32(shape.seed);
    const values: number[] = [];
    for (let i = 0; i < HISTORY_DAYS; i++) {
      const day = weekday(dateAt(i));
      const week = day === 0 || day === 6 ? 0.45 : 1;
      const trend = 1 + shape.drift * (i / HISTORY_DAYS);
      const wave = 1 + 0.12 * Math.sin((i / 9) * Math.PI);
      const noise = 1 + shape.noise * (rand() * 2 - 1);
      // A release crunch in the last two weeks for Edge.
      const spike = pool.id === "edge" && i > HISTORY_DAYS - 15 ? 1.35 : 1;
      values.push(Math.round(shape.base * week * trend * wave * noise * spike * 100) / 100);
    }
    return [pool.id, values];
  }),
) as unknown as Record<PoolId, readonly number[]>;

export function dailySpend(pool: PoolId, i: number): number {
  return DAILY[pool][Math.min(HISTORY_DAYS - 1, Math.max(0, i))] ?? 0;
}

/** Rolling 30-day spend as a percentage of the pool's monthly cap, on day `i`. */
export function rollingPct(pool: Pool, i: number): number {
  let sum = 0;
  for (let k = Math.max(0, i - 29); k <= i; k++) sum += dailySpend(pool.id, k);
  // Early days have fewer than 30 behind them: scale up to a 30-day equivalent.
  const span = Math.min(30, i + 1);
  return ((sum * (30 / span)) / pool.cap) * 100;
}

export interface CapPoint {
  readonly date: string;
  readonly pct: number;
}

/** The last `days` days up to `end` (an index), as % of cap. */
export function capSeries(pool: Pool, days: number, end = HISTORY_DAYS - 1): readonly CapPoint[] {
  const out: CapPoint[] = [];
  for (let i = end - days + 1; i <= end; i++) out.push({ date: dateAt(i), pct: rollingPct(pool, i) });
  return out;
}

export interface DayTotal {
  readonly date: string;
  readonly total: number;
  readonly byPool: Readonly<Record<PoolId, number>>;
}

/** Daily totals for the last `days` days up to `end`, over the given pools. */
export function dailyTotals(pools: readonly PoolId[], days = 30, end = HISTORY_DAYS - 1): readonly DayTotal[] {
  const out: DayTotal[] = [];
  for (let i = end - days + 1; i <= end; i++) {
    const byPool = Object.fromEntries(POOLS.map((p) => [p.id, dailySpend(p.id, i)])) as Record<PoolId, number>;
    out.push({ date: dateAt(i), total: pools.reduce((sum, id) => sum + byPool[id], 0), byPool });
  }
  return out;
}

export interface PoolUsage {
  readonly pool: Pool;
  /** Month to date, dollars. */
  readonly spent: number;
  /** Month to date as % of cap. */
  readonly pct: number;
  /** Where the month ends at the pace of the last 7 days, as % of cap. */
  readonly projectedPct: number;
  readonly projected: number;
  readonly state: PoolState;
  readonly daysLeft: number;
}

export function stateOf(pct: number): PoolState {
  return pct > CAP_PCT ? "over" : pct >= WARN_PCT ? "watch" : "calm";
}

export const STATE_LABEL: Readonly<Record<PoolState, string>> = { calm: "Calm", watch: "Watch", over: "Over cap" };

/** A pool's month so far on day `end`, and its projection for the month's last day. */
export function poolUsage(pool: Pool, end = HISTORY_DAYS - 1): PoolUsage {
  const iso = dateAt(end);
  const [year, month, day] = isoParts(iso);
  const monthDays = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  let spent = 0;
  for (let k = end - day + 1; k <= end; k++) spent += dailySpend(pool.id, k);
  let week = 0;
  for (let k = end - 6; k <= end; k++) week += dailySpend(pool.id, k);
  const daysLeft = monthDays - day;
  const projected = spent + (week / 7) * daysLeft;
  const pct = (spent / pool.cap) * 100;
  const projectedPct = (projected / pool.cap) * 100;
  return { pool, spent, pct, projected, projectedPct, state: stateOf(projectedPct), daysLeft };
}

// ---------- ledger ----------

export type LedgerStatus = "posted" | "pending" | "estimate" | "over";

export interface LedgerRow {
  readonly id: string;
  readonly date: string;
  /** The pool's mark; `local` for a line that belongs to no pool. */
  readonly mark: PoolMarkId;
  readonly pool: PoolId | null;
  readonly item: string;
  readonly amount: number;
  readonly status: LedgerStatus;
}

const ITEMS: Readonly<Record<PoolMarkId, readonly string[]>> = {
  burst: ["Check runs", "Browser QA", "Build cache"],
  fleet: ["Mutant sweep", "Preview builds", "Package store"],
  edge: ["ARM workers", "Burst jobs", "Preview builds"],
  local: ["Local runner", "Power and cooling"],
};

/** About three weeks of ledger lines up to `end`, newest first. */
export function ledgerRows(end = HISTORY_DAYS - 1): readonly LedgerRow[] {
  const rand = mulberry32(97 + end);
  const rows: LedgerRow[] = [];
  for (let back = 0; back < 21; back++) {
    const i = end - back;
    const marks: PoolMarkId[] = back % 3 === 0 ? ["burst", "fleet", "local"] : ["burst", "edge"];
    for (const mark of marks) {
      const pool = mark === "local" ? null : (mark as PoolId);
      const items = ITEMS[mark];
      const item = items[Math.floor(rand() * items.length)]!;
      const amount = pool ? dailySpend(pool, i) * (0.55 + rand() * 0.6) : 3 + rand() * 4;
      const status: LedgerStatus =
        back === 0
          ? "estimate"
          : back < 3
            ? "pending"
            : pool && rollingPct(POOLS.find((p) => p.id === pool)!, i) > CAP_PCT
              ? "over"
              : "posted";
      rows.push({ id: `${dateAt(i)}-${mark}`, date: dateAt(i), mark, pool, item, amount, status });
    }
  }
  return rows;
}

export const STATUS_LABEL: Readonly<Record<LedgerStatus, string>> = {
  posted: "Posted",
  pending: "Pending",
  estimate: "Estimate",
  over: "Over cap",
};

// ---------- formatting ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** "Dec 21" */
export function shortDate(iso: string): string {
  const [, month, day] = isoParts(iso);
  return `${MONTHS[month]} ${day}`;
}

/** "Mon, Dec 21" */
export function dayDate(iso: string): string {
  return `${DAYS[weekday(iso)]}, ${shortDate(iso)}`;
}

export function money(value: number, digits = 2): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function percent(value: number): string {
  return `${value.toFixed(1)}%`;
}
