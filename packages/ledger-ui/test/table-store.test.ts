// Bug family 3: a table's sort and widths across panes and tabs, drags as previews, and storage that fails or lies.
import {
  type ColumnWidthSpec,
  type CreateTableStoreOptions,
  createTableStore,
  nextTableSort,
  type SortKind,
  sanitizeTableState,
  sortDirectionSign,
  sortIndicator,
  type TableSort,
  type TableStore,
} from "@n-uf/ledger-ui/blocks";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { FakeBrowser, type FakeTab } from "./fake-browser.ts";

const PREFIX = "sb-tbl-v1:";
const KEY = `${PREFIX}t`;
const open = (tab: FakeTab, options: CreateTableStoreOptions = { storagePrefix: PREFIX }): TableStore =>
  tab.run(() => createTableStore(options));
const col = fc.constantFrom("a", "b", "c");
const kind = fc.constantFrom<SortKind>("text", "figure", "date");
const spec: ColumnWidthSpec = { minWidth: 80 };

describe("sorting", () => {
  it("three clicks go through the first direction, the other one and none, whatever was sorted before", () => {
    fc.assert(
      fc.property(col, kind, col, fc.constantFrom("asc" as const, "desc" as const), (c, k, other, dir) => {
        const first = k === "text" ? "asc" : "desc";
        const before: TableSort | null = other === c ? null : { col: other, dir };
        const one = nextTableSort(before, c, k);
        const two = nextTableSort(one, c, k);
        expect(one).toEqual({ col: c, dir: first });
        expect(two).toEqual({ col: c, dir: first === "asc" ? "desc" : "asc" });
        expect(nextTableSort(two, c, k)).toBeNull();
      }),
    );
    expect(nextTableSort(null, "a")).toEqual({ col: "a", dir: "asc" });
  });

  it("gives a sign to compare with, and a direction only for the sorted column", () => {
    expect([sortDirectionSign("asc"), sortDirectionSign("desc")]).toEqual([1, -1]);
    expect(sortIndicator({ col: "a", dir: "desc" }, "a")).toBe("desc");
    expect(sortIndicator({ col: "a", dir: "desc" }, "b")).toBeNull();
    expect(sortIndicator(null, "a")).toBeNull();
  });
});

