// @vitest-environment happy-dom
// Bug family 3 in the page: a pane's head and its table on one store, the resize grip, the sort head and the reset button.
import {
  createTableStore,
  ResetColumnsButton,
  ResizeGrip,
  type ResizeGripProps,
  SortGlyph,
  type SortKind,
  sortHeadProps,
  sortIndicator,
  type TableStore,
  TableStoreProvider,
  type UseTableControlsResult,
  useTableControls,
} from "@n-uf/ledger-ui/blocks";
import { ENV_BADGE_TONES, EnvBadge } from "@n-uf/ledger-ui/chrome";
import { act, type ReactElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let container: HTMLElement;
let root: Root | undefined;
let store: TableStore;
beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  store = createTableStore({ storage: null });
  container = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function render(element: ReactElement | null): void {
  act(() => {
    root ??= createRoot(container);
    root.render(<StrictMode>{element}</StrictMode>);
  });
}
const $ = <T extends Element = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;
const send = (target: EventTarget, event: Event): Event => {
  act(() => void target.dispatchEvent(event));
  return event;
};
const pointer = (type: string, clientX: number, init: PointerEventInit = {}): Event =>
  send($(".lu-grip"), new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, clientX, ...init }));
const key = (target: EventTarget, name: string, init: KeyboardEventInit = {}): Event =>
  send(target, new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));
const click = (el: Element): Event => send(el, new MouseEvent("click", { bubbles: true, cancelable: true }));

type Col = "name" | "spend";
let controls: UseTableControlsResult<Col>;
function Head({ col, kind }: { col: Col; kind?: SortKind }): ReactElement {
  controls = useTableControls<Col>("t", { specs: { spend: { minWidth: 80 }, name: { minWidth: 100 } } });
  return (
    <table>
      <thead>
        <tr>
          <th {...sortHeadProps(col, controls.sort, controls.toggleSort, kind)}>
            {col}
            <SortGlyph dir={sortIndicator(controls.sort, col)} />
            <ResizeGrip
              col={col}
              label="Spend"
              currentWidth={controls.widths[col] ?? 80}
              minWidth={80}
              maxWidth={400}
              onPreview={(w) => controls.previewWidth(col, w)}
              onCommit={(w) => controls.commitWidth(col, w)}
              onCancel={controls.cancelPreview}
              onReset={() => controls.clearWidth(col)}
            />
          </th>
        </tr>
      </thead>
    </table>
  );
}
/** One mounted grip whose table and column can change. Its callbacks belong to the render they were made in. */
function Moving(props: {
  table: string;
  col?: Col;
  storageKey?: string;
  /** `onCancel` as a new function on every render, which says nothing about its table. */
  inline?: boolean;
  /** Passes the grip its `tableId`. */
  named?: boolean;
  /** The table's own limit for the column, given to `useTableControls` and the grip. */
  minWidth?: number;
}): ReactElement {
  const { table, col = "spend", storageKey, inline, named, minWidth } = props;
  const own = useTableControls<Col>(table, {
    store,
    ...(storageKey === undefined ? {} : { storageKey }),
    ...(minWidth === undefined ? {} : { specs: { [col]: { minWidth } } }),
  });
  return (
    <ResizeGrip
      col={col}
      {...(named ? { tableId: table } : {})}
      label={col}
      currentWidth={own.widths[col] ?? 120}
      minWidth={minWidth ?? 80}
      onPreview={(w) => own.previewWidth(col, w)}
      onCommit={(w) => own.commitWidth(col, w)}
      onCancel={inline ? () => own.cancelPreview() : own.cancelPreview}
      onReset={() => own.clearWidth(col)}
    />
  );
}
const Page = (props: { children?: ReactElement }): ReactElement => (
  <TableStoreProvider store={store}>
    <header>
      <ResetColumnsButton tableId="t" />
    </header>
    {props.children ?? <Head col="spend" kind="figure" />}
  </TableStoreProvider>
);

