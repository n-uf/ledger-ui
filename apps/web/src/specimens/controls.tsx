import {
  Checkbox,
  DateInput,
  LookMenu,
  MonthInput,
  type PickerDraftState,
  type PopupAlign,
  Segmented,
  type SegmentedOption,
  Select,
  type SelectOption,
  usePopup,
} from "@n-uf/ledger-ui/controls";
import { type LookId, type ThemeId, useLook } from "@n-uf/ledger-ui/foundations";
import { type ReactElement, type ReactNode, useRef, useState } from "react";
import { lookStore, useKnobs } from "../lab.ts";
import { Readout, Scope, Specimen, StateKnobBar, type StateKnobs } from "../ui.tsx";

const TODAY = "2026-12-21";

/** A plain menu on usePopup: the specimen of the engine itself. */
export function MenuButton(props: {
  label: string;
  align?: PopupAlign;
  children: ReactNode;
  testId: string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement | null>(null);
  const popupEl = useRef<HTMLDivElement | null>(null);
  const popup = usePopup({
    open,
    onClose: () => setOpen(false),
    anchorRef: anchor,
    popupRef: popupEl,
    align: props.align ?? "left",
    minWidth: 180,
  });
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="lu-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={props.testId}
        onClick={() => setOpen(!open)}
      >
        {props.label}
      </button>
      {popup.portal(
        <div
          ref={popupEl}
          role="dialog"
          aria-label={props.label}
          className="lu-pop lab-menu"
          data-state={popup.state}
          data-side={popup.side}
          data-testid={`${props.testId}-popup`}
          aria-hidden={popup.state === "closing" || undefined}
          style={popup.style}
        >
          {props.children}
        </div>,
      )}
    </>
  );
}

const REGIONS: readonly SelectOption[] = [
  { value: "eu", label: "Europe" },
  { value: "us", label: "United States" },
  { value: "ap", label: "Asia Pacific" },
];

export function PopupSpecimen(): ReactElement {
  const { theme, look, profile } = useLook(lookStore);
  const [region, setRegion] = useState("eu");
  const [scoped, setScoped] = useState("us");
  const [knobs, setKnobs] = useKnobs("popup", { align: "left" as PopupAlign });
  const other: ThemeId = theme === "dark" ? "light" : "dark";
  return (
    <Specimen
      knobs={
        <span className="lab-knob">
          <span className="lu-lbl" id="popup-align">
            Align
          </span>
          <Segmented<PopupAlign>
            aria-labelledby="popup-align"
            size="sm"
            value={knobs.align}
            options={[
              { value: "left", label: "Left" },
              { value: "right", label: "Right" },
            ]}
            onChange={(align) => setKnobs({ align })}
          />
        </span>
      }
    >
      <div className="lab-demo-grid">
        <div className="lab-demo">
          <span className="lu-lbl">Nested tree</span>
          <MenuButton label="Open menu" align={knobs.align} testId="popup-root">
            <p className="lab-menu-text">Level 1. Escape closes only the deepest open popup.</p>
            <MenuButton label="Open submenu" align={knobs.align} testId="popup-child">
              <p className="lab-menu-text">Level 2, stacked one above its parent.</p>
              <Select aria-label="Region" size="sm" value={region} options={REGIONS} onChange={setRegion} />
            </MenuButton>
          </MenuButton>
        </div>
        <div className="lab-demo">
          <span className="lu-lbl">Scope mirroring</span>
          <Scope look={look} theme={other} profile={profile} className="lab-scope-demo">
            <span className="lab-muted">A {other === "dark" ? "Dim" : "Light"} scope; its popup keeps the scope.</span>
            <Select aria-label="Scoped region" value={scoped} options={REGIONS} onChange={setScoped} />
          </Scope>
        </div>
        <div className="lab-demo lab-demo-edge">
          <span className="lu-lbl">Viewport clamp</span>
          <MenuButton label="Near the edge" align="right" testId="popup-edge">
            <p className="lab-menu-text">
              Slid and cut to stay 8px inside the viewport, flipped above when below is short.
            </p>
          </MenuButton>
        </div>
      </div>
    </Specimen>
  );
}