describe("sanitizeTableState", () => {
  it("never throws, and lets through only known directions, safe names and widths in 16 to 900", () => {
    const junk = fc.oneof(
      fc.anything(),
      fc.record(
        {
          sort: fc.oneof(
            fc.anything(),
            fc.record({ col: fc.oneof(col, fc.anything()), dir: fc.constantFrom(1, -1, "asc", "desc", 0, "up", null) }),
          ),
          widths: fc.oneof(
            fc.anything(),
            fc.dictionary(
              fc.constantFrom("a", "b", "__proto__", "constructor", "prototype"),
              fc.oneof(fc.double(), fc.anything()),
            ),
          ),
        },
        { requiredKeys: [] },
      ),
    );
    fc.assert(
      fc.property(junk, (raw) => {
        const { sort, widths } = sanitizeTableState(raw);
        if (sort) {
          expect(["asc", "desc"]).toContain(sort.dir);
          expect(typeof sort.col).toBe("string");
        }
        for (const name of [...Object.keys(widths), sort?.col ?? "ok"]) {
          expect(["__proto__", "constructor", "prototype", ""]).not.toContain(name);
        }
        for (const width of Object.values(widths)) {
          expect(Number.isInteger(width)).toBe(true);
          expect(width).toBeGreaterThanOrEqual(16);
          expect(width).toBeLessThanOrEqual(900);
        }
      }),
      { numRuns: 500 },
    );
  });

  it("reads the directions of older stores, and a plain map of widths", () => {
    expect(sanitizeTableState({ sort: { col: "a", dir: 1 }, widths: {} }).sort).toEqual({ col: "a", dir: "asc" });
    expect(sanitizeTableState({ sort: { col: "a", dir: -1 }, widths: {} }).sort).toEqual({ col: "a", dir: "desc" });
    expect(sanitizeTableState({ sort: { key: "a", dir: "desc" } }).sort).toEqual({ col: "a", dir: "desc" });
    expect(sanitizeTableState({ a: 120, b: 9000, c: 12 })).toEqual({ sort: null, widths: { a: 120, b: 900, c: 16 } });
  });

  it("takes own properties only, and pollutes nothing", () => {
    const raw = JSON.parse('{"widths":{"__proto__":{"polluted":1},"constructor":200,"a":100},"sort":null}');
    const { widths } = sanitizeTableState(raw);
    expect(Object.keys(widths)).toEqual(["a"]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const inherited = Object.create({ sort: { col: "a", dir: "asc" }, widths: { a: 100 } });
    expect(sanitizeTableState(inherited)).toEqual({ sort: null, widths: {} });
    expect(sanitizeTableState({ widths: { a: Number.NaN, b: Number.POSITIVE_INFINITY, c: -5, d: "90" } })).toEqual({
      sort: null,
      widths: {},
    });
  });
});

describe("widths", () => {
  it("saves a width, clears it at or below the column's own, and stays inside the limits", () => {
    const tab = new FakeBrowser().openTab();
    const store = open(tab);
    const widths = () => store.getSnapshot("t").widths;
    store.commitWidth("t", "a", 200.4, spec);
    expect(widths()).toEqual({ a: 200 });
    store.commitWidth("t", "a", 80, spec);
    expect(widths()).toEqual({});
    store.commitWidth("t", "a", 80, { minWidth: 80, clearAtMin: false });
    expect(widths()).toEqual({ a: 80 });
    store.commitWidth("t", "a", 5000, spec);
    expect(widths()).toEqual({ a: 900 });
    store.commitWidth("t", "a", 5000, { minWidth: 80, maxWidth: 400 });
    expect(widths()).toEqual({ a: 400 });
    store.commitWidth("t", "a", Number.NaN, spec);
    expect(widths()).toEqual({ a: 400 });
    store.clearWidth("t", "a");
    expect(widths()).toEqual({});
  });

  it("a narrow column shrinks step by step without widening, and keeps that width on the next visit", () => {
    const browser = new FakeBrowser();
    const store = open(browser.openTab());
    const narrow: ColumnWidthSpec = { minWidth: 22 };
    const widths = () => store.getSnapshot("t").widths;
    const reopened = () => open(browser.openTab()).getSnapshot("t").widths;
    for (const width of [40, 32, 24, 23]) {
      store.previewWidth("t", "a", width, narrow);
      expect(widths()).toEqual({ a: width });
      store.commitWidth("t", "a", width, narrow);
      expect(widths()).toEqual({ a: width });
      expect(reopened()).toEqual({ a: width });
    }
    store.commitWidth("t", "b", 32, narrow);
    expect(reopened()).toEqual({ a: 23, b: 32 });
    for (const width of [22, 9]) {
      store.commitWidth("t", "a", 40, narrow);
      store.commitWidth("t", "a", width, narrow);
      expect(widths()).toEqual({ b: 32 });
      expect(reopened()).toEqual({ b: 32 });
    }
  });

  it("without a spec a column's own width is still 48", () => {
    const store = open(new FakeBrowser().openTab());
    const widths = () => store.getSnapshot("t").widths;
    for (const [asked, kept] of [
      [49, { a: 49 }],
      [48, {}],
      [47, {}],
    ] as const) {
      store.commitWidth("t", "a", 100);
      store.commitWidth("t", "a", asked);
      expect(widths()).toEqual(kept);
    }
  });

  it("never saves less than the floor it reads back, whatever the column's own width", () => {
    const browser = new FakeBrowser();
    const store = open(browser.openTab());
    store.commitWidth("t", "a", 8, { minWidth: 8, clearAtMin: false });
    expect(store.getSnapshot("t").widths).toEqual({ a: 16 });
    expect(open(browser.openTab()).getSnapshot("t")).toEqual(store.getSnapshot("t"));
  });

  it("a drag has its own ceiling and saves what it showed", () => {
    const store = open(new FakeBrowser().openTab());
    const limits = { minWidth: 80, dragMaxWidth: 720 };
    store.previewWidth("t", "a", 850, limits);
    expect(store.getSnapshot("t").widths).toEqual({ a: 720 });
    store.commitWidth("t", "a", 850, limits);
    expect(store.getSnapshot("t").widths).toEqual({ a: 720 });
    store.commitWidth("t", "a", 850, limits);
    expect(store.getSnapshot("t").widths).toEqual({ a: 850 });
  });

  it("what it shows is what the next visit reads", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(col, fc.double({ min: 0, max: 2000, noNaN: true })), { maxLength: 6 }), (all) => {
        const browser = new FakeBrowser();
        const store = open(browser.openTab());
        for (const [c, w] of all) store.commitWidth("t", c, w, { minWidth: 30 });
        expect(open(browser.openTab()).getSnapshot("t")).toEqual(store.getSnapshot("t"));
      }),
    );
  });
});