describe("the sort head", () => {
  it("sorts by click, Enter and Space, says so to assistive tech, and moves only its glyph's attribute", () => {
    render(<Page />);
    const th = $("th");
    const state = () => [th.getAttribute("aria-sort"), $(".lu-sg").getAttribute("data-dir")];
    expect(th.tabIndex).toBe(0);
    expect(state()).toEqual(["none", null]);
    click(th);
    expect(state()).toEqual(["descending", "desc"]);
    expect(key(th, "Enter").defaultPrevented).toBe(true);
    expect(state()).toEqual(["ascending", "asc"]);
    expect(key(th, " ").defaultPrevented).toBe(true);
    expect(state()).toEqual(["none", null]);
    key(th, "a");
    expect(state()).toEqual(["none", null]);
    expect($(".lu-sg").getAttribute("aria-hidden")).toBe("true");
  });

  it("hints downwards only while unsorted and asked to", () => {
    const attributes = () => [$(".lu-sg").getAttribute("data-dir"), $(".lu-sg").getAttribute("data-hint-dir")];
    render(<SortGlyph dir={null} />);
    expect(attributes()).toEqual([null, null]);
    render(<SortGlyph dir={null} hintDir="asc" />);
    expect(attributes()).toEqual([null, null]);
    render(<SortGlyph dir={null} hintDir="desc" />);
    expect(attributes()).toEqual([null, "desc"]);
    for (const dir of ["asc", "desc"] as const) {
      render(<SortGlyph dir={dir} hintDir="desc" />);
      expect(attributes()).toEqual([dir, null]);
    }
  });

  it("sorts text upwards first when no kind is given", () => {
    const toggle = vi.fn();
    sortHeadProps("name", null, toggle).onClick();
    expect(toggle).toHaveBeenCalledWith("name", undefined);
    render(
      <Page>
        <Head col="name" />
      </Page>,
    );
    click($("th"));
    expect(controls.sort).toEqual({ col: "name", dir: "asc" });
  });
});

