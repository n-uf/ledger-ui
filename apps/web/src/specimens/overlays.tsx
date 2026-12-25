// Popover, modal and drawer: how they nest, where the focus goes, a dialog that is busy, and a drawer that changes from a
// column into an overlay with its fields as they were.

import {
  Checkbox,
  CopyButton,
  DateInput,
  Drawer,
  type DrawerMode,
  type DrawerSide,
  Modal,
  type ModalSize,
  Popover,
  type PopupAlign,
  type PopupSide,
  Segmented,
  type SegmentedOption,
  Select,
  type SelectOption,
  Tooltip,
} from "@n-uf/ledger-ui/controls";
import { type ThemeId, useLook } from "@n-uf/ledger-ui/foundations";
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import { lookStore, useKnobs } from "../lab.ts";
import { Readout, Scope, Specimen } from "../ui.tsx";

const REGIONS: readonly SelectOption[] = [
  { value: "eu", label: "Europe" },
  { value: "us", label: "United States" },
  { value: "ap", label: "Asia Pacific" },
];

/** A labelled Segmented in the knob bar. */
function Knob<T extends string>(props: {
  id: string;
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
}): ReactElement {
  return (
    <span className="lab-knob">
      <span className="lu-lbl" id={props.id}>
        {props.label}
      </span>
      <Segmented<T>
        aria-labelledby={props.id}
        size="sm"
        value={props.value}
        options={props.options}
        onChange={props.onChange}
      />
    </span>
  );
}

/** The head of a dialog or drawer: its title, and a button that closes it. */
function PanelHead(props: { id: string; title: string; onClose: () => void; disabled?: boolean }): ReactElement {
  return (
    <header className="lab-ov-head">
      <h2 id={props.id}>{props.title}</h2>
      <button
        type="button"
        className="lu-btn lab-ov-x"
        data-variant="ghost"
        aria-label="Close"
        disabled={props.disabled}
        onClick={props.onClose}
      >
        <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
          <path d="M2 2 8 8M8 2 2 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </header>
  );
}

// ---------- popover ----------

const DAYS: readonly number[] = [42, 58, 51, 77, 64, 30, 22, 69, 88, 73, 95, 81, 36, 28];

/** One popover for the whole chart: a press on another day moves it there, with its content and the focus. */
function DayChart(): ReactElement {
  const bars = useRef<HTMLDivElement | null>(null);
  const [day, setDay] = useState<number | null>(null);
  // Kept for the exit, so the popover fades out with what it said.
  const [shown, setShown] = useState(0);
  const barOf = (index: number): HTMLElement | null =>
    bars.current?.querySelector<HTMLElement>(`[data-day="${index}"]`) ?? null;
  return (
    <>
      <div ref={bars} className="lab-ov-bars">
        {DAYS.map((value, i) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: the days are fixed
            key={i}
            type="button"
            className="lab-ov-bar"
            data-day={i}
            data-on={day === i ? "" : undefined}
            aria-label={`Dec ${i + 8}, $${value}`}
            aria-expanded={day === i}
            onClick={() => {
              setDay(day === i ? null : i);
              setShown(i);
            }}
          >
            <span style={{ height: `${value}%` }} />
          </button>
        ))}
      </div>
      <Popover
        open={day !== null}
        onClose={() => setDay(null)}
        getAnchorElement={() => barOf(shown)}
        outsideIgnore={(target) => bars.current?.contains(target) === true}
        align="center"
        preferSide="top"
        focusKey={shown}
        aria-label={`Dec ${shown + 8}`}
        className="lab-ov-day"
      >
        <strong>Dec {shown + 8}</strong>
        <span className="lu-num" data-testid="popover-day">
          ${DAYS[shown]}.00
        </span>
        <button type="button" className="lu-btn" onClick={() => setDay(null)}>
          Open the day
        </button>
      </Popover>
    </>
  );
}

/** A popover from a button that scrolls with its list: once the button is out of sight, the popover goes. */
function LostAnchor(): ReactElement {
  const anchor = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scroller needs the keyboard
    <section className="lab-ov-scroll" data-testid="popover-scroller" tabIndex={0} aria-label="Pools">
      <p className="lab-menu-text">Open the popover, then scroll this list.</p>
      <button ref={anchor} type="button" className="lu-btn" data-testid="popover-lost" onClick={() => setOpen(!open)}>
        n-uf Burst
      </button>
      {["n-uf Fleet", "n-uf Edge", "Local runs", "Docs preview", "Nightly backup", "Image builds"].map((name) => (
        <span key={name} className="lab-ov-line">
          {name}
        </span>
      ))}
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchor} aria-label="n-uf Burst">
        <span data-testid="popover-lost-popup">61% of the month so far.</span>
      </Popover>
    </section>
  );
}

