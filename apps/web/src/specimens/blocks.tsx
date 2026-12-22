import {
  createTableStore,
  ResetColumnsButton,
  ResizeGrip,
  SortGlyph,
  type SortKind,
  sortDirectionSign,
  sortHeadProps,
  sortIndicator,
  TableStoreProvider,
  useTableControls,
  useTableFit,
} from "@n-uf/ledger-ui/blocks";
import { type ReactElement, useMemo } from "react";
import { useKnobs } from "../lab.ts";
import { Readout, Specimen } from "../ui.tsx";
import { dayDate, money, percent } from "./ledger-data.ts";

type Col = "name" | "spend" | "change" | "cap" | "status" | "updated" | "note";

interface Row {
  readonly name: string;
  readonly spend: number;
  readonly change: number;
  readonly cap: number;
  readonly status: string;
  readonly updated: string;
  readonly note: string;
}

const COLUMNS: readonly { readonly id: Col; readonly label: string; readonly kind: SortKind }[] = [
  { id: "name", label: "Workload", kind: "text" },
  { id: "spend", label: "Spend", kind: "figure" },
  { id: "change", label: "Change", kind: "figure" },
  { id: "cap", label: "% of cap", kind: "figure" },
  { id: "status", label: "Status", kind: "text" },
  { id: "updated", label: "Updated", kind: "date" },
  { id: "note", label: "Note", kind: "text" },
];
/** Kept longest first: Note is the first to drop. */
const ORDER: readonly Col[] = ["change", "cap", "status", "updated", "note"];
const NEVER: readonly Col[] = ["spend"];
const CAP: Readonly<Partial<Record<Col, number>>> = { note: 200 };

const ROWS: readonly Row[] = [
  row("Type checks", 214.08, 12.4, 0.61, "Posted", "2026-12-21", "Runs on every push"),
  row("Browser suite", 486.3, 48.15, 0.97, "Watch", "2026-12-21", "One worker per viewport since the last release"),
  row("Unit tests", 98.52, -6.2, 0.33, "Posted", "2026-12-20", "Sharded in four"),
  row("Package smoke", 21.77, 0.9, 0.09, "Posted", "2026-12-20", "Cold install from the packed tarball"),
  row("Mutation sweep", 1204.6, 310.44, 1.21, "Over cap", "2026-12-19", "Weekly, paused until the cap is raised"),
  row("Image builds", 152.0, -41.75, 0.44, "Posted", "2026-12-18", ""),
  row("Docs preview", 8.41, 0, 0.04, "Estimate", "2026-12-17", "Final figure on the 1st"),
  row("Nightly backup", 63.9, 2.1, 0.29, "Pending", "2026-12-16", "Edge region only"),
];

function row(
  name: string,
  spend: number,
  change: number,
  cap: number,
  status: string,
  updated: string,
  note: string,
): Row {
  return { name, spend, change, cap, status, updated, note };
}

const TONE: Readonly<Record<string, string>> = { Watch: "orange", "Over cap": "red", Posted: "green" };

const TABLE = "workloads";
const tables = createTableStore({ storagePrefix: "ledger-lab-tbl:" });

function cellOf(item: Row, col: Col): ReactElement | string {
  switch (col) {
    case "spend":
      return money(item.spend);
    case "change":
      return item.change === 0
        ? "0.00"
        : `${item.change > 0 ? "+" : "−"}${money(Math.abs(item.change)).replace("$", "")}`;
    case "cap":
      return percent(item.cap * 100);
    case "status":
      return (
        <span className="lu-chip" data-tone={TONE[item.status]}>
          {item.status}
        </span>
      );
    case "updated":
      return dayDate(item.updated);
    default:
      return item[col];
  }
}

const isFigure = (col: Col): boolean => COLUMNS.find((c) => c.id === col)?.kind === "figure";
const cellClass = (col: Col): string => (isFigure(col) ? "lu-num" : "lab-dt-text");

/** The pane's head: it shares nothing with the table below but the store. */
function PaneHead(): ReactElement {
  return (
    <header className="lab-dt-head" data-dt-head="">
      <span className="lu-lbl">Workloads</span>
      <ResetColumnsButton tableId={TABLE} />
      <span className="lab-dt-sum lu-mono">{money(ROWS.reduce((sum, item) => sum + item.spend, 0))}</span>
    </header>
  );
}

