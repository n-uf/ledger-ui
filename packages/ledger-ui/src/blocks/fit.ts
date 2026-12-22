// Which columns a table shows at a width: pure functions of the width, each column's measured need and the widths the
// user set. The same inputs give the same columns whichever way the width got there, so nothing flaps. No React; only
// `freezeTransitions` and `measureGridColLeast` at the end touch the DOM.

/** The least width a table's name column keeps while optional columns can still drop. */
export const NAME_FLOOR = 112;
/** The widest natural width `measureGridColLeast` reports: one very long text must not set a column's least width. */
const GRID_LEAST_MAX = 600;
/** On each row while `measureGridColLeast` measures; see blocks.css. */
const MEASURING_ROW = "lu-tbl-measuring-row";

type Widths<K extends string> = Readonly<Partial<Record<K, number>>>;

/** A width that can be used: finite and above zero. Anything else counts as not set. */
function widthOf(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * The width each measured column asks for: its natural need, cut to `cap`, then raised by the width the user set. A user
 * width never takes a column below its need, and may take it above its cap.
 */
export function effectiveNeedsOf<K extends string>(
  naturalNeeds: Widths<K>,
  userWidths?: Widths<K>,
  cap?: Widths<K>,
): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  for (const col of Object.keys(naturalNeeds) as K[]) {
    const natural = widthOf(naturalNeeds[col]);
    const limit = widthOf(cap?.[col]);
    out[col] = Math.max(limit > 0 ? Math.min(natural, limit) : natural, Math.round(widthOf(userWidths?.[col])));
  }
  return out;
}

export interface ChosenColumns<K extends string> {
  /** The columns of `order` that dropped. */
  readonly hidden: readonly K[];
  /** The columns of `never`, then the ones of `order` that fit. */
  readonly shown: readonly K[];
  /** Even the shown columns do not fit beside the floor. */
  readonly unfit: boolean;
  /** The width the shown columns and the floor take. */
  readonly minWidthPx: number;
}

/**
 * The columns that fit in `width`: `floor` (the name column's room) and every column of `never` come first, then the
 * columns of `order` for as long as they fit. The first that does not ends the run, so a wider table never shows fewer.
 */
export function chooseColumns<K extends string>(
  width: number,
  needs: Widths<K>,
  order: readonly K[],
  never: readonly K[],
  floor: number = NAME_FLOOR,
): ChosenColumns<K> {
  const shown = [...new Set(never)];
  const optional = [...new Set(order)].filter((col) => !shown.includes(col));
  let used = floor;
  for (const col of shown) used += widthOf(needs[col]);
  let kept = 0;
  for (const col of optional) {
    const next = used + widthOf(needs[col]);
    if (next > width) break;
    used = next;
    kept++;
  }
  return {
    hidden: optional.slice(kept),
    shown: [...shown, ...optional.slice(0, kept)],
    unfit: used > width,
    minWidthPx: used,
  };
}

/** The classes naming the columns of `order` that are not shown, e.g. `"lu-x-tag lu-x-range"`; empty when all are. */
export function droppedClasses(
  shown: readonly string[] | ReadonlySet<string>,
  order: readonly string[],
  prefix = "lu",
): string {
  const kept = new Set(shown);
  return order
    .filter((col) => !kept.has(col))
    .map((col) => `${prefix}-x-${col}`)
    .join(" ");
}

export interface ResolveTableFitInput<K extends string> {
  /** The room the table has. */
  readonly width: number;
  /** Each column's measured width. The name column needs none: it takes what is left. */
  readonly naturalNeeds: Widths<K>;
  /** The columns that can drop, the one kept longest first. */
  readonly order: readonly K[];
  readonly neverDrop: readonly K[];
  /** The column that takes the room that is left. */
  readonly nameCol?: K | undefined;
  /** Columns drop to leave the name this much. Default: 112. Use 0 for a table without a name column. */
  readonly nameFloor?: number | undefined;
  /** The table scrolls sideways rather than give the name less than this. Default: `nameFloor`. */
  readonly minNameFloor?: number | undefined;
  readonly cap?: Widths<K> | undefined;
  readonly userWidths?: Widths<K> | undefined;
  /** The column being dragged. It is always shown, and `frozenShown` holds the others where they were. */
  readonly activeResizeCol?: K | null | undefined;
  /** The columns shown when the drag began. */
  readonly frozenShown?: ReadonlySet<K> | null | undefined;
}

export interface ResolveTableFitResult<K extends string> {
  /** The dropped columns, in `order`. */
  readonly hidden: readonly K[];
  /** Every column drawn, the name column included. */
  readonly shown: ReadonlySet<K>;
  /** The width of each measured column, and the width the name column ends up with. */
  readonly widths: Widths<K>;
  /** The name column's own width when the user has not set one: a resize to it or below goes back to automatic. */
  readonly nameMin: number;
  /** The table's least width: the shown columns plus the least the name may have. */
  readonly minWidthPx: number;
  /** The table is wider than its room and scrolls sideways. */
  readonly unfit: boolean;
}

/**
 * The whole fit. A column the user resized drops only after every optional column they left alone, and while one is being
 * dragged no column comes or goes: the table grows past its room (`unfit`) instead of dropping the column under the
 * pointer.
 */