export function PopoverSpecimen(): ReactElement {
  const { theme, look, profile } = useLook(lookStore);
  const other: ThemeId = theme === "dark" ? "light" : "dark";
  const [knobs, setKnobs] = useKnobs("popover", {
    align: "left" as PopupAlign,
    side: "bottom" as PopupSide,
    trap: false,
  });
  const main = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [region, setRegion] = useState("eu");
  const scoped = useRef<HTMLButtonElement | null>(null);
  const [scopedOpen, setScopedOpen] = useState(false);
  return (
    <Specimen
      knobs={
        <>
          <Knob<PopupAlign>
            id="popover-align"
            label="Align"
            value={knobs.align}
            options={[
              { value: "left", label: "Left" },
              { value: "center", label: "Center" },
              { value: "right", label: "Right" },
            ]}
            onChange={(align) => setKnobs({ align })}
          />
          <Knob<PopupSide>
            id="popover-side"
            label="Side"
            value={knobs.side}
            options={[
              { value: "bottom", label: "Bottom" },
              { value: "top", label: "Top" },
            ]}
            onChange={(side) => setKnobs({ side })}
          />
          <Checkbox label="Trap focus" checked={knobs.trap} onChange={(trap) => setKnobs({ trap })} />
        </>
      }
    >
      <div className="lab-demo-grid lab-tip-grid" data-specimen="popover">
        <div className="lab-demo">
          <span className="lu-lbl">Settings</span>
          <div className="lab-row">
            <button
              ref={main}
              type="button"
              className="lu-btn"
              aria-haspopup="dialog"
              aria-expanded={open}
              data-testid="popover-main"
              onClick={() => setOpen(!open)}
            >
              Raise the cap
            </button>
            <span className="lab-sibling" data-sibling="">
              Sibling
            </span>
          </div>
          <Popover
            open={open}
            onClose={() => setOpen(false)}
            anchorRef={main}
            align={knobs.align}
            preferSide={knobs.side}
            trapFocus={knobs.trap}
            minWidth={240}
            aria-labelledby="popover-main-title"
          >
            <div className="lab-ov-form" data-testid="popover-main-popup">
              <strong id="popover-main-title">Cap for next month</strong>
              <p className="lab-menu-text">Applies from the first. Runs already queued keep the old cap.</p>
              <Select aria-label="Region" value={region} options={REGIONS} onChange={setRegion} />
              <div className="lab-row">
                <button type="button" className="lu-btn" data-variant="solid" onClick={() => setOpen(false)}>
                  Raise
                </button>
                <button type="button" className="lu-btn" onClick={() => setOpen(false)}>
                  Cancel
                </button>
              </div>
            </div>
          </Popover>
          <p className="lab-note">Focus moves in, and back to the button when it closes.</p>
        </div>

        <div className="lab-demo">
          <span className="lu-lbl">One for a whole chart</span>
          <DayChart />
          <p className="lab-note">Press another day: it moves there without closing.</p>
        </div>

        <div className="lab-demo">
          <span className="lu-lbl">A lost anchor</span>
          <LostAnchor />
        </div>

        <div className="lab-demo">
          <span className="lu-lbl">Scope mirroring</span>
          <Scope look={look} theme={other} profile={profile} className="lab-scope-demo">
            <button
              ref={scoped}
              type="button"
              className="lu-btn"
              data-testid="popover-scoped"
              onClick={() => setScopedOpen(!scopedOpen)}
            >
              {other === "dark" ? "Dim" : "Light"} popover
            </button>
          </Scope>
          <Popover open={scopedOpen} onClose={() => setScopedOpen(false)} anchorRef={scoped} aria-label="Scoped">
            <span data-testid="popover-scoped-popup">It wears the look of its anchor.</span>
          </Popover>
        </div>
      </div>
    </Specimen>
  );
}

// ---------- modal ----------

const SIZES: readonly SegmentedOption<ModalSize>[] = [
  { value: "sm", label: "Small", "aria-label": "Small, 360px" },
  { value: "md", label: "Medium", "aria-label": "Medium, 480px" },
  { value: "lg", label: "Large", "aria-label": "Large, 640px" },
  { value: "xl", label: "Extra", "aria-label": "Extra large, 880px" },
  { value: "full", label: "Full", "aria-label": "Full window" },
];

