// Column widths read from the page: a fixed table whose <col>s ask for less than it has, and a table of CSS Grid rows
// whose columns know the least they need. Both sit in boxes that scroll, which measuring must not move.

import {
  createTableStore,
  type GridColMetricSpec,
  ResetColumnsButton,
  ResizeGrip,
  TableStoreProvider,
  useGridColMetrics,
  useHeadWidths,
  useTableControls,
} from "@n-uf/ledger-ui/blocks";
import { Checkbox } from "@n-uf/ledger-ui/controls";
import { type CSSProperties, type ReactElement, useRef } from "react";
import { useKnobs } from "../lab.ts";
import { Readout, Specimen } from "../ui.tsx";

const tables = createTableStore({ storagePrefix: "ledger-lab-widths:" });
const FIXED = "jobs";
const GRID = "runs";
/** Scripts (and the headless check) dispatch it to have both tables measured again. */
const REMEASURE = "ledger-lab:remeasure";

type JobCol = "job" | "pool" | "state" | "note";
/** Only Pool asks for a width. The last column takes what is left, so it has no grip. */
const JOB_COLS: readonly { readonly key: JobCol; readonly label: string; readonly width?: number }[] = [
  { key: "job", label: "Job" },
  { key: "pool", label: "Pool", width: 96 },
  { key: "state", label: "State" },
  { key: "note", label: "Note" },
];
const JOB_KEYS = JOB_COLS.map((col) => col.key);
const JOBS = ["Type checks", "Browser suite", "Unit tests", "Package smoke", "Mutation sweep", "Image builds"];