export function resolveTableFit<K extends string>(input: ResolveTableFitInput<K>): ResolveTableFitResult<K> {
  const { naturalNeeds, nameCol, cap, userWidths } = input;
  const width = widthOf(input.width);
  const nameFloor = input.nameFloor ?? NAME_FLOOR;
  const minNameFloor = input.minNameFloor ?? nameFloor;
  const active = input.activeResizeCol ?? null;
  const frozen = active === null ? null : (input.frozenShown ?? null);

  const needs = effectiveNeedsOf(naturalNeeds, userWidths, cap);
  const never = new Set(input.neverDrop.filter((col) => col !== nameCol));
  const order = [...new Set(input.order)].filter((col) => col !== nameCol && !never.has(col));
  if (active !== null && order.includes(active)) never.add(active);

  const customized = (col: K): boolean => widthOf(userWidths?.[col]) > 0;
  const queue = [...order.filter(customized), ...order.filter((col) => !customized(col))];
  const pinned = [...never];
  const userName = nameCol === undefined ? 0 : Math.round(widthOf(userWidths?.[nameCol]));

  const chosen = frozen
    ? [...pinned, ...order.filter((col) => !never.has(col) && frozen.has(col))]
    : chooseColumns(width, needs, queue, pinned, Math.max(nameFloor, userName)).shown;
  const sum = (cols: readonly K[]): number => cols.reduce((total, col) => total + widthOf(needs[col]), 0);
  const used = sum(chosen);
  // What the other columns take when the name is left to itself; a widened name may have pushed some of them out.
  const usedAtRest = userName > 0 ? sum(chooseColumns(width, needs, queue, pinned, nameFloor).shown) : used;

  const nameLeast = Math.max(minNameFloor, userName);
  const minWidthPx = nameLeast + used;
  const shown = new Set(chosen);
  const hidden = order.filter((col) => !shown.has(col));
  if (nameCol !== undefined) {
    shown.add(nameCol);
    needs[nameCol] = Math.max(nameLeast, width - used);
  }
  return {
    hidden,
    shown,
    widths: needs,
    nameMin: Math.max(minNameFloor, width - Math.max(used, usedAtRest)),
    minWidthPx,
    unfit: minWidthPx > width,
  };
}

const TRANSITION_LONGHANDS = [
  "transition-property",
  "transition-duration",
  "transition-timing-function",
  "transition-delay",
  "transition-behavior",
];

/**
 * Stops every transition on `elements` for a measurement, and returns what gives each its own inline transition back.
 * Writing the `transition` shorthand replaces the longhands, so an app that set only some of them needs them kept one by
 * one. Internal: not exported from the subpath.
 */
export function freezeTransitions(elements: Iterable<HTMLElement>): () => void {
  // Once each: a second reading of the same element would be of the frozen one.
  const saved = [...new Set(elements)].map((el) => {
    const read = (name: string): [string, string, string] => [
      name,
      el.style.getPropertyValue(name),
      el.style.getPropertyPriority(name),
    ];
    return { el, shorthand: read("transition"), longhands: TRANSITION_LONGHANDS.map(read) };
  });
  for (const { el } of saved) el.style.setProperty("transition", "none", "important");
  return () => {
    for (const { el, shorthand, longhands } of saved) {
      el.style.removeProperty("transition");
      const [, whole, wholePriority] = shorthand;
      if (whole) el.style.setProperty("transition", whole, wholePriority);
      for (const [name, value, priority] of longhands) {
        if (value && (el.style.getPropertyValue(name) !== value || el.style.getPropertyPriority(name) !== priority)) {
          el.style.setProperty(name, value, priority);
        }
      }
    }
  };
}

/**
 * The least safe width of column `colIndex` in a table built from CSS Grid rows (`rowSelector`, the head row first),
 * where the column's width is the custom property `cssVar` on `container`. It reads the column's declared width without
 * the custom one, lays the rows out at their content (`measureClass`, `lu-tbl-measuring` in blocks.css), and gives the
 * narrower of the two. Everything it changes is put back before the browser paints. `fallbackMin` when nothing can be
 * measured: no container, no such column, or a container that is not laid out.
 */
export function measureGridColLeast(
  container: HTMLElement | null,
  colIndex: number,
  cssVar: string,
  rowSelector: string,
  fallbackMin: number,
  measureClass = "lu-tbl-measuring",
): number {
  if (!container) return fallbackMin;
  const rows = [...container.querySelectorAll<HTMLElement>(rowSelector)];
  const head = rows[0]?.children[colIndex];
  if (!head) return fallbackMin;

  const custom = container.style.getPropertyValue(cssVar);
  const priority = container.style.getPropertyPriority(cssVar);
  // Only what is added here is taken off again: another measurement may be under way, or the app may use the class.
  const marksContainer = !container.classList.contains(measureClass);
  const marksRows = rows.filter((row) => !row.classList.contains(MEASURING_ROW));
  let declared = 0;
  let natural = 0;
  // A width that is still on its way would be read as the one it is leaving. The rows are what `cssVar` sizes, and no
  // measuring class is on them yet when the declared width is read.
  const restoreTransitions = freezeTransitions(
    [container, ...rows, ...rows.map((row) => row.children[colIndex])].filter(
      (el): el is HTMLElement => el instanceof HTMLElement,
    ),
  );
  try {
    if (custom) container.style.removeProperty(cssVar);
    declared = Math.ceil(head.getBoundingClientRect().width);
    container.classList.add(measureClass);
    for (const row of marksRows) row.classList.add(MEASURING_ROW);
    for (const row of rows) {
      const cell = row.children[colIndex];
      if (cell) natural = Math.max(natural, Math.ceil(cell.getBoundingClientRect().width));
    }
  } finally {
    for (const row of marksRows) row.classList.remove(MEASURING_ROW);
    if (marksContainer) container.classList.remove(measureClass);
    if (custom) container.style.setProperty(cssVar, custom, priority);
    // The put-back widths take hold while nothing can move, so the caller reads them at once too.
    void container.offsetWidth;
    restoreTransitions();
  }
  if (natural <= 0) return Math.max(fallbackMin, declared);
  return Math.min(natural, GRID_LEAST_MAX, declared > 0 ? declared : natural);
}