export function CheckboxSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("checkbox", { indeterminate: false } as StateKnobs & { indeterminate: boolean });
  const [a, setA] = useState(true);
  const [b, setB] = useState(false);
  const [rows, setRows] = useState([true, false, true]);
  const all = rows.every(Boolean);
  const some = rows.some(Boolean);
  return (
    <Specimen
      knobs={
        <StateKnobBar value={knobs} onChange={setKnobs}>
          <Checkbox
            label="Indeterminate"
            checked={knobs.indeterminate}
            onChange={(indeterminate) => setKnobs({ indeterminate })}
          />
        </StateKnobBar>
      }
    >
      <div className="lab-stack" data-specimen="checkbox">
        <Checkbox
          label="Include fixed fees"
          checked={a}
          indeterminate={knobs.indeterminate}
          onChange={setA}
          disabled={knobs.disabled}
          dirty={knobs.dirty}
          invalid={knobs.invalid}
        />
        <Checkbox
          label="Show estimates"
          checked={b}
          onChange={setB}
          disabled={knobs.disabled}
          dirty={knobs.dirty}
          invalid={knobs.invalid}
        />
        <div className="lab-group">
          <Checkbox
            label="All pools"
            checked={all}
            indeterminate={some && !all}
            onChange={(on) => setRows(rows.map(() => on))}
            disabled={knobs.disabled}
          />
          {["n-uf Burst", "n-uf Fleet", "n-uf Edge"].map((name, i) => (
            <Checkbox
              key={name}
              label={name}
              checked={rows[i] ?? false}
              onChange={(on) => setRows(rows.map((v, j) => (j === i ? on : v)))}
              disabled={knobs.disabled}
            />
          ))}
        </div>
      </div>
    </Specimen>
  );
}

type Period = "day" | "week" | "month" | "quarter" | "year";

const RANGES: readonly SegmentedOption[] = [
  { value: "7", label: "7d", "aria-label": "Last 7 days", optionProps: { "data-range": 7 } },
  { value: "30", label: "30d", "aria-label": "Last 30 days", optionProps: { "data-range": 30 } },
  { value: "90", label: "90d", "aria-label": "Last 90 days", optionProps: { "data-range": 90 } },
];

export function SegmentedSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("segmented", { disableWeek: false } as StateKnobs & { disableWeek: boolean });
  const [period, setPeriod] = useState<Period>("month");
  const [view, setView] = useState("table");
  const [range, setRange] = useState("30");
  return (
    <Specimen
      knobs={
        <StateKnobBar value={knobs} onChange={setKnobs} size>
          <Checkbox
            label="Disable Week"
            checked={knobs.disableWeek}
            onChange={(disableWeek) => setKnobs({ disableWeek })}
          />
        </StateKnobBar>
      }
    >
      <div className="lab-stack" data-specimen="segmented">
        <div className="lab-row">
          <Segmented<Period>
            aria-label="Period"
            value={period}
            onChange={setPeriod}
            size={knobs.size}
            disabled={knobs.disabled}
            dirty={knobs.dirty}
            invalid={knobs.invalid}
            options={[
              { value: "day", label: "Day" },
              { value: "week", label: "Week", disabled: knobs.disableWeek },
              { value: "month", label: "Month" },
              { value: "quarter", label: "Quarter" },
              { value: "year", label: "Year" },
            ]}
          />
          <span className="lab-sibling" data-sibling="">
            Sibling
          </span>
        </div>
        <div className="lab-row">
          <Segmented
            aria-label="View"
            value={view}
            onChange={setView}
            size={knobs.size}
            disabled={knobs.disabled}
            options={[
              { value: "table", label: "Table" },
              { value: "chart", label: "Chart" },
            ]}
          />
          <Readout label="Value">{period}</Readout>
        </div>
        <div className="lab-row">
          <Segmented
            aria-label="Range"
            value={range}
            onChange={setRange}
            size={knobs.size}
            disabled={knobs.disabled}
            options={RANGES}
          />
          <span className="lab-muted">Short labels with full names, and data- hooks on each option.</span>
        </div>
      </div>
    </Specimen>
  );
}

