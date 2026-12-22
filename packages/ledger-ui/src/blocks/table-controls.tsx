"use client";

import {
  type Context,
  createContext,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type SyntheticEvent,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { cx } from "../controls/parts.tsx";
import {
  type ColumnWidthSpec,
  type SortDir,
  type SortKind,
  sortIndicator,
  type TableSort,
  type TableState,
  type TableStore,
} from "./table-store.ts";

const TableStoreContext: Context<TableStore | null> = createContext<TableStore | null>(null);

export interface TableStoreProviderProps {
  store: TableStore;
  children: ReactNode;
}

/** Makes a store available to `useTableControls` and `ResetColumnsButton` below it. */
export function TableStoreProvider({ store, children }: TableStoreProviderProps): ReactElement {
  return <TableStoreContext value={store}>{children}</TableStoreContext>;
}

/** On `useTableControls`'s `cancelPreview`: the table it belongs to, so a grip given it can tell one table from another. */
const TABLE_OWNER = Symbol("lu.tableOwner");

interface TableOwner {
  readonly store: TableStore;
  readonly tableId: string;
  readonly storageKey: string | undefined;
}

function ownerOf(onCancel: (() => void) & { readonly [TABLE_OWNER]?: TableOwner }): TableOwner | undefined {
  return onCancel[TABLE_OWNER];
}

function sameOwner(a: TableOwner | undefined, b: TableOwner | undefined): boolean {
  if (!a || !b) return a === b;
  return a.store === b.store && a.tableId === b.tableId && a.storageKey === b.storageKey;
}

export interface UseTableControlsOptions<K extends string = string> {
  /** Default: the nearest `TableStoreProvider`'s. */
  readonly store?: TableStore;
  /** The whole storage key, in place of the store's prefix and the table's id. */
  readonly storageKey?: string;
  /** The width limits of each column that can be resized. */
  readonly specs?: Readonly<Partial<Record<K, ColumnWidthSpec>>>;
}

export interface UseTableControlsResult<K extends string = string> {
  readonly state: TableState<K>;
  readonly sort: TableSort<K> | null;
  readonly widths: Readonly<Partial<Record<K, number>>>;
  readonly activeResizeCol: K | null;
  readonly isCustomized: boolean;
  readonly toggleSort: (col: K, kind?: SortKind) => void;
  /**
   * `spec` stands in for `specs[col]` in one call. Use it when the limits come from `useTableFit`, which itself needs
   * this hook's widths: `commitWidth(col, width, { minWidth: fit.naturalNeeds[col] })`.
   */
  readonly previewWidth: (col: K, width: number, spec?: ColumnWidthSpec) => void;
  readonly commitWidth: (col: K, width: number, spec?: ColumnWidthSpec) => void;
  readonly cancelPreview: () => void;
  readonly clearWidth: (col: K) => void;
  readonly resetColumns: () => void;
}

/**
 * One table's sort and column widths, from `store` or the nearest `TableStoreProvider`. Everything that names the same
 * table shows the same state. Throws when there is no store.
 */
export function useTableControls<K extends string = string>(
  tableId: string,
  options: UseTableControlsOptions<K> = {},
): UseTableControlsResult<K> {
  const { storageKey, specs } = options;
  const provided = useContext(TableStoreContext);
  const store = options.store ?? provided;
  if (!store) throw new Error("useTableControls needs a store: pass one, or render it inside a TableStoreProvider");

  const state = useTableState<K>(store, tableId, storageKey);
  // The actions read the latest limits, so limits written inline do not make new actions on every render. Each table has
  // a box of its own: a drag that outlives a move to another table still ends under the limits of the table it began on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `specs` only fills a new box; the effect below keeps it current
  const scoped = useMemo(() => {
    const limits = { current: specs };
    const actions = {
      toggleSort: (col: K, kind?: SortKind) => store.toggleSort(tableId, col, kind, storageKey),
      previewWidth: (col: K, width: number, spec?: ColumnWidthSpec) =>
        store.previewWidth(tableId, col, width, spec ?? limits.current?.[col]),
      commitWidth: (col: K, width: number, spec?: ColumnWidthSpec) =>
        store.commitWidth(tableId, col, width, spec ?? limits.current?.[col], storageKey),
      cancelPreview: Object.assign(() => store.cancelPreview(tableId), {
        [TABLE_OWNER]: { store, tableId, storageKey } satisfies TableOwner,
      }),
      clearWidth: (col: K) => store.clearWidth(tableId, col, storageKey),
      resetColumns: () => store.resetColumns(tableId, storageKey),
    };
    return { limits, actions };
  }, [store, tableId, storageKey]);
  useLayoutEffect(() => {
    scoped.limits.current = specs;
  });

  const { actions } = scoped;
  return useMemo(
    () => ({
      state,
      sort: state.sort,
      widths: state.widths,
      activeResizeCol: state.activeResizeCol,
      isCustomized: state.isCustomized,
      ...actions,
    }),
    [state, actions],
  );
}

function useTableState<K extends string>(store: TableStore, tableId: string, storageKey?: string): TableState<K> {
  const subscribe = useCallback(
    (listener: () => void) => store.subscribe(tableId, listener, storageKey),
    [store, tableId, storageKey],
  );
  return useSyncExternalStore<TableState<K>>(
    subscribe,
    () => store.getSnapshot<K>(tableId, storageKey),
    () => store.getServerSnapshot<K>(),
  );
}

// ---------- sorting ----------

export interface SortHeadProps {
  readonly tabIndex: 0;
  readonly "aria-sort": "ascending" | "descending" | "none";
  readonly onClick: () => void;
  readonly onKeyDown: (event: KeyboardEvent) => void;
}

/** Props that make a header cell sort its column by click, Enter and Space. Keys pressed inside it are left alone. */
export function sortHeadProps<K extends string>(
  col: K,
  sort: TableSort<K> | null,
  toggleSort: (col: K, kind?: SortKind) => void,
  kind?: SortKind,
): SortHeadProps {
  const dir = sortIndicator(sort, col);
  return {
    tabIndex: 0,
    "aria-sort": dir === null ? "none" : dir === "asc" ? "ascending" : "descending",
    onClick: () => toggleSort(col, kind),
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      toggleSort(col, kind);
    },
  };
}