function WorkloadsTable(): ReactElement {
  const table = useTableControls<Col>(TABLE);
  const { sort } = table;
  const fit = useTableFit<Col>({
    order: ORDER,
    neverDrop: NEVER,
    nameCol: "name",
    nameFloor: 132,
    minNameFloor: 104,
    cap: CAP,
    userWidths: table.widths,
    activeResizeCol: table.activeResizeCol,
    measureKey: ROWS.length,
  });
  const rows = useMemo(() => {
    if (!sort) return ROWS;
    const sign = sortDirectionSign(sort.dir);
    return [...ROWS].sort((a, b) => {
      const x = a[sort.col];
      const y = b[sort.col];
      return sign * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)));
    });
  }, [sort]);

  return (
    <>
      <div ref={fit.wrapRef} className="lab-dt-wrap" data-dt-wrap="">
        <table
          ref={fit.tableRef}
          className={`${fit.cls} lab-dt`}
          style={fit.style}
          aria-label="Workloads"
          data-shown={COLUMNS.filter((col) => fit.shown.has(col.id))
            .map((col) => col.id)
            .join(" ")}
        >
          <colgroup>
            {COLUMNS.map(({ id }) => (
              <col
                key={id}
                className={fit.colClass(id)}
                style={id === "name" ? undefined : { width: fit.widths[id] }}
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              {COLUMNS.map(({ id, label, kind }) => {
                const least = (id === "name" ? fit.nameMin : fit.naturalNeeds[id]) ?? 48;
                const spec = { minWidth: least };
                return (
                  <th
                    key={id}
                    scope="col"
                    data-lu-col={id}
                    data-figure={kind === "figure" ? "" : undefined}
                    className={fit.colClass(id)}
                    {...sortHeadProps(id, sort, table.toggleSort, kind)}
                  >
                    <span className="lab-dt-label">
                      <span>{label}</span>
                      <SortGlyph dir={sortIndicator(sort, id)} />
                    </span>
                    <ResizeGrip
                      col={id}
                      label={label}
                      currentWidth={fit.widths[id] ?? least}
                      minWidth={least}
                      maxWidth={480}
                      onPreview={(width) => table.previewWidth(id, width, spec)}
                      onCommit={(width) => table.commitWidth(id, width, spec)}
                      onCancel={table.cancelPreview}
                      onReset={() => table.clearWidth(id)}
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr key={item.name}>
                {COLUMNS.map(({ id }) => (
                  <td key={id} className={fit.colClass(id, cellClass(id))}>
                    {cellOf(item, id)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={fit.shown.size} className="lab-dt-note">
                Sample data. A note across the whole table asks for no room: it is left out when the columns are
                measured.
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="lab-dt-readouts" data-dt-readouts="">
        <Readout label="Columns">
          {fit.shown.size} of {COLUMNS.length}
          {fit.unfit ? ", scrolls" : ""}
        </Readout>
        <Readout label="Sort">{sort ? `${sort.col} ${sort.dir}` : "none"}</Readout>
        <Readout label="Own widths">
          {Object.entries(table.state.persistedWidths)
            .map(([col, width]) => `${col} ${width}`)
            .join(", ") || "none"}
        </Readout>
        <Readout label="Dragging">
          {table.activeResizeCol ? `${table.activeResizeCol} ${table.widths[table.activeResizeCol] ?? "auto"}` : "no"}
        </Readout>
      </div>
    </>
  );
}

const WIDTHS = { min: 280, max: 960 } as const;

export function DataTableSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("data-table", { width: WIDTHS.max as number });
  return (
    <Specimen
      knobs={
        <label className="lab-knob lab-dt-width">
          <span className="lu-lbl">Widest pane</span>
          <input
            type="range"
            min={WIDTHS.min}
            max={WIDTHS.max}
            step={4}
            value={knobs.width}
            onChange={(event) => setKnobs({ width: Number(event.currentTarget.value) })}
          />
          <output className="lu-mono">{knobs.width}px</output>
        </label>
      }
    >
      <TableStoreProvider store={tables}>
        <div className="lab-stack lab-dt-stack" data-specimen="data-table">
          <section className="lu-panel lab-dt-pane" style={{ width: `min(100%, ${knobs.width}px)` }}>
            <PaneHead />
            <WorkloadsTable />
          </section>
          <p className="lab-note">
            Click a head to sort. Drag its right edge to resize, or focus the edge and press the arrow keys; Home and a
            double click go back to the automatic width. Escape during a drag puts the width back.
          </p>
        </div>
      </TableStoreProvider>
    </Specimen>
  );
}