const POOL_OPTIONS: readonly SelectOption[] = [
  { value: "burst", label: "n-uf Burst", note: "Check runs" },
  { value: "fleet", label: "n-uf Fleet", note: "2cpu" },
  { value: "edge", label: "n-uf Edge", note: "Workers" },
  { value: "local", label: "Local" },
  { value: "legacy", label: "Legacy pool", note: "retired", disabled: true },
  { value: "ice", label: "Ice" },
];

const MANY: readonly SelectOption[] = Array.from({ length: 60 }, (_, i) => ({
  value: `p${i + 1}`,
  label: `Project ${String(i + 1).padStart(2, "0")}${i % 7 === 0 ? " (archived)" : ""}`,
  disabled: i % 13 === 12,
}));

export function SelectSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("select", { stableWidth: true, right: false } as StateKnobs & {
    stableWidth: boolean;
    right: boolean;
  });
  const [pool, setPool] = useState("ice");
  const [project, setProject] = useState("");
  return (
    <Specimen
      knobs={
        <StateKnobBar value={knobs} onChange={setKnobs} size>
          <Checkbox
            label="Stable width"
            checked={knobs.stableWidth}
            onChange={(stableWidth) => setKnobs({ stableWidth })}
          />
          <Checkbox label="Align right" checked={knobs.right} onChange={(right) => setKnobs({ right })} />
        </StateKnobBar>
      }
    >
      <div className="lab-stack" data-specimen="select">
        <div className="lab-row">
          <Select
            aria-label="Pool"
            value={pool}
            options={POOL_OPTIONS}
            onChange={setPool}
            size={knobs.size}
            stableWidth={knobs.stableWidth}
            align={knobs.right ? "right" : "left"}
            disabled={knobs.disabled}
            dirty={knobs.dirty}
            invalid={knobs.invalid}
          />
          <span className="lab-sibling" data-sibling="">
            Sibling
          </span>
        </div>
        <div className="lab-row">
          <Select
            aria-label="Project"
            placeholder="Any project"
            value={project}
            options={MANY}
            onChange={setProject}
            size={knobs.size}
            disabled={knobs.disabled}
          />
          <span className="lab-muted">60 options: typeahead, no width reserve by default.</span>
        </div>
      </div>
    </Specimen>
  );
}

/** What `onDraftChange` last said, with how often it spoke and how often the form around the field was submitted. */
function useDraftLog(value: string): {
  draft: PickerDraftState;
  onDraftChange: (draft: PickerDraftState) => void;
  readouts: ReactElement;
  onSubmit: (event: { preventDefault(): void }) => void;
} {
  const [log, setLog] = useState({ draft: { text: value, valid: true, dirty: false } as PickerDraftState, calls: 0 });
  const [submits, setSubmits] = useState(0);
  const { draft, calls } = log;
  const shown = (text: string): string => (text === "" ? "(empty)" : text);
  return {
    draft,
    onDraftChange: (next) => setLog((was) => ({ draft: next, calls: was.calls + 1 })),
    onSubmit: (event) => {
      event.preventDefault();
      setSubmits((n) => n + 1);
    },
    readouts: (
      <div
        className="lab-draft"
        data-draft={JSON.stringify(draft)}
        data-draft-calls={calls}
        data-submits={submits}
        data-value={value}
      >
        <Readout label="Value">{shown(value)}</Readout>
        <Readout label="Draft">{shown(draft.text)}</Readout>
        <Readout label="State">
          {draft.dirty ? "dirty" : "clean"}, {draft.valid ? "valid" : "invalid"}
        </Readout>
        <Readout label="Submitted">{submits}×</Readout>
      </div>
    ),
  };
}

const DRAFT_NOTE =
  "Type part of a date: the border turns red while it could not be committed, and Submit waits. Enter commits or reverts a changed field first; pressed again, it submits the form.";