export interface SortGlyphProps {
  /** Null: the column is not sorted. The glyph keeps its place and shows faintly when the head is hovered. */
  dir: SortDir | null;
  /** While unsorted, which way the faint hover mark points: the column's first direction. Default: `"asc"`. */
  readonly hintDir?: SortDir;
  className?: string;
}

/** The direction mark in a sortable header cell. Its box never changes, whatever it shows. */
export function SortGlyph({ dir, hintDir, className }: SortGlyphProps): ReactElement {
  return (
    <span
      className={cx("lu-sg", className)}
      data-dir={dir ?? undefined}
      data-hint-dir={dir === null && hintDir === "desc" ? "desc" : undefined}
      aria-hidden="true"
    >
      <svg viewBox="0 0 8 8" aria-hidden="true" focusable="false">
        <path d="M1.5 5.5 4 2.5l2.5 3z" fill="currentColor" />
      </svg>
    </span>
  );
}

// ---------- resizing ----------

const DRAG_THRESHOLD = 2;
const KEY_STEP = 8;
const DEFAULT_MAX_WIDTH = 900;

function clampWidth(width: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(max, width)));
}

export interface ResizeGripProps<K extends string = string> {
  readonly col: K;
  /**
   * The table the column is in. A grip that is given another column or table in mid-drag ends the drag. It knows the
   * table by itself when `onCancel` is `useTableControls`'s `cancelPreview`; name it here when `onCancel` is a function
   * of your own and one grip can move between tables.
   */
  readonly tableId?: string;
  /** The column's name, for the grip's label: "Resize …". */
  readonly label: string;
  /**
   * The width the column is drawn at. Without it the grip reads the header cell (a `th`, a `columnheader`, else its
   * parent) when a drag or a key begins, and has no `aria-valuenow`. WAI-ARIA 1.2 requires that value on a focusable
   * `role="separator"`, so axe-core reports `aria-required-attr` unless you pass `currentWidth`.
   */
  readonly currentWidth?: number;
  readonly minWidth: number;
  /** Default: 900. */
  readonly maxWidth?: number;
  /** While dragging. */
  readonly onPreview: (width: number) => void;
  /** When a drag ends, and for each arrow key. */
  readonly onCommit: (width: number) => void;
  /** Escape, or the browser took the pointer away: forget the previews. */
  readonly onCancel: () => void;
  /** A double click: back to the automatic width. */
  readonly onReset: () => void;
  readonly className?: string;
}

