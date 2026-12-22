// What the tiling dashboard's panes read: the figures behind the KPI cards, the ledger lines under the filters, the
// shares (by pool, workload, repo, status and category), the per-pool rollups and the runway at each pace. Pure
// functions of the toolbar's filters, so every pane, header summary and status strip agrees.

import {
  dailySpend,
  dailyTotals,
  dateAt,
  type LedgerRow,
  type LedgerStatus,
  ledgerRows,
  POOLS,
  type Pool,
  type PoolId,
  type PoolUsage,
  poolUsage,
  rollingPct,
  stateOf,
  WARN_PCT,
} from "./ledger-data.ts";
import type { PoolMarkId } from "./pool-marks.ts";

export interface Filters {
  readonly pools: readonly PoolId[];
  readonly days: number;
  readonly end: number;
  readonly estimates: boolean;
}

/** The figures the KPI cards and every pane's header summary read, from the live filters. */
export function summarize(filters: Filters) {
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
    usages,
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

export type Summary = ReturnType<typeof summarize>;

/** The ledger's lines under the filters, newest first as the data comes. */
export function filteredRows(filters: Filters): readonly LedgerRow[] {
  const { pools, end, estimates } = filters;
  return ledgerRows(end).filter(
    (row) => (row.pool === null || pools.includes(row.pool)) && (estimates || row.status !== "estimate"),
  );
}

// ---------- activity ----------

export interface ActivityEvent {
  readonly id: string;
  readonly date: string;
  readonly mark: PoolMarkId;
  readonly text: string;
  /** What the event is about: a posting's day, or the pool's projected month for a threshold crossing. */
  readonly amount: number;
  readonly tone?: string;
}

/** Threshold crossings and postings of the chosen pools over the last two weeks, newest first. */
export function activityEvents(pools: readonly PoolId[], end: number): readonly ActivityEvent[] {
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
          mark: pool.mark,
          text: `${pool.label} pace crossed its cap`,
          amount: now.projected,
          tone: "red",
        });
      else if (before < WARN_PCT && now.projectedPct >= WARN_PCT)
        out.push({
          id: `${i}-${pool.id}-warn`,
          date: dateAt(i),
          mark: pool.mark,
          text: `${pool.label} pace passed 80%`,
          amount: now.projected,
          tone: "orange",
        });
      else if (back % 4 === 0)
        out.push({
          id: `${i}-${pool.id}-post`,
          date: dateAt(i),
          mark: pool.mark,
          text: `${pool.label} posted`,
          amount: dailySpend(pool.id, i),
        });
    }
  }
  return out;
}

// ---------- shares ----------

/** The colors a share can take: three categorical slots, a neutral, and the status hues. */
export type Hue = "s1" | "s2" | "s3" | "mute" | "red" | "blue" | "orange";

export const STATUS_ORDER: readonly LedgerStatus[] = ["posted", "over", "pending", "estimate"];

export const STATUS_HUE: Readonly<Record<LedgerStatus, Hue>> = {
  posted: "mute",
  over: "red",
  pending: "blue",
  estimate: "orange",
};

export const STATUS_SHORT: Readonly<Record<LedgerStatus, string>> = {
  posted: "posted",
  over: "over cap",
  pending: "pending",
  estimate: "est",
};

export interface StatusShare {
  readonly status: LedgerStatus;
  readonly count: number;
  readonly amount: number;
  /** Share of the lines, 0–100. */
  readonly pct: number;
}

/** The ledger lines by status, in a fixed order, with their share of the line count. */
export function statusMix(rows: readonly LedgerRow[]): readonly StatusShare[] {
  const total = Math.max(1, rows.length);
  return STATUS_ORDER.map((status) => {
    const of = rows.filter((row) => row.status === status);
    return {
      status,
      count: of.length,
      amount: of.reduce((sum, row) => sum + row.amount, 0),
      pct: (of.length / total) * 100,
    };
  });
}

/** How much of the money is posted and how much is still an estimate, 0–100. */
export function spendBasis(rows: readonly LedgerRow[]): { readonly postedPct: number; readonly estimatePct: number } {
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  const estimate = rows.filter((row) => row.status === "estimate").reduce((sum, row) => sum + row.amount, 0);
  const estimatePct = total > 0 ? (estimate / total) * 100 : 0;
  return { postedPct: 100 - estimatePct, estimatePct };
}

export interface Share {
  readonly key: string;
  readonly label: string;
  readonly amount: number;
  /** Share of the money, 0–100. */
  readonly pct: number;
  readonly hue: Hue;
}

const SLOT_HUES: readonly Hue[] = ["s1", "s2", "s3", "mute"];

