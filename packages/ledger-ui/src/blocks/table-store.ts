// Sort and column widths, kept per table and shared by everything that shows them: a pane's head and the table in its
// body stay in step without passing props. Choices persist in storage and follow other tabs; when storage is blocked,
// full or holds something odd, the store carries on in memory. A width being dragged is a preview laid over the saved
// ones, so a drag writes to storage once, when it ends.

import { browserStorage, browserWindow } from "../foundations/browser.ts";

export type SortDir = "asc" | "desc";
/** What a column holds. Text sorts A to Z first; figures and dates largest or newest first. */
export type SortKind = "text" | "figure" | "date";

export interface TableSort<K extends string = string> {
  readonly col: K;
  readonly dir: SortDir;
}

export interface TableState<K extends string = string> {
  /** Null: the table's own order. */
  readonly sort: TableSort<K> | null;
  /** The widths the user set, with the one being dragged as it is right now. */
  readonly widths: Readonly<Partial<Record<K, number>>>;
  /** The saved widths, without the drag. */
  readonly persistedWidths: Readonly<Partial<Record<K, number>>>;
  readonly activeResizeCol: K | null;
  /** The table is sorted or has a width of its own: there is something to reset. */
  readonly isCustomized: boolean;
}

/** What is saved for a table. */
export interface SavedTableState {
  readonly sort: TableSort | null;
  readonly widths: Readonly<Record<string, number>>;
}

export interface ColumnWidthSpec {
  /** The column's own width, e.g. its measured need. */
  readonly minWidth: number;
  /** Default: 900. */
  readonly maxWidth?: number;
  /** A lower ceiling while dragging. Default: `maxWidth`. */
  readonly dragMaxWidth?: number;
  /** A width at or below `minWidth` clears the column's own width, so it goes back to automatic. Default: true. */
  readonly clearAtMin?: boolean;
}

export type TableStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface CreateTableStoreOptions {
  /** Put before the table's id to make its storage key. Default: `"lu-tbl-v1:"`. */
  readonly storagePrefix?: string;
  /** Where choices are kept. Default: `window.localStorage`. Null: in memory only. */
  readonly storage?: TableStorage | null;
}

/** In every method, `storageKey` replaces the whole key (prefix included). Use the same one everywhere for a table. */
export interface TableStore {
  /** The table's state: the same object until something changes. */
  getSnapshot<K extends string>(tableId: string, storageKey?: string): TableState<K>;
  /** The state a server renders: nothing customized. Never reads the browser. */
  getServerSnapshot<K extends string>(): TableState<K>;
  /** Calls `listener` after each change to the table; returns the unsubscribe function. */
  subscribe(tableId: string, listener: () => void, storageKey?: string): () => void;
  /** Moves the column on: its first direction, the other one, the table's own order. */
  toggleSort<K extends string>(tableId: string, col: K, kind?: SortKind, storageKey?: string): void;
  /** Shows a width without saving it. */
  previewWidth<K extends string>(tableId: string, col: K, width: number, spec?: ColumnWidthSpec): void;
  /** Saves a width and ends the preview. */
  commitWidth<K extends string>(
    tableId: string,
    col: K,
    width: number,
    spec?: ColumnWidthSpec,
    storageKey?: string,
  ): void;
  /** Drops the preview: the table is back to what is saved, and nothing is written. */
  cancelPreview(tableId: string): void;
  clearWidth<K extends string>(tableId: string, col: K, storageKey?: string): void;
  /** Clears the sort and every width. */
  resetColumns(tableId: string, storageKey?: string): void;
  /** Drops every subscriber and browser listener. A later `subscribe` starts them again. */
  dispose(): void;
}

const DEFAULT_PREFIX = "lu-tbl-v1:";
/** The least width a saved column can have: a narrow column (an icon, a mark) keeps the width it was given. */
const STORAGE_MIN_WIDTH = 16;
/** A column's own width when no `spec` says otherwise. */
const DEFAULT_MIN_WIDTH = 48;
const MAX_WIDTH = 900;