/** The width a drag or a key starts from: the given one, else the header cell's as drawn, else `fallback`. */
function liveWidthOf(grip: HTMLElement, explicit: number | undefined, fallback: number): number {
  if (explicit !== undefined && Number.isFinite(explicit)) return explicit;
  const head = grip.closest("th, [role='columnheader']") ?? grip.parentElement;
  const measured = head?.getBoundingClientRect().width ?? 0;
  return measured > 0 ? measured : fallback;
}

/** A drag keeps everything it began with, so it can only ever change the column it began on. */
interface Drag {
  readonly pointerId: number;
  readonly col: string;
  readonly tableId: string | undefined;
  readonly owner: TableOwner | undefined;
  readonly startX: number;
  readonly startWidth: number;
  readonly minWidth: number;
  readonly maxWidth: number;
  readonly onPreview: (width: number) => void;
  readonly onCommit: (width: number) => void;
  readonly onCancel: () => void;
  /** Past the threshold: a press that hardly moves is a click, and changes nothing. */
  moved: boolean;
  width: number;
}

/**
 * The strip on a header cell's right edge that resizes its column. Drag it, or focus it and press Left and Right (8px a
 * press) or Home (the least width); a double click goes back to automatic. The header cell needs `position: relative`.
 * Nothing done on the grip reaches the header, so it never sorts.
 */