describe("the resize grip", () => {
  it("previews from where the drag began and commits once", () => {
    render(<Page />);
    const commit = vi.spyOn(store, "commitWidth");
    expect(pointer("pointerdown", 500).defaultPrevented).toBe(true);
    expect($(".lu-grip").hasAttribute("data-active")).toBe(true);
    pointer("pointermove", 520);
    pointer("pointermove", 560);
    expect(controls.widths).toEqual({ spend: 140 });
    expect(controls.activeResizeCol).toBe("spend");
    expect($(".lu-grip").getAttribute("aria-valuenow")).toBe("140");
    pointer("pointermove", 5000);
    expect(controls.widths).toEqual({ spend: 400 });
    pointer("pointermove", 540);
    expect(commit).not.toHaveBeenCalled();
    pointer("pointerup", 540);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(controls.state).toMatchObject({ persistedWidths: { spend: 120 }, activeResizeCol: null });
    expect($(".lu-grip").hasAttribute("data-active")).toBe(false);
  });

  it("a press that moves less than 2px is a click and changes nothing", () => {
    render(<Page />);
    pointer("pointerdown", 500);
    pointer("pointermove", 501);
    pointer("pointerup", 501);
    expect(controls.isCustomized).toBe(false);
    pointer("pointerdown", 500, { button: 2 });
    pointer("pointermove", 600);
    expect(controls.activeResizeCol).toBeNull();
    // Another finger is not this drag.
    pointer("pointerdown", 500);
    pointer("pointermove", 600, { pointerId: 2 });
    pointer("pointerup", 600, { pointerId: 2 });
    expect(controls.activeResizeCol).toBeNull();
    expect($(".lu-grip").hasAttribute("data-active")).toBe(true);
  });

  it("Escape, a lost pointer and an unmount all put the width back", () => {
    store.commitWidth("t", "spend", 200);
    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    const ways: (() => void)[] = [
      () => pointer("pointercancel", 0),
      () => pointer("lostpointercapture", 0),
      () => expect(key(document.body, "Escape").defaultPrevented).toBe(true),
      () => render(null),
    ];
    for (const leave of ways) {
      render(<Page />);
      const before = store.getSnapshot("t");
      pointer("pointerdown", 500);
      pointer("pointermove", 560);
      expect(store.getSnapshot("t").widths).toEqual({ spend: 260 });
      leave();
      expect(store.getSnapshot("t")).toEqual(before);
    }
    // The Escape that ended a drag closed nothing else.
    expect(outer).not.toHaveBeenCalled();
    render(<Page />);
    key(document.body, "Escape");
    expect(outer).toHaveBeenCalledTimes(1);
    document.removeEventListener("keydown", outer);
  });

  const dragTo180 = (): void => {
    pointer("pointerdown", 500);
    pointer("pointermove", 560);
  };
  const active = () => $(".lu-grip").hasAttribute("data-active");

  it("a grip given another table in mid-drag rolls the first back and gives the second nothing", () => {
    const moves: [ReactElement, ReactElement][] = [
      [<Moving key="1" table="A" />, <Moving key="1" table="B" />],
      [<Moving key="2" table="A" inline named />, <Moving key="2" table="B" inline named />],
    ];
    for (const [from, to] of moves) {
      render(from);
      const grip = $(".lu-grip");
      dragTo180();
      expect(store.getSnapshot("A")).toMatchObject({ widths: { spend: 180 }, activeResizeCol: "spend" });
      render(to);
      expect($(".lu-grip")).toBe(grip);
      expect(active()).toBe(false);
      pointer("pointermove", 580);
      pointer("pointerup", 580);
      for (const id of ["A", "B"]) {
        expect(store.getSnapshot(id), id).toMatchObject({ widths: {}, persistedWidths: {}, activeResizeCol: null });
      }
      // The grip works for the table it now stands for.
      dragTo180();
      pointer("pointerup", 560);
      expect(store.getSnapshot("B").persistedWidths).toEqual({ spend: 180 });
      expect(store.getSnapshot("A").persistedWidths).toEqual({});
      act(() => store.resetColumns("B"));
    }
  });

  it("a drag the grip cannot tell has moved tables ends on its first table, under that table's limits", () => {
    store.commitWidth("A", "spend", 120);
    render(<Moving table="A" minWidth={80} inline />);
    const grip = $(".lu-grip");
    dragTo180();
    expect(store.getSnapshot("A").widths).toEqual({ spend: 180 });
    const untouched = store.getSnapshot("B");
    render(<Moving table="B" minWidth={200} inline />);
    expect($(".lu-grip")).toBe(grip);
    expect(active()).toBe(true);
    pointer("pointerup", 560);
    // Under B's least width of 200, 180 would have cleared A's column.
    expect(store.getSnapshot("A")).toMatchObject({ persistedWidths: { spend: 180 }, activeResizeCol: null });
    expect(store.getSnapshot("B")).toEqual(untouched);
    expect(untouched).toMatchObject({ widths: {}, persistedWidths: {}, activeResizeCol: null });
  });

  it("the same table under another storage key is another table", () => {
    render(<Moving table="A" storageKey="one" />);
    dragTo180();
    render(<Moving table="A" storageKey="two" />);
    expect(active()).toBe(false);
    pointer("pointerup", 560);
    for (const storageKey of ["one", "two"]) {
      expect(store.getSnapshot("A", storageKey)).toMatchObject({ persistedWidths: {}, activeResizeCol: null });
    }
  });

  it("a grip given another column in mid-drag cancels the first one's preview", () => {
    for (const inline of [false, true]) {
      render(<Moving table="A" col="spend" inline={inline} />);
      const cancelled = vi.spyOn(store, "cancelPreview");
      dragTo180();
      render(<Moving table="A" col="name" inline={inline} />);
      expect(cancelled.mock.calls).toEqual([["A"]]);
      expect(active()).toBe(false);
      pointer("pointermove", 580);
      pointer("pointerup", 580);
      expect(store.getSnapshot("A")).toMatchObject({ widths: {}, persistedWidths: {}, activeResizeCol: null });
      cancelled.mockRestore();
    }
  });

  it("an inline onCancel on the same table does not end the drag, however often it renders", () => {
    render(<Moving table="A" inline />);
    const cancelled = vi.spyOn(store, "cancelPreview");
    dragTo180();
    render(<Moving table="A" inline />);
    render(<Moving table="A" inline />);
    expect(active()).toBe(true);
    expect(cancelled).not.toHaveBeenCalled();
    pointer("pointermove", 570);
    pointer("pointerup", 570);
    expect(store.getSnapshot("A").persistedWidths).toEqual({ spend: 190 });
  });

  it("another pointer that is cancelled or loses its capture does not end the drag", () => {
    render(<Moving table="A" />);
    dragTo180();
    pointer("pointercancel", 0, { pointerId: 2 });
    pointer("lostpointercapture", 0, { pointerId: 2 });
    expect(active()).toBe(true);
    expect(store.getSnapshot("A").widths).toEqual({ spend: 180 });
    pointer("pointermove", 570);
    pointer("pointerup", 570);
    expect(store.getSnapshot("A").persistedWidths).toEqual({ spend: 190 });
  });

  it("the release after an Escape saves nothing", () => {
    render(<Page />);
    pointer("pointerdown", 500);
    pointer("pointermove", 560);
    key(document.body, "Escape");
    pointer("pointermove", 600);
    pointer("pointerup", 600);
    expect(controls.isCustomized).toBe(false);
  });

  it("arrow keys step by 8px inside the limits, Home and a double click go back to automatic", () => {
    render(<Page />);
    const grip = $(".lu-grip");
    expect(key(grip, "ArrowRight").defaultPrevented).toBe(true);
    key(grip, "ArrowRight");
    expect(controls.widths).toEqual({ spend: 96 });
    key(grip, "ArrowLeft");
    expect(controls.widths).toEqual({ spend: 88 });
    key(grip, "ArrowLeft");
    expect(controls.widths).toEqual({});
    const commit = vi.spyOn(store, "commitWidth");
    key(grip, "ArrowLeft");
    expect(commit).not.toHaveBeenCalled();
    act(() => controls.commitWidth("spend", 300));
    key(grip, "Home");
    expect(controls.widths).toEqual({});
    act(() => controls.commitWidth("spend", 300));
    send(grip, new MouseEvent("dblclick", { bubbles: true }));
    expect(controls.widths).toEqual({});
  });

  it("nothing done on it reaches the head; the app's own shortcuts do", () => {
    render(<Page />);
    const heard = vi.fn();
    for (const type of ["click", "dblclick", "keydown", "pointerdown"]) document.body.addEventListener(type, heard);
    const grip = $(".lu-grip");
    click(grip);
    send(grip, new MouseEvent("dblclick", { bubbles: true }));
    for (const name of ["ArrowRight", "ArrowLeft", "Home", "Enter", " "]) key(grip, name);
    pointer("pointerdown", 1);
    pointer("pointerup", 1);
    expect(controls.sort).toBeNull();
    // React hears at its root, so what it stops never gets further.
    expect(heard).not.toHaveBeenCalled();
    key(grip, "k", { metaKey: true });
    expect(key(grip, "ArrowLeft", { altKey: true }).defaultPrevented).toBe(false);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  /** Only the header cell has a width: whatever else the grip might read is 0 wide. */
  const drawnAt = (width: number): void => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return new DOMRect(0, 0, this.hasAttribute("data-head") ? width : 0, 20);
    });
  };
  const heads: [string, (grip: ReactElement) => ReactElement][] = [
    [
      "a th",
      (grip) => (
        <table>
          <thead>
            <tr>
              <th data-head="">
                <span>{grip}</span>
              </th>
            </tr>
          </thead>
        </table>
      ),
    ],
    [
      "a columnheader",
      (grip) => (
        // biome-ignore lint/a11y/useSemanticElements: a CSS Grid table's head cell
        // biome-ignore lint/a11y/useFocusableInteractive: it only holds the grip
        <div role="columnheader" data-head="">
          <span>{grip}</span>
        </div>
      ),
    ],
    ["a plain grid cell", (grip) => <div data-head="">{grip}</div>],
  ];

  it.each(heads)("without currentWidth it starts from the width %s is drawn at", (_, head) => {
    const onPreview = vi.fn();
    const onCommit = vi.fn();
    render(
      head(
        <ResizeGrip
          col="spend"
          label="Spend"
          minWidth={80}
          onPreview={onPreview}
          onCommit={onCommit}
          onCancel={() => {}}
          onReset={() => {}}
        />,
      ),
    );
    const grip = $(".lu-grip");
    expect(grip.hasAttribute("aria-valuenow")).toBe(false);
    drawnAt(200.4);
    pointer("pointerdown", 500);
    pointer("pointermove", 530);
    pointer("pointerup", 530);
    expect(onPreview.mock.calls).toEqual([[230]]);
    expect(onCommit.mock.calls).toEqual([[230]]);
    // Read again for each key.
    drawnAt(230);
    key(grip, "ArrowRight");
    key(grip, "ArrowLeft");
    expect(onCommit.mock.calls.slice(1)).toEqual([[238], [222]]);
    // Not laid out: the least width stands in, and a step below it commits nothing.
    drawnAt(0);
    key(grip, "ArrowRight");
    key(grip, "ArrowLeft");
    expect(onCommit.mock.calls.slice(3)).toEqual([[88]]);
    expect(grip.hasAttribute("aria-valuenow")).toBe(false);
  });

  it("a given currentWidth wins over the drawn one", () => {
    const onCommit = vi.fn();
    render(
      <div data-head="">
        <ResizeGrip
          col="spend"
          label="Spend"
          currentWidth={120}
          minWidth={80}
          onPreview={() => {}}
          onCommit={onCommit}
          onCancel={() => {}}
          onReset={() => {}}
        />
      </div>,
    );
    drawnAt(500);
    pointer("pointerdown", 500);
    pointer("pointermove", 530);
    pointer("pointerup", 530);
    key($(".lu-grip"), "ArrowRight");
    expect(onCommit.mock.calls).toEqual([[150], [128]]);
    expect($(".lu-grip").getAttribute("aria-valuenow")).toBe("120");
  });

  it("is a named, focusable separator with its limits", () => {
    const props: ResizeGripProps<Col> = {
      col: "spend",
      label: "Spend",
      currentWidth: 120.4,
      minWidth: 80,
      onPreview: () => {},
      onCommit: () => {},
      onCancel: () => {},
      onReset: () => {},
    };
    render(<ResizeGrip {...props} />);
    const grip = $(".lu-grip");
    const get = (name: string) => grip.getAttribute(name);
    expect([get("role"), get("aria-orientation"), get("aria-label")]).toEqual([
      "separator",
      "vertical",
      "Resize Spend",
    ]);
    expect([get("aria-valuemin"), get("aria-valuenow"), get("aria-valuemax")]).toEqual(["80", "120", "900"]);
    expect(grip.tabIndex).toBe(0);
  });
});