type Step =
  | { do: "preview"; col: string; width: number }
  | { do: "commit"; col: string; width: number }
  | { do: "cancel" }
  | { do: "reset" }
  | { do: "clear"; col: string }
  | { do: "sort"; col: string; kind: SortKind }
  | { do: "fault"; get: boolean; set: boolean; access: boolean };

const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    do: fc.constantFrom("preview" as const, "commit" as const),
    col,
    width: fc.integer({ min: 0, max: 1200 }),
  }),
  fc.record({ do: fc.constantFrom("cancel" as const, "reset" as const) }),
  fc.record({ do: fc.constant("clear" as const), col }),
  fc.record({ do: fc.constant("sort" as const), col, kind }),
  fc.record({ do: fc.constant("fault" as const), get: fc.boolean(), set: fc.boolean(), access: fc.boolean() }),
);

function apply(store: TableStore, tab: FakeTab, s: Step): void {
  if (s.do === "fault") {
    tab.getThrows = s.get;
    tab.setThrows = s.set;
    tab.accessThrows = s.access;
  } else if (s.do === "preview") store.previewWidth("t", s.col, s.width, spec);
  else if (s.do === "commit") store.commitWidth("t", s.col, s.width, spec);
  else if (s.do === "cancel") store.cancelPreview("t");
  else if (s.do === "reset") store.resetColumns("t");
  else if (s.do === "clear") store.clearWidth("t", s.col);
  else store.toggleSort("t", s.col, s.kind);
}