export function DateInputSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("date-input", { readOnly: false, allowClear: true } as StateKnobs & {
    readOnly: boolean;
    allowClear: boolean;
  });
  const [value, setValue] = useState("2026-12-21");
  const log = useDraftLog(value);
  return (
    <Specimen
      knobs={
        <StateKnobBar value={knobs} onChange={setKnobs} size>
          <Checkbox label="Read only" checked={knobs.readOnly} onChange={(readOnly) => setKnobs({ readOnly })} />
          <Checkbox
            label="Allow clear"
            checked={knobs.allowClear}
            onChange={(allowClear) => setKnobs({ allowClear })}
          />
        </StateKnobBar>
      }
    >
      <div className="lab-stack" data-specimen="date-input">
        <form className="lab-row" onSubmit={log.onSubmit} aria-label="Billing day">
          <DateInput
            aria-label="Billing day"
            value={value}
            onChange={setValue}
            onDraftChange={log.onDraftChange}
            today={TODAY}
            size={knobs.size}
            disabled={knobs.disabled}
            readOnly={knobs.readOnly}
            allowClear={knobs.allowClear}
            dirty={knobs.dirty}
            invalid={knobs.invalid}
          />
          <button type="submit" className="lu-btn" disabled={!log.draft.valid}>
            Submit
          </button>
          <span className="lab-sibling" data-sibling="">
            Sibling
          </span>
        </form>
        {log.readouts}
        <p className="lab-note">{DRAFT_NOTE}</p>
      </div>
    </Specimen>
  );
}

export function MonthInputSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("month-input", { allowClear: true } as StateKnobs & { allowClear: boolean });
  const [value, setValue] = useState("2026-12");
  const log = useDraftLog(value);
  return (
    <Specimen
      knobs={
        <StateKnobBar value={knobs} onChange={setKnobs} size>
          <Checkbox
            label="Allow clear"
            checked={knobs.allowClear}
            onChange={(allowClear) => setKnobs({ allowClear })}
          />
        </StateKnobBar>
      }
    >
      <div className="lab-stack" data-specimen="month-input">
        <form className="lab-row" onSubmit={log.onSubmit} aria-label="Statement month">
          <MonthInput
            aria-label="Statement month"
            value={value}
            onChange={setValue}
            onDraftChange={log.onDraftChange}
            currentMonth={TODAY.slice(0, 7)}
            size={knobs.size}
            disabled={knobs.disabled}
            allowClear={knobs.allowClear}
            dirty={knobs.dirty}
            invalid={knobs.invalid}
          />
          <button type="submit" className="lu-btn" disabled={!log.draft.valid}>
            Submit
          </button>
          <span className="lab-sibling" data-sibling="">
            Sibling
          </span>
        </form>
        {log.readouts}
        <p className="lab-note">{DRAFT_NOTE}</p>
      </div>
    </Specimen>
  );
}

export function LookMenuSpecimen(): ReactElement {
  const page = useLook(lookStore);
  const [look, setLook] = useState<LookId>("s2-ice");
  const [theme, setTheme] = useState<ThemeId>("dark");
  const [dense, setDense] = useState(true);
  return (
    <Specimen>
      <div className="lab-demo-grid" data-specimen="look-menu">
        <div className="lab-demo">
          <span className="lu-lbl">Bound to the page's store</span>
          <div className="lab-row">
            <LookMenu store={lookStore} align="left" />
            <Readout label="Page">
              {page.look} · {page.theme}
            </Readout>
          </div>
        </div>
        <div className="lab-demo">
          <span className="lu-lbl">Controlled, in a scope</span>
          <Scope look={look} theme={theme} profile={page.profile} className="lab-scope-demo">
            <LookMenu look={look} theme={theme} setLook={setLook} setTheme={setTheme} align="left" />
            <Readout label="Scope">
              {look} · {theme}
            </Readout>
          </Scope>
        </div>
        <div className="lab-demo">
          <span className="lu-lbl">Icon trigger and footer</span>
          <div className="lab-row">
            <LookMenu
              store={lookStore}
              align="left"
              trigger="icon"
              title="Look and theme"
              footer={
                <div className="lab-look-footer">
                  <Checkbox label="Dense rows" checked={dense} onChange={setDense} />
                  <a className="lab-look-link" href="/library/foundations/look-profiles">
                    Look profiles
                  </a>
                </div>
              }
            />
            <span className="lab-sibling" data-sibling="">
              Sibling
            </span>
          </div>
        </div>
      </div>
    </Specimen>
  );
}