const RUN_MS = 1600;

/** Confirm, run, done: `focusKey` moves the focus as each step takes the button before it away. */
function RunModal(props: { open: boolean; onClose: () => void }): ReactElement {
  const { open, onClose } = props;
  const [step, setStep] = useState<"ask" | "running" | "done">("ask");
  const next = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (step !== "running") return;
    const timer = setTimeout(() => setStep("done"), RUN_MS);
    return () => clearTimeout(timer);
  }, [step]);
  useEffect(() => {
    if (open) setStep("ask");
  }, [open]);
  const busy = step === "running";
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      busy={busy}
      initialFocusRef={next}
      focusKey={step}
      aria-labelledby="run-title"
    >
      <PanelHead id="run-title" title="Pause the sweep" onClose={onClose} disabled={busy} />
      <div className="lab-ov-body" data-testid="modal-run-body" data-step={step}>
        <p>
          {step === "ask"
            ? "Twelve workers stop after the file they are on."
            : busy
              ? "Pausing. Escape and the backdrop wait until this is done."
              : "Paused. Twelve files are left for the next run."}
        </p>
        <footer className="lab-ov-foot">
          <CopyButton text="nuf sweep pause" label="Copy as command" />
          {step === "done" ? (
            <button ref={next} type="button" className="lu-btn" data-variant="solid" onClick={onClose}>
              Done
            </button>
          ) : (
            <button
              ref={next}
              type="button"
              className="lu-btn"
              data-variant="solid"
              disabled={busy}
              onClick={() => setStep("running")}
            >
              Pause
            </button>
          )}
        </footer>
      </div>
    </Modal>
  );
}

export function ModalSpecimen(): ReactElement {
  const { theme, look, profile } = useLook(lookStore);
  const other: ThemeId = theme === "dark" ? "light" : "dark";
  const [knobs, setKnobs] = useKnobs("modal", { size: "md" as ModalSize, backdrop: true, escape: true });
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [run, setRun] = useState(false);
  const [long, setLong] = useState(false);
  const [scoped, setScoped] = useState(false);
  const [region, setRegion] = useState("eu");
  const [from, setFrom] = useState("2026-12-01");
  const anchor = useRef<HTMLButtonElement | null>(null);
  return (
    <Specimen
      knobs={
        <>
          <Knob<ModalSize>
            id="modal-size"
            label="Size"
            value={knobs.size}
            options={SIZES}
            onChange={(size) => setKnobs({ size })}
          />
          <Checkbox label="Backdrop closes" checked={knobs.backdrop} onChange={(backdrop) => setKnobs({ backdrop })} />
          <Checkbox label="Escape closes" checked={knobs.escape} onChange={(on) => setKnobs({ escape: on })} />
        </>
      }
    >
      <div className="lab-demo-grid lab-tip-grid" data-specimen="modal">
        <div className="lab-demo">
          <span className="lu-lbl">Everything inside</span>
          <button type="button" className="lu-btn" data-testid="modal-main" onClick={() => setOpen(true)}>
            Export the ledger
          </button>
          <p className="lab-note">Escape takes one layer at a time: tooltip, list, popover, dialog.</p>
        </div>
        <div className="lab-demo">
          <span className="lu-lbl">Busy</span>
          <button type="button" className="lu-btn" data-testid="modal-run" onClick={() => setRun(true)}>
            Pause the sweep
          </button>
          <p className="lab-note">While it runs, neither Escape nor the backdrop closes it.</p>
        </div>
        <div className="lab-demo">
          <span className="lu-lbl">Longer than the window</span>
          <button type="button" className="lu-btn" data-testid="modal-long" onClick={() => setLong(true)}>
            Read the terms
          </button>
          <p className="lab-note">The dialog scrolls, and the page behind it does not.</p>
        </div>
        <div className="lab-demo">
          <span className="lu-lbl">Scope mirroring</span>
          <Scope look={look} theme={other} profile={profile} className="lab-scope-demo">
            <button type="button" className="lu-btn" data-testid="modal-scoped" onClick={() => setScoped(true)}>
              {other === "dark" ? "Dim" : "Light"} dialog
            </button>
          </Scope>
        </div>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size={knobs.size}
        closeOnBackdrop={knobs.backdrop}
        closeOnEscape={knobs.escape}
        aria-labelledby="modal-title"
      >
        <PanelHead id="modal-title" title="Export the ledger" onClose={() => setOpen(false)} />
        <div className="lab-ov-body" data-testid="modal-body">
          <p>One line per day and pool, with estimates marked.</p>
          <div className="lab-row">
            <Select aria-label="Region" value={region} options={REGIONS} onChange={setRegion} />
            <DateInput aria-label="From" value={from} onChange={setFrom} />
          </div>
          <div className="lab-row">
            <button
              ref={anchor}
              type="button"
              className="lu-btn"
              data-testid="modal-popover"
              onClick={() => setMore(!more)}
            >
              More options
            </button>
            <Tooltip content="Amounts before tax.">
              <button type="button" className="lu-btn" data-testid="modal-tip">
                Net
              </button>
            </Tooltip>
          </div>
          <Popover open={more} onClose={() => setMore(false)} anchorRef={anchor} aria-label="More options">
            <div className="lab-ov-form" data-testid="modal-popover-popup">
              <Select aria-label="Split by" value={region} options={REGIONS} onChange={setRegion} />
              <Tooltip content="Adds a line per day without runs.">
                <button type="button" className="lu-btn" data-testid="modal-popover-tip">
                  Fill gaps
                </button>
              </Tooltip>
            </div>
          </Popover>
          <footer className="lab-ov-foot">
            <button type="button" className="lu-btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="button" className="lu-btn" data-variant="solid" onClick={() => setOpen(false)}>
              Export
            </button>
          </footer>
        </div>
      </Modal>
      <RunModal open={run} onClose={() => setRun(false)} />
      <Modal open={long} onClose={() => setLong(false)} aria-labelledby="long-title">
        <PanelHead id="long-title" title="Terms" onClose={() => setLong(false)} />
        <div className="lab-ov-body" data-testid="modal-long-body">
          {Array.from({ length: 24 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed text
            <p key={i}>
              {i + 1}. An estimate settles within two days. Until then its figure is underlined with dots, and a later
              reading may change it.
            </p>
          ))}
        </div>
      </Modal>
      <Modal open={scoped} onClose={() => setScoped(false)} size="sm" aria-labelledby="scoped-title">
        <PanelHead id="scoped-title" title="The look of its button" onClose={() => setScoped(false)} />
        <div className="lab-ov-body" data-testid="modal-scoped-body">
          <p>It is mounted in the body and still wears the scope it opened from.</p>
        </div>
      </Modal>
    </Specimen>
  );
}