/** The biggest `limit` groups of the lines by `keyOf`, each with its share of the whole. */
export function shares(
  rows: readonly LedgerRow[],
  keyOf: (row: LedgerRow) => string,
  labelOf: (key: string) => string,
  limit = 4,
  hueOf?: (key: string, rank: number) => Hue,
): readonly Share[] {
  const sums = new Map<string, number>();
  for (const row of rows) sums.set(keyOf(row), (sums.get(keyOf(row)) ?? 0) + row.amount);
  const total = [...sums.values()].reduce((a, b) => a + b, 0) || 1;
  return [...sums.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key, amount], rank) => ({
      key,
      label: labelOf(key),
      amount,
      pct: (amount / total) * 100,
      hue: hueOf ? hueOf(key, rank) : (SLOT_HUES[Math.min(rank, SLOT_HUES.length - 1)] ?? "mute"),
    }));
}

/** The n-uf repository each workload is charged to. */
export const REPO_OF_ITEM: Readonly<Record<string, string>> = {
  "Check runs": "n-uf/ledger-ui",
  "Browser QA": "n-uf/hypr-tiling",
  "Build cache": "n-uf/motion",
  "Mutant sweep": "n-uf/doodl",
  "Preview builds": "n-uf/debugsy",
  "Package store": "n-uf/ledger-ui",
  "ARM workers": "n-uf/motion",
  "Burst jobs": "n-uf/hypr-tiling",
  "Local runner": "n-uf/doodl",
  "Power and cooling": "n-uf/debugsy",
};

/** The coarse kind of each workload. */
export const CATEGORY_OF_ITEM: Readonly<Record<string, string>> = {
  "Check runs": "Compute",
  "Browser QA": "Compute",
  "Mutant sweep": "Compute",
  "ARM workers": "Compute",
  "Burst jobs": "Compute",
  "Local runner": "Compute",
  "Build cache": "Storage",
  "Package store": "Storage",
  "Preview builds": "Previews",
  "Power and cooling": "Power",
};

export function poolLabel(row: LedgerRow): string {
  return row.pool ? (POOLS.find((p) => p.id === row.pool)?.label ?? row.mark) : "Local";
}

// ---------- rollups and runway ----------

export interface RollupRow {
  readonly pool: Pool;
  readonly usage: PoolUsage;
  /** Average dollars a day over the window. */
  readonly avgDay: number;
  readonly windowSpend: number;
}

export function rollups(filters: Filters): readonly RollupRow[] {
  const { pools, days, end } = filters;
  return POOLS.filter((p) => pools.includes(p.id)).map((pool) => {
    let windowSpend = 0;
    for (let i = end - days + 1; i <= end; i++) windowSpend += dailySpend(pool.id, i);
    return { pool, usage: poolUsage(pool, end), avgDay: windowSpend / Math.max(1, days), windowSpend };
  });
}

export interface Runway {
  readonly pool: Pool;
  readonly usage: PoolUsage;
  readonly left: number;
  readonly avg7: number;
  readonly avg30: number;
  /** Month-end spend at the last week's pace, and at the last 30 days' pace. */
  readonly proj7: number;
  readonly proj30: number;
  /** Days until the cap at the last week's pace: 0 when it is gone, null when the pace never reaches it. */
  readonly runwayDays: number | null;
}

export function runways(filters: Filters): readonly Runway[] {
  const { pools, end } = filters;
  const mean = (pool: PoolId, days: number): number => {
    let sum = 0;
    for (let i = end - days + 1; i <= end; i++) sum += dailySpend(pool, i);
    return sum / days;
  };
  return POOLS.filter((p) => pools.includes(p.id)).map((pool) => {
    const usage = poolUsage(pool, end);
    const avg7 = mean(pool.id, 7);
    const avg30 = mean(pool.id, 30);
    const left = pool.cap - usage.spent;
    const reachable = avg7 > 0 ? left / avg7 : Number.POSITIVE_INFINITY;
    return {
      pool,
      usage,
      left,
      avg7,
      avg30,
      proj7: usage.spent + avg7 * usage.daysLeft,
      proj30: usage.spent + avg30 * usage.daysLeft,
      runwayDays: left <= 0 ? 0 : reachable > usage.daysLeft ? null : reachable,
    };
  });
}

/** The highest cap % any chosen pool reached in the window, and where. */
export function peakCap(filters: Filters): { readonly pct: number; readonly pool: Pool; readonly date: string } | null {
  const { pools, days, end } = filters;
  let best: { pct: number; pool: Pool; date: string } | null = null;
  for (const pool of POOLS.filter((p) => pools.includes(p.id))) {
    for (let i = end - days + 1; i <= end; i++) {
      const pct = rollingPct(pool, i);
      if (!best || pct > best.pct) best = { pct, pool, date: dateAt(i) };
    }
  }
  return best;
}