describe("the reset button", () => {
  it("in the pane's head follows the table in its body, and keeps its slot", () => {
    render(<Page />);
    const button = $<HTMLButtonElement>(".lu-tbl-reset");
    const shown = () => !button.hasAttribute("data-hidden");
    expect($(".lu-tbl-reset-slot").getAttribute("data-label")).toBe("Reset columns");
    expect([shown(), button.tabIndex, button.getAttribute("aria-hidden")]).toEqual([false, -1, "true"]);
    click($("th"));
    expect([shown(), button.tabIndex, button.getAttribute("aria-hidden")]).toEqual([true, 0, null]);
    act(() => controls.commitWidth("spend", 200));
    const outer = vi.fn();
    document.body.addEventListener("click", outer);
    click(button);
    expect(outer).not.toHaveBeenCalled();
    expect(controls).toMatchObject({ sort: null, widths: {}, isCustomized: false });
    expect($(".lu-tbl-reset")).toBe(button);
    expect(shown()).toBe(false);
  });

  it("without a reserved place it is there only while it has something to do", () => {
    render(<ResetColumnsButton store={store} tableId="t" reserve={false} />);
    expect($(".lu-tbl-reset")).toBeNull();
    act(() => store.toggleSort("t", "spend"));
    expect($(".lu-tbl-reset").textContent).toBe("Reset columns");
    expect($(".lu-tbl-reset-slot")).toBeNull();
  });

  it("has its title only while it shows", () => {
    for (const reserve of [true, false]) {
      render(<ResetColumnsButton store={store} tableId="t" title="Sort and widths" reserve={reserve} />);
      if (reserve) expect($(".lu-tbl-reset").hasAttribute("title")).toBe(false);
      act(() => store.toggleSort("t", "spend"));
      expect($(".lu-tbl-reset").getAttribute("title")).toBe("Sort and widths");
      act(() => store.resetColumns("t"));
      expect(document.querySelector("[title]")).toBeNull();
    }
  });

  it("works from props alone", () => {
    const onReset = vi.fn();
    render(<ResetColumnsButton customized={false} onReset={onReset} label="Reset" />);
    click($(".lu-tbl-reset"));
    expect(onReset).not.toHaveBeenCalled();
    render(<ResetColumnsButton customized onReset={onReset} label="Reset" />);
    click($(".lu-tbl-reset"));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});

describe("useTableControls", () => {
  it("keeps its actions between renders, and takes limits per call", () => {
    render(<Page />);
    const { commitWidth } = controls;
    render(<Page />);
    expect(controls.commitWidth).toBe(commitWidth);
    act(() => controls.commitWidth("spend", 150, { minWidth: 160 }));
    expect(controls.widths).toEqual({});
    act(() => controls.commitWidth("spend", 150));
    expect(controls.widths).toEqual({ spend: 150 });
  });

  it("needs a store, and renders the default on a server", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderToString(<Head col="spend" />)).toThrow(/TableStoreProvider/);
    store.commitWidth("t", "spend", 200);
    expect(renderToString(<Page />)).toContain('aria-valuenow="80"');
  });
});