/** The browser shares out the room no `<col>` asks for, and the grips start from what is drawn. */
function JobsTable(): ReactElement {
  const table = useTableControls<JobCol>(FIXED);
  const room = useRef<HTMLTableSectionElement | null>(null);
  const head = useRef<HTMLTableRowElement | null>(null);
  const drawn = useHeadWidths(head, room, JOB_KEYS, { remeasureEvent: REMEASURE });
  return (
    <>
      <div className="lab-cw-wrap" data-testid="cw-fixed-wrap">
        <table className="lab-dt lab-cw-fixed" aria-label="Jobs">
          <colgroup>
            {JOB_COLS.map(({ key, width }) => (
              <col key={key} style={{ width: table.widths[key] ?? width }} />
            ))}
          </colgroup>
          <thead ref={room}>
            <tr ref={head}>
              {JOB_COLS.map(({ key, label, width }) => (
                <th key={key} scope="col" data-lu-col={key}>
                  <span className="lab-dt-label">{label}</span>
                  {key === "note" ? null : (
                    <ResizeGrip
                      col={key}
                      label={label}
                      currentWidth={drawn[key] ?? width ?? 48}
                      minWidth={48}
                      maxWidth={480}
                      onPreview={(next) => table.previewWidth(key, next, { minWidth: 48 })}
                      onCommit={(next) => table.commitWidth(key, next, { minWidth: 48 })}
                      onCancel={table.cancelPreview}
                      onReset={() => table.clearWidth(key)}
                    />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {JOBS.map((job, i) => (
              <tr key={job}>
                <td>{job}</td>
                <td>{i % 2 ? "n-uf Fleet" : "n-uf Burst"}</td>
                <td>{i % 3 ? "Done" : "Running"}</td>
                <td>{i % 3 ? "" : "Started a minute ago"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lab-dt-readouts">
        <Readout label="Drawn">
          <span data-testid="cw-fixed-drawn">{JOB_KEYS.map((key) => drawn[key] ?? "–").join(" ")}</span>
        </Readout>
        <Readout label="Asked for">
          {JOB_COLS.map(({ key, width }) => Math.round(table.widths[key] ?? width ?? 0) || "auto").join(" ")}
        </Readout>
      </div>
    </>
  );
}

type RunCol = "run" | "branch" | "commit" | "time" | "cost";
const RUN_COLS: readonly (GridColMetricSpec<RunCol> & { readonly label: string; readonly width: number })[] = [
  { key: "run", cssVar: "--cw-run", label: "Run", width: 150 },
  { key: "branch", cssVar: "--cw-branch", label: "Branch", width: 170 },
  { key: "commit", cssVar: "--cw-commit", label: "Commit", width: 100 },
  { key: "time", cssVar: "--cw-time", label: "Time", width: 90 },
  { key: "cost", cssVar: "--cw-cost", label: "Cost", width: 90 },
];
const RUNS = Array.from({ length: 18 }, (_, i) => ({
  run: `${["Type checks", "Browser suite", "Unit tests"][i % 3]} #${418 - i}`,
  branch: i % 4 === 0 ? "wave/overlay-stack" : "main",
  commit: ["9c53bf4", "24a80bf", "f2c8ba5"][i % 3]!,
  time: `${(i % 5) + 1}m ${(i * 7) % 60}s`,
  cost: `$${(1.2 + i * 0.35).toFixed(2)}`,
}));

function RunsTable({ long }: { long: boolean }): ReactElement {
  const table = useTableControls<RunCol>(GRID);
  const grid = useRef<HTMLDivElement | null>(null);
  const head = useRef<HTMLDivElement | null>(null);
  const { current, least } = useGridColMetrics(grid, head, RUN_COLS, "[data-cw-row]", [long, RUNS.length], {
    remeasureEvent: REMEASURE,
  });
  const style = Object.fromEntries(
    RUN_COLS.map(({ key, cssVar, width }) => [cssVar, `${table.widths[key] ?? width}px`]),
  ) as CSSProperties;
  return (
    <>
      <div className="lab-cw-wrap lab-cw-scroll" data-testid="cw-grid-wrap">
        {/* biome-ignore lint/a11y/useSemanticElements: a table of grid rows is what this page shows */}
        <div ref={grid} role="table" aria-label="Runs" className="lab-cw-grid" style={style} data-testid="cw-grid">
          {/* biome-ignore lint/a11y/useSemanticElements: as above */}
          {/* biome-ignore lint/a11y/useFocusableInteractive: a row of heads, not a control */}
          <div ref={head} role="row" className="lab-cw-row lab-cw-head" data-cw-row="">
            {RUN_COLS.map(({ key, label, width }) => {
              const spec = { minWidth: least[key] ?? 40 };
              return (
                // biome-ignore lint/a11y/useSemanticElements: as above
                // biome-ignore lint/a11y/useFocusableInteractive: its grip takes the focus
                <span key={key} role="columnheader" data-lu-col={key}>
                  <span>{label}</span>
                  <ResizeGrip
                    col={key}
                    label={label}
                    currentWidth={current[key] ?? width}
                    minWidth={spec.minWidth}
                    maxWidth={480}
                    onPreview={(next) => table.previewWidth(key, next, spec)}
                    onCommit={(next) => table.commitWidth(key, next, spec)}
                    onCancel={table.cancelPreview}
                    onReset={() => table.clearWidth(key)}
                  />
                </span>
              );
            })}
          </div>
          {RUNS.map((run) => (
            // biome-ignore lint/a11y/useSemanticElements: as above
            // biome-ignore lint/a11y/useFocusableInteractive: as above
            <div key={run.run} role="row" className="lab-cw-row" data-cw-row="">
              {RUN_COLS.map(({ key }) => (
                // biome-ignore lint/a11y/useSemanticElements: as above
                <span key={key} role="cell">
                  <span>{key === "branch" && long ? `${run.branch}/with-a-long-name` : run[key]}</span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="lab-dt-readouts">
        <Readout label="Drawn">
          <span data-testid="cw-grid-current">{RUN_COLS.map(({ key }) => current[key] ?? "–").join(" ")}</span>
        </Readout>
        <Readout label="Least">
          <span data-testid="cw-grid-least">{RUN_COLS.map(({ key }) => least[key] ?? "–").join(" ")}</span>
        </Readout>
      </div>
    </>
  );
}

export function ColumnWidthsSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("column-widths", { long: false });
  return (
    <Specimen
      knobs={<Checkbox label="Long branch names" checked={knobs.long} onChange={(long) => setKnobs({ long })} />}
    >
      <TableStoreProvider store={tables}>
        <div className="lab-stack lab-dt-stack" data-specimen="column-widths">
          <section className="lu-panel lab-dt-pane">
            <header className="lab-dt-head">
              <span className="lu-lbl">Head widths</span>
              <ResetColumnsButton tableId={FIXED} />
            </header>
            <JobsTable />
          </section>
          <section className="lu-panel lab-dt-pane">
            <header className="lab-dt-head">
              <span className="lu-lbl">Grid columns</span>
              <ResetColumnsButton tableId={GRID} />
            </header>
            <RunsTable long={knobs.long} />
          </section>
          <p className="lab-note">
            Drag a column's right edge: it starts from the width on the screen, so nothing jumps. In the lower table a
            column stops at the least its words need, and measuring that leaves the scroll where it was.
          </p>
        </div>
      </TableStoreProvider>
    </Specimen>
  );
}