export function ResizeGrip<K extends string = string>(props: ResizeGripProps<K>): ReactElement {
  const { col, tableId, label, currentWidth, minWidth, maxWidth = DEFAULT_MAX_WIDTH, className } = props;
  const owner = ownerOf(props.onCancel);
  const drag = useRef<Drag | null>(null);
  const [active, setActive] = useState(false);

  const cancel = useCallback((): void => {
    const was = drag.current;
    drag.current = null;
    setActive(false);
    if (was?.moved) was.onCancel();
  }, []);

  // The grip now stands for another column or table: the drag it was in ends where it began, before this is painted.
  useLayoutEffect(() => {
    const now = drag.current;
    if (now && (now.col !== col || now.tableId !== tableId || !sameOwner(now.owner, owner))) cancel();
  }, [col, tableId, owner, cancel]);

  // Escape works wherever the focus is, and only ends the drag: it does not also close the dialog around the table.
  useEffect(() => {
    if (!active) return;
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, cancel]);

  // A grip that leaves in mid-drag takes its preview with it.
  useEffect(() => cancel, [cancel]);

  const onPointerDown = (event: PointerEvent<HTMLSpanElement>): void => {
    event.stopPropagation();
    if (event.button !== 0 || drag.current) return;
    // No text selection, and no drag of whatever the table sits in.
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
    const startWidth = liveWidthOf(event.currentTarget, currentWidth, minWidth);
    drag.current = {
      pointerId: event.pointerId,
      col,
      tableId,
      owner,
      startX: event.clientX,
      startWidth,
      minWidth,
      maxWidth,
      onPreview: props.onPreview,
      onCommit: props.onCommit,
      onCancel: props.onCancel,
      moved: false,
      width: startWidth,
    };
    setActive(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLSpanElement>): void => {
    const now = drag.current;
    if (!now || event.pointerId !== now.pointerId) return;
    // Always from where the drag began, never from the last move: rounding and layout cannot add up.
    const delta = event.clientX - now.startX;
    if (!now.moved && Math.abs(delta) < DRAG_THRESHOLD) return;
    const width = clampWidth(now.startWidth + delta, now.minWidth, now.maxWidth);
    if (now.moved && width === now.width) return;
    now.moved = true;
    now.width = width;
    now.onPreview(width);
  };

  const onPointerUp = (event: PointerEvent<HTMLSpanElement>): void => {
    const now = drag.current;
    if (!now || event.pointerId !== now.pointerId) return;
    drag.current = null;
    setActive(false);
    if (now.moved) now.onCommit(now.width);
  };

  // Another finger that leaves is not this drag's pointer.
  const onPointerGone = (event: PointerEvent<HTMLSpanElement>): void => {
    if (event.pointerId === drag.current?.pointerId) cancel();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLSpanElement>): void => {
    // The app's own shortcuts still work with the grip focused.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.key === "ArrowRight" ? KEY_STEP : event.key === "ArrowLeft" ? -KEY_STEP : 0;
    const home = event.key === "Home";
    if (step === 0 && !home && event.key !== "Enter" && event.key !== " ") return;
    event.stopPropagation();
    event.preventDefault();
    if (drag.current) return;
    const clamp = (width: number): number => clampWidth(width, minWidth, maxWidth);
    const now = liveWidthOf(event.currentTarget, currentWidth, minWidth);
    const next = home ? clamp(minWidth) : clamp(now + step);
    if (home || next !== clamp(now)) props.onCommit(next);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable separator is a widget; <hr> cannot sit in a header cell's flow
    <span
      role="separator"
      tabIndex={0}
      className={cx("lu-grip", className)}
      data-col={col}
      data-active={active ? "" : undefined}
      aria-orientation="vertical"
      aria-label={`Resize ${label}`}
      aria-valuemin={Math.round(minWidth)}
      aria-valuemax={Math.round(Math.max(minWidth, maxWidth))}
      aria-valuenow={
        currentWidth !== undefined && Number.isFinite(currentWidth)
          ? clampWidth(currentWidth, minWidth, maxWidth)
          : undefined
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerGone}
      onLostPointerCapture={onPointerGone}
      onClick={stop}
      onDoubleClick={(event) => {
        event.stopPropagation();
        props.onReset();
      }}
      onKeyDown={onKeyDown}
    />
  );
}

function stop(event: SyntheticEvent): void {
  event.stopPropagation();
}

export interface ResetColumnsButtonProps {
  /** The table to reset, in `store` or the nearest `TableStoreProvider`'s. Or pass `customized` and `onReset`. */
  readonly tableId?: string;
  readonly store?: TableStore;
  readonly storageKey?: string;
  /** Whether there is something to reset. Default: what the store says. */
  readonly customized?: boolean;
  /** Called after the store's reset, or in its place when there is no store. */
  readonly onReset?: () => void;
  /** Holds the button's place while there is nothing to reset, so its neighbours never move. Default: true. */
  readonly reserve?: boolean;
  /** Default: `"Reset columns"`. */
  readonly label?: string;
  /** The button's tooltip, while it shows. */
  readonly title?: string;
  readonly className?: string;
}

const NO_SUBSCRIPTION = (): (() => void) => () => {};

/** Puts a table's sort and column widths back to its own. It shows only while there is something to reset. */
export function ResetColumnsButton(props: ResetColumnsButtonProps): ReactElement | null {
  const { tableId, storageKey, onReset, reserve = true, label = "Reset columns", title, className } = props;
  const provided = useContext(TableStoreContext);
  const store = props.store ?? provided;
  const bound = store && tableId !== undefined ? { store, tableId } : null;
  const subscribe = useCallback(
    (listener: () => void) =>
      store && tableId !== undefined ? store.subscribe(tableId, listener, storageKey) : NO_SUBSCRIPTION(),
    [store, tableId, storageKey],
  );
  const stored = useSyncExternalStore(
    subscribe,
    () => bound?.store.getSnapshot(bound.tableId, storageKey).isCustomized ?? false,
    () => false,
  );
  const shown = props.customized ?? stored;

  if (!reserve && !shown) return null;
  const button = (
    <button
      type="button"
      className={cx("lu-tbl-reset", className)}
      title={shown ? title : undefined}
      data-hidden={shown ? undefined : ""}
      aria-hidden={shown ? undefined : true}
      tabIndex={shown ? 0 : -1}
      // A press here is never the start of a pane drag, nor a click on the head it sits in.
      onPointerDown={stop}
      onClick={(event) => {
        event.stopPropagation();
        if (!shown) return;
        bound?.store.resetColumns(bound.tableId, storageKey);
        onReset?.();
      }}
    >
      {label}
    </button>
  );
  if (!reserve) return button;
  return (
    <span className="lu-tbl-reset-slot" data-label={label}>
      {button}
    </span>
  );
}