// ---------- drawer ----------

interface Pool {
  readonly id: string;
  readonly name: string;
  readonly spend: string;
}

const POOLS: readonly Pool[] = [
  { id: "burst", name: "n-uf Burst", spend: "$1,482.20" },
  { id: "fleet", name: "n-uf Fleet", spend: "$710.40" },
  { id: "edge", name: "n-uf Edge", spend: "$186.05" },
  { id: "local", name: "Local runs", spend: "$0.00" },
];

const FACTS: readonly (readonly [name: string, value: string])[] = [
  ["Region", "Europe"],
  ["Workers", "12 of 16"],
  ["Queue", "3 waiting"],
  ["Alerts", "at 90%"],
];
/** More than any window shows at once, so there is a scroll position to keep. */
const RUNS: readonly (readonly [name: string, value: string])[] = Array.from({ length: 40 }, (_, i) => [
  `${["Type checks", "Browser suite", "Unit tests"][i % 3]} #${418 - i}`,
  `${(i % 5) + 1}m ${String((i * 7) % 60).padStart(2, "0")}s`,
]);

/** The fields of one pool. They count how often they mounted: changing the mode must not. */
function PoolFields({ pool, onMount }: { pool: Pool; onMount: () => void }): ReactElement {
  const [note, setNote] = useState("");
  const mounted = useRef(onMount);
  useEffect(() => mounted.current(), []);
  return (
    <>
      <label className="lab-ov-field">
        <span className="lu-lbl">Note</span>
        <input
          type="text"
          className="lab-ov-input"
          data-testid="drawer-note"
          value={note}
          placeholder="Unsaved until you save it"
          onChange={(event) => setNote(event.currentTarget.value)}
        />
      </label>
      {[["This month", pool.spend] as const, ...FACTS, ...RUNS].map(([name, value]) => (
        <div key={name} className="lab-ov-fact">
          <span className="lab-muted">{name}</span>
          <span className="lu-mono">{value}</span>
        </div>
      ))}
    </>
  );
}