describe("EnvBadge", () => {
  it("says its tone unless told otherwise, and takes the usual props", () => {
    expect(ENV_BADGE_TONES).toEqual(["proto", "preview", "live"]);
    let el: HTMLSpanElement | null = null;
    render(
      <>
        {ENV_BADGE_TONES.map((tone) => (
          <EnvBadge key={tone} tone={tone} />
        ))}
        <EnvBadge
          tone="preview"
          id="env"
          className="app-badge"
          title="Sample data"
          aria-label="Demo environment"
          ref={(node) => {
            el = node;
          }}
        >
          Demo
        </EnvBadge>
      </>,
    );
    const badges = [...document.querySelectorAll(".lu-env-badge")];
    expect(badges.map((b) => [b.getAttribute("data-tone"), b.textContent])).toEqual([
      ["proto", "PROTO"],
      ["preview", "PREVIEW"],
      ["live", "LIVE"],
      ["preview", "Demo"],
    ]);
    expect(el).toBe(badges[3]);
    expect(badges[3]!.className).toBe("lu-env-badge app-badge");
    expect(badges[3]!.id).toBe("env");
    expect(badges[3]!.getAttribute("title")).toBe("Sample data");
    expect(badges[3]!.getAttribute("aria-label")).toBe("Demo environment");
  });
});