describe("createTableStore", () => {
  it("any actions, with storage failing at any point, act as they do in memory", () => {
    fc.assert(
      fc.property(fc.array(step, { maxLength: 30 }), (steps) => {
        const tab = new FakeBrowser().openTab();
        const store = open(tab);
        const memory = open(new FakeBrowser().openTab(), { storage: null });
        store.subscribe("t", () => {});
        for (const s of steps) {
          apply(store, tab, s);
          if (s.do !== "fault") apply(memory, tab, s);
          expect(store.getSnapshot("t")).toEqual(memory.getSnapshot("t"));
        }
      }),
      { numRuns: 300 },
    );
  });

  it("previews then a cancel restore the very same snapshot, and write nothing", () => {
    fc.assert(
      fc.property(
        fc.array(step, { maxLength: 8 }),
        fc.array(fc.tuple(col, fc.integer({ min: 0, max: 1200 })), { minLength: 1, maxLength: 20 }),
        (steps, drag) => {
          const tab = new FakeBrowser().openTab();
          const store = open(tab);
          store.subscribe("t", () => {});
          for (const s of steps) apply(store, tab, s);
          store.cancelPreview("t");
          const before = store.getSnapshot("t");
          const { writes } = tab;
          for (const [c, w] of drag) {
            store.previewWidth("t", c, w, spec);
            expect(store.getSnapshot("t").activeResizeCol).toBe(c);
            expect(store.getSnapshot("t").persistedWidths).toBe(before.persistedWidths);
          }
          store.cancelPreview("t");
          expect(store.getSnapshot("t")).toEqual(before);
          expect(tab.writes).toBe(writes);
        },
      ),
    );
  });

  it("a whole drag writes once, when it ends", () => {
    const tab = new FakeBrowser().openTab();
    const store = open(tab);
    for (let w = 100; w < 200; w++) store.previewWidth("t", "a", w, spec);
    expect(tab.writes).toBe(0);
    store.commitWidth("t", "a", 199, spec);
    expect(tab.writes).toBe(1);
    expect(store.getSnapshot("t")).toMatchObject({ widths: { a: 199 }, activeResizeCol: null, isCustomized: true });
    expect(JSON.parse(tab.browser.data.get(KEY)!)).toEqual({ sort: null, widths: { a: 199 } });
    // Nothing left to keep: the key goes too.
    store.resetColumns("t");
    expect(tab.browser.data.has(KEY)).toBe(false);
    expect(store.getSnapshot("t").isCustomized).toBe(false);
  });

  it("sorting does not end a drag, and is not undone by its cancel", () => {
    const store = open(new FakeBrowser().openTab());
    store.previewWidth("t", "a", 300, spec);
    store.toggleSort("t", "b", "figure");
    expect(store.getSnapshot("t")).toMatchObject({
      sort: { col: "b", dir: "desc" },
      widths: { a: 300 },
      persistedWidths: {},
      activeResizeCol: "a",
    });
    store.cancelPreview("t");
    expect(store.getSnapshot("t")).toMatchObject({ sort: { col: "b", dir: "desc" }, widths: {} });
  });

  it("keeps its snapshot's identity, and calls each listener once per change", () => {
    const store = open(new FakeBrowser().openTab());
    const head = vi.fn();
    const body = vi.fn();
    const other = vi.fn();
    store.subscribe("t", head);
    const leave = store.subscribe("t", body);
    store.subscribe("u", other);
    const before = store.getSnapshot("t");
    expect(store.getSnapshot("t")).toBe(before);
    store.commitWidth("t", "a", 80, spec);
    expect(head).not.toHaveBeenCalled();
    expect(store.getSnapshot("t")).toBe(before);
    store.commitWidth("t", "a", 120, spec);
    store.previewWidth("t", "a", 130, spec);
    store.previewWidth("t", "a", 130, spec);
    expect([head.mock.calls.length, body.mock.calls.length, other.mock.calls.length]).toEqual([2, 2, 0]);
    leave();
    store.resetColumns("t");
    expect([head.mock.calls.length, body.mock.calls.length]).toEqual([3, 2]);
  });

  it("a storageKey is the whole key, and everything that uses it shows the same state", () => {
    const tab = new FakeBrowser().openTab();
    tab.browser.data.set("app-table-widths", '{"a":130}');
    const store = open(tab);
    expect(store.getSnapshot("t", "app-table-widths").widths).toEqual({ a: 130 });
    expect(store.getSnapshot("t").widths).toEqual({});
    const twin = vi.fn();
    store.subscribe("twin", twin, "app-table-widths");
    store.commitWidth("t", "b", 200, spec, "app-table-widths");
    expect(twin).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot("twin", "app-table-widths").widths).toEqual({ a: 130, b: 200 });
    expect([...tab.browser.data.keys()]).toEqual(["app-table-widths"]);
    expect(JSON.parse(tab.browser.data.get("app-table-widths")!)).toEqual({ sort: null, widths: { a: 130, b: 200 } });
  });

  it("reads what a consumer's older store saved", () => {
    const tab = new FakeBrowser().openTab();
    tab.browser.data.set(KEY, '{"sort":{"col":"spent","dir":-1},"widths":{"spent":140,"name":12}}');
    expect(open(tab).getSnapshot("t")).toMatchObject({
      sort: { col: "spent", dir: "desc" },
      widths: { spent: 140, name: 16 },
      isCustomized: true,
    });
    tab.browser.data.set(KEY, "{not json");
    expect(open(tab).getSnapshot("t").isCustomized).toBe(false);
  });

  it("follows other tabs while someone listens, catches up when they start, and keeps a drag of its own", () => {
    const browser = new FakeBrowser();
    const [here, there] = [browser.openTab(), browser.openTab()];
    const [a, b] = [open(here), open(there)];
    expect(a.getSnapshot("t").isCustomized).toBe(false);
    b.commitWidth("t", "a", 200, spec);
    const listener = vi.fn();
    const leave = a.subscribe("t", listener);
    expect(a.getSnapshot("t").widths).toEqual({ a: 200 });
    a.previewWidth("t", "b", 300, spec);
    b.toggleSort("t", "a");
    expect(listener).toHaveBeenCalledTimes(2);
    expect(a.getSnapshot("t")).toMatchObject({ sort: { col: "a", dir: "asc" }, widths: { a: 200, b: 300 } });
    browser.clearElsewhere();
    expect(a.getSnapshot("t")).toMatchObject({ sort: null, widths: { b: 300 }, persistedWidths: {} });
    expect(here.attached.get("storage")).toBe(1);
    leave();
    expect(here.attached.size).toBe(0);
  });

  it("ignores another storage area's events", () => {
    const tab = new FakeBrowser().openTab();
    const store = open(tab);
    const listener = vi.fn();
    store.subscribe("t", listener);
    tab.browser.data.set(KEY, '{"sort":null,"widths":{"a":200}}');
    tab.fireStorage(KEY, {});
    expect(listener).not.toHaveBeenCalled();
    tab.fireStorage(KEY);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("saves a change that could not be written along with the next one that can", () => {
    const tab = new FakeBrowser().openTab();
    const store = open(tab);
    store.subscribe("t", () => {});
    tab.setThrows = true;
    store.commitWidth("t", "a", 200, spec);
    expect(store.getSnapshot("t").widths).toEqual({ a: 200 });
    expect(tab.browser.data.size).toBe(0);
    tab.setThrows = false;
    store.toggleSort("t", "b");
    expect(JSON.parse(tab.browser.data.get(KEY)!)).toEqual({ sort: { col: "b", dir: "asc" }, widths: { a: 200 } });
  });

  it("works on a server and with no storage, and its server snapshot is always the default", () => {
    const store = createTableStore({ storage: null });
    store.commitWidth("t", "a", 200, spec);
    expect(store.getSnapshot("t").widths).toEqual({ a: 200 });
    expect(store.getServerSnapshot()).toMatchObject({ sort: null, widths: {}, isCustomized: false });
    const blocked = new FakeBrowser().openTab();
    blocked.accessThrows = true;
    expect(open(blocked).getSnapshot("t").isCustomized).toBe(false);
  });

  it("dispose drops listeners and drags; a later subscribe starts again", () => {
    const tab = new FakeBrowser().openTab();
    const store = open(tab);
    const listener = vi.fn();
    store.subscribe("t", listener);
    store.previewWidth("t", "a", 300, spec);
    store.dispose();
    expect(tab.attached.size).toBe(0);
    expect(store.getSnapshot("t").activeResizeCol).toBeNull();
    store.commitWidth("t", "a", 200, spec);
    expect(listener).toHaveBeenCalledTimes(1);
    store.subscribe("t", listener);
    expect(tab.attached.get("storage")).toBe(1);
  });
});