function DrawerStage(props: {
  mode: DrawerMode;
  side: DrawerSide;
  modal: boolean;
  children?: ReactNode;
}): ReactElement {
  const { mode, side, modal } = props;
  const [open, setOpen] = useState(false);
  const [pool, setPool] = useState<Pool>(POOLS[0]!);
  const [mounts, setMounts] = useState(0);
  const rows = useRef<HTMLTableSectionElement | null>(null);
  const drawer = (
    <Drawer
      open={open}
      onClose={() => setOpen(false)}
      mode={mode}
      portal={false}
      modal={mode === "overlay" && modal}
      side={side}
      outsideIgnore={(target) => rows.current?.contains(target) === true}
      aria-labelledby="drawer-title"
      className="lab-ov-drawer"
    >
      <PanelHead id="drawer-title" title={pool.name} onClose={() => setOpen(false)} />
      <div className="lab-ov-body lab-ov-scrolls" data-testid="drawer-body">
        <PoolFields pool={pool} onMount={() => setMounts((n) => n + 1)} />
      </div>
    </Drawer>
  );
  return (
    <>
      <div className="lab-ov-split" data-testid="drawer-split">
        {side === "left" ? drawer : null}
        <div className="lab-ov-main">
          <table className="lab-tip-rows lab-ov-pools">
            <thead>
              <tr>
                <th scope="col">Pool</th>
                <th scope="col">Spend</th>
              </tr>
            </thead>
            <tbody ref={rows}>
              {POOLS.map((item) => (
                <tr key={item.id} data-on={open && item.id === pool.id ? "" : undefined}>
                  <td>
                    <button
                      type="button"
                      className="lab-ov-link"
                      data-testid={`drawer-open-${item.id}`}
                      aria-expanded={open && item.id === pool.id}
                      onClick={() => {
                        setPool(item);
                        setOpen(!(open && item.id === pool.id));
                      }}
                    >
                      {item.name}
                    </button>
                  </td>
                  <td className="lu-num">{item.spend}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {side === "right" ? drawer : null}
      </div>
      <Readout label="Fields mounted">
        <span data-testid="drawer-mounts">{mounts}</span>
      </Readout>
    </>
  );
}

export function DrawerSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("drawer", {
    mode: "inline" as DrawerMode,
    side: "right" as DrawerSide,
    modal: true,
  });
  const [open, setOpen] = useState(false);
  return (
    <Specimen
      knobs={
        <>
          <Knob<DrawerMode>
            id="drawer-mode"
            label="Mode"
            value={knobs.mode}
            options={[
              { value: "inline", label: "Inline" },
              { value: "overlay", label: "Overlay" },
            ]}
            onChange={(mode) => setKnobs({ mode })}
          />
          <Knob<DrawerSide>
            id="drawer-side"
            label="Side"
            value={knobs.side}
            options={[
              { value: "left", label: "Left" },
              { value: "right", label: "Right" },
            ]}
            onChange={(side) => setKnobs({ side })}
          />
          <Checkbox label="Modal overlay" checked={knobs.modal} onChange={(modal) => setKnobs({ modal })} />
        </>
      }
    >
      <div className="lab-stack lab-dt-stack" data-specimen="drawer">
        <span className="lu-lbl">A column that can turn into an overlay</span>
        <DrawerStage key={knobs.side} mode={knobs.mode} side={knobs.side} modal={knobs.modal} />
        <p className="lab-note">
          Open a pool, type a note, then change the mode: the note, the scroll and the focus stay. Inline, or without a
          scrim, the rows stay live and fill the same drawer.
        </p>
        <span className="lu-lbl">Over the page</span>
        <div className="lab-row">
          <button type="button" className="lu-btn" data-testid="drawer-page" onClick={() => setOpen(true)}>
            Review the draft
          </button>
        </div>
      </div>
      <Drawer open={open} onClose={() => setOpen(false)} side={knobs.side} aria-labelledby="review-title">
        <PanelHead id="review-title" title="3 changes to save" onClose={() => setOpen(false)} />
        <div className="lab-ov-body lab-ov-scrolls" data-testid="drawer-page-body">
          {["Cap of n-uf Burst", "Region of n-uf Edge", "Alert at 90%"].map((change) => (
            <div key={change} className="lab-ov-fact">
              <span>{change}</span>
              <span className="lu-chip" data-tone="blue">
                Changed
              </span>
            </div>
          ))}
          <footer className="lab-ov-foot">
            <button type="button" className="lu-btn" onClick={() => setOpen(false)}>
              Discard
            </button>
            <button type="button" className="lu-btn" data-variant="solid" onClick={() => setOpen(false)}>
              Save
            </button>
          </footer>
        </div>
      </Drawer>
    </Specimen>
  );
}