const NOTHING_SAVED: SavedTableState = Object.freeze({ sort: null, widths: Object.freeze({}) });
const DEFAULT_STATE: TableState<never> = Object.freeze({
  sort: null,
  widths: NOTHING_SAVED.widths,
  persistedWidths: NOTHING_SAVED.widths,
  activeResizeCol: null,
  isCustomized: false,
});

// ---------- pure rules ----------

/** The sort after a click on `col`: its first direction, then the other, then null (the table's own order). */
export function nextTableSort<K extends string>(
  current: TableSort<K> | null,
  col: K,
  kind: SortKind = "text",
): TableSort<K> | null {
  const first: SortDir = kind === "text" ? "asc" : "desc";
  if (current?.col !== col) return { col, dir: first };
  if (current.dir === first) return { col, dir: first === "asc" ? "desc" : "asc" };
  return null;
}

/** 1 for ascending and -1 for descending, to multiply a comparison by. */
export function sortDirectionSign(dir: SortDir): 1 | -1 {
  return dir === "asc" ? 1 : -1;
}

/** The direction `col` is sorted in, or null when another column is, or none. */
export function sortIndicator<K extends string>(sort: TableSort<K> | null, col: K): SortDir | null {
  return sort?.col === col ? sort.dir : null;
}

/** A column name that can be a key of a plain object without meaning something else. */
function isColumnName(name: unknown): name is string {
  return typeof name === "string" && name !== "" && !["__proto__", "constructor", "prototype"].includes(name);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** An object's own property, never one it inherits. */
function own(record: Record<string, unknown>, name: string): unknown {
  return Object.hasOwn(record, name) ? record[name] : undefined;
}

function sanitizeSort(raw: unknown): TableSort | null {
  if (!isRecord(raw)) return null;
  // Older stores called the column `key`, and wrote the direction as 1 or -1.
  const col = own(raw, "col") ?? own(raw, "key");
  if (!isColumnName(col)) return null;
  const dir = own(raw, "dir");
  if (dir === "asc" || dir === 1) return { col, dir: "asc" };
  if (dir === "desc" || dir === -1) return { col, dir: "desc" };
  return null;
}

function sanitizeWidths(raw: unknown): Readonly<Record<string, number>> {
  const widths: Record<string, number> = {};
  if (!isRecord(raw)) return widths;
  for (const col of Object.keys(raw)) {
    const width = raw[col];
    if (!isColumnName(col) || typeof width !== "number" || !Number.isFinite(width) || width <= 0) continue;
    widths[col] = Math.min(MAX_WIDTH, Math.max(STORAGE_MIN_WIDTH, Math.round(width)));
  }
  return widths;
}

/**
 * Whatever storage held, as a state that is safe to use: unknown shapes and names are dropped, widths land in 16 to 900.
 * It also reads what older stores wrote: a direction of 1 or -1, and a plain map of widths with no sort beside it.
 */
export function sanitizeTableState(raw: unknown): SavedTableState {
  if (!isRecord(raw)) return NOTHING_SAVED;
  const wrapped = Object.hasOwn(raw, "sort") || Object.hasOwn(raw, "widths");
  const sort = wrapped ? sanitizeSort(own(raw, "sort")) : null;
  const widths = sanitizeWidths(wrapped ? own(raw, "widths") : raw);
  return isDefault({ sort, widths }) ? NOTHING_SAVED : { sort, widths };
}

function parseSaved(text: string | null): SavedTableState {
  if (text === null) return NOTHING_SAVED;
  try {
    return sanitizeTableState(JSON.parse(text));
  } catch {
    return NOTHING_SAVED;
  }
}

function isDefault(state: SavedTableState): boolean {
  return state.sort === null && Object.keys(state.widths).length === 0;
}

function sameSaved(a: SavedTableState, b: SavedTableState): boolean {
  if (a === b) return true;
  const names = Object.keys(a.widths);
  return (
    a.sort?.col === b.sort?.col &&
    a.sort?.dir === b.sort?.dir &&
    names.length === Object.keys(b.widths).length &&
    names.every((name) => Object.hasOwn(b.widths, name) && a.widths[name] === b.widths[name])
  );
}

/** The width a request comes to under `spec`; null: the column goes back to automatic. Undefined: not a width. */
function widthUnder(width: number, spec: ColumnWidthSpec | undefined, dragging: boolean): number | null | undefined {
  if (!Number.isFinite(width)) return undefined;
  const least = Math.round(spec?.minWidth ?? DEFAULT_MIN_WIDTH);
  const rounded = Math.round(width);
  if ((spec?.clearAtMin ?? true) && rounded <= least) return null;
  const most = Math.min(spec?.maxWidth ?? MAX_WIDTH, (dragging ? spec?.dragMaxWidth : undefined) ?? MAX_WIDTH);
  // The limits a saved width is read back with, so what is shown now is what the next visit shows.
  const low = Math.min(MAX_WIDTH, Math.max(STORAGE_MIN_WIDTH, least));
  return Math.max(low, Math.min(MAX_WIDTH, most, rounded));
}

function withWidth(widths: SavedTableState["widths"], col: string, width: number | null): SavedTableState["widths"] {
  const { [col]: _, ...rest } = widths;
  return width === null ? rest : { ...rest, [col]: width };
}

// ---------- the store ----------

interface Entry {
  saved: SavedTableState;
  /** The last change never reached storage, so what storage holds is older. */
  unsaved: boolean;
}

interface Preview {
  readonly col: string;
  readonly width: number | null;
}

interface Subscriber {
  readonly tableId: string;
  readonly key: string;
  readonly listener: () => void;
}

interface Snapshot {
  readonly saved: SavedTableState;
  readonly preview: Preview | undefined;
  readonly state: TableState;
}

export function createTableStore(options: CreateTableStoreOptions = {}): TableStore {
  const { storagePrefix = DEFAULT_PREFIX } = options;
  const win = browserWindow();
  const entries = new Map<string, Entry>();
  const previews = new Map<string, Preview>();
  const snapshots = new Map<string, Snapshot>();
  const subscribers = new Set<Subscriber>();
  let listening = false;

  const keyOf = (tableId: string, storageKey?: string): string => storageKey ?? `${storagePrefix}${tableId}`;

  function openStorage(): TableStorage | null {
    return options.storage === undefined ? browserStorage(win) : options.storage;
  }

  /** Reads a key from storage into its entry. A failed read changes nothing. */
  function pull(key: string, entry: Entry): void {
    try {
      const storage = openStorage();
      if (!storage) return;
      const saved = parseSaved(storage.getItem(key));
      if (!sameSaved(entry.saved, saved)) entry.saved = saved;
      entry.unsaved = false;
    } catch {}
  }

  function entryOf(key: string): Entry {
    let entry = entries.get(key);
    if (!entry) {
      entry = { saved: NOTHING_SAVED, unsaved: false };
      entries.set(key, entry);
      pull(key, entry);
    } else if (!listening && !entry.unsaved) {
      // Nobody hears about other tabs without a subscriber, so look.
      pull(key, entry);
    }
    return entry;
  }

  function notify(matches: (subscriber: Subscriber) => boolean): void {
    for (const subscriber of [...subscribers]) {
      if (subscribers.has(subscriber) && matches(subscriber)) subscriber.listener();
    }
  }

  /** Saves a new state for a key, by default ending the table's preview. Writes only what changed. */
  function save(tableId: string, key: string, next: SavedTableState, endPreview = true): void {
    const entry = entryOf(key);
    const previewed = endPreview && previews.delete(tableId);
    const changed = !sameSaved(entry.saved, next);
    if (changed) {
      entry.saved = isDefault(next) ? NOTHING_SAVED : next;
      entry.unsaved = true;
    }
    // Also tries again when an earlier write failed.
    if (entry.unsaved) {
      try {
        const storage = openStorage();
        if (storage) {
          if (entry.saved === NOTHING_SAVED) storage.removeItem(key);
          else storage.setItem(key, JSON.stringify(entry.saved));
          entry.unsaved = false;
        }
      } catch {}
    }
    if (changed || previewed) notify((s) => s.key === key || s.tableId === tableId);
  }

  function setPreview(tableId: string, preview: Preview): void {
    const was = previews.get(tableId);
    if (was?.col === preview.col && was.width === preview.width) return;
    previews.set(tableId, preview);
    notify((s) => s.tableId === tableId);
  }

  function onStorage(event: StorageEvent): void {
    // sessionStorage fires the same event.
    if (options.storage === undefined && event.storageArea && event.storageArea !== browserStorage(win)) return;
    const changed = new Set<string>();
    for (const [key, entry] of entries) {
      // A null key: storage was cleared. Another tab wrote last, so an unsaved change here gives way.
      if (event.key !== null && event.key !== key) continue;
      const before = entry.saved;
      pull(key, entry);
      if (entry.saved !== before) changed.add(key);
    }
    if (changed.size > 0) notify((s) => changed.has(s.key));
  }

  function listen(on: boolean): void {
    if (on === listening) return;
    listening = on;
    if (!on) {
      win?.removeEventListener("storage", onStorage);
      return;
    }
    win?.addEventListener("storage", onStorage);
    // Another tab may have written while nobody here listened.
    for (const [key, entry] of entries) if (!entry.unsaved) pull(key, entry);
  }

  return {
    getSnapshot<K extends string>(tableId: string, storageKey?: string): TableState<K> {
      const key = keyOf(tableId, storageKey);
      const { saved } = entryOf(key);
      const preview = previews.get(tableId);
      const id = JSON.stringify([tableId, key]);
      let hit = snapshots.get(id);
      if (!hit || hit.saved !== saved || hit.preview !== preview) {
        hit = { saved, preview, state: stateOf(saved, preview) };
        snapshots.set(id, hit);
      }
      return hit.state as TableState<K>;
    },
    getServerSnapshot: () => DEFAULT_STATE,
    subscribe(tableId, listener, storageKey) {
      const key = keyOf(tableId, storageKey);
      // Known from here on, so an event from another tab updates it.
      entryOf(key);
      const subscriber: Subscriber = { tableId, key, listener };
      subscribers.add(subscriber);
      listen(true);
      return () => {
        subscribers.delete(subscriber);
        if (subscribers.size === 0) listen(false);
      };
    },
    toggleSort(tableId, col, kind, storageKey) {
      if (!isColumnName(col)) return;
      const key = keyOf(tableId, storageKey);
      const { saved } = entryOf(key);
      // Sorting does not end a drag.
      save(tableId, key, { ...saved, sort: nextTableSort(saved.sort, col, kind) }, false);
    },
    previewWidth(tableId, col, width, spec) {
      const next = widthUnder(width, spec, true);
      if (next !== undefined && isColumnName(col)) setPreview(tableId, { col, width: next });
    },
    commitWidth(tableId, col, width, spec, storageKey) {
      // A drag saves what it showed: the lower ceiling it had still holds.
      const next = widthUnder(width, spec, previews.get(tableId)?.col === col);
      if (next === undefined || !isColumnName(col)) return;
      const key = keyOf(tableId, storageKey);
      const { saved } = entryOf(key);
      save(tableId, key, { ...saved, widths: withWidth(saved.widths, col, next) });
    },
    cancelPreview(tableId) {
      if (previews.delete(tableId)) notify((s) => s.tableId === tableId);
    },
    clearWidth(tableId, col, storageKey) {
      const key = keyOf(tableId, storageKey);
      const { saved } = entryOf(key);
      save(tableId, key, { ...saved, widths: withWidth(saved.widths, col, null) });
    },
    resetColumns(tableId, storageKey) {
      save(tableId, keyOf(tableId, storageKey), NOTHING_SAVED);
    },
    dispose() {
      subscribers.clear();
      previews.clear();
      listen(false);
    },
  };
}

function stateOf(saved: SavedTableState, preview: Preview | undefined): TableState {
  const widths = preview ? withWidth(saved.widths, preview.col, preview.width) : saved.widths;
  if (!preview && isDefault(saved)) return DEFAULT_STATE;
  return {
    sort: saved.sort,
    widths,
    persistedWidths: saved.widths,
    activeResizeCol: preview?.col ?? null,
    isCustomized: !isDefault({ sort: saved.sort, widths }),
  };
}
