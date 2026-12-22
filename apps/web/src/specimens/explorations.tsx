import { Checkbox, DateInput, LookMenu, MonthInput, Segmented, Select } from "@n-uf/ledger-ui/controls";
import {
  LOOK_IDS,
  type LookId,
  useLook,
  VENDOR_MARK_IDS,
  VENDOR_SVG_PATHS,
  type VendorMarkId,
} from "@n-uf/ledger-ui/foundations";
import { type ReactElement, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { contrast, parseColor, type Rgba, resolveTokens } from "../contrast.ts";
import { lookStore } from "../lab.ts";
import { Readout, Scope, Specimen } from "../ui.tsx";
import { LOOK_LABEL, Mark } from "./foundations.tsx";

const PAIRS = {
  unified: { red: "#f39a95", bg: "#48282a", label: "Unified (kit)" },
  earlier: { red: "#f08f8a", bg: "#472b2d", label: "Earlier Spendboard" },
} as const;

function DarkRedRow(props: { look: LookId }): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const { profile } = useLook(lookStore);
  const [panel, setPanel] = useState<Rgba | null>(null);
  useLayoutEffect(() => {
    const scope = ref.current?.querySelector("[data-ledger-scope]");
    if (scope) setPanel(resolveTokens(scope, ["--panel"])["--panel"] ?? null);
  }, []);
  return (
    <div ref={ref} className="lab-red-row" data-red-look={props.look}>
      <Scope look={props.look} theme="dark" profile={profile} className="lab-red-scope">
        <span className="lab-red-look">{LOOK_LABEL[props.look]}</span>
        {(Object.keys(PAIRS) as (keyof typeof PAIRS)[]).map((key) => {
          const pair = PAIRS[key];
          const red = parseColor(hexToRgb(pair.red))!;
          const bg = parseColor(hexToRgb(pair.bg))!;
          return (
            <span key={key} className="lab-red-cell" data-pair={key}>
              <span className="lu-chip" style={{ background: pair.bg, color: pair.red, borderColor: "transparent" }}>
                Over budget
              </span>
              <span className="lab-red-figs lu-mono">
                <span>{contrast(red, bg).toFixed(2)} chip</span>
                <span>{panel ? contrast(red, panel).toFixed(2) : "…"} panel</span>
              </span>
            </span>
          );
        })}
      </Scope>
    </div>
  );
}

function hexToRgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

export function DarkRedContrast(): ReactElement {
  return (
    <Specimen>
      <div className="lab-red-head lu-lbl">
        <span>Dark look</span>
        <span>{PAIRS.unified.label}</span>
        <span>{PAIRS.earlier.label}</span>
      </div>
      <div className="lab-stack">
        {LOOK_IDS.map((look) => (
          <DarkRedRow key={look} look={look} />
        ))}
      </div>
      <p className="lab-note">
        The kit ships the unified pair in every dark look and both profiles: 6.12:1 on its chip.
      </p>
    </Specimen>
  );
}

/** Spendboard's own paths, for this comparison only (it has no local mark: a monogram stands in). */
const SPENDBOARD_PATHS: Readonly<Record<VendorMarkId, string | null>> = {
  github: VENDOR_SVG_PATHS.github,
  blacksmith: "M1 7.5 7 5h15v3.5c0 1.8-1.4 3.2-3.2 3.4L16 12.2V16h3.5v3H4.5v-3H8v-4.2C4.2 11.6 1.7 10 1 7.5Z",
  boat: "M12 2.5 20.5 15H12V2.5ZM10 6 4.5 15H10V6ZM2 16.8h20l-2.8 4H4.8l-2.8-4Z",
  local: null,
};

export function VendorMarkSilhouettes(): ReactElement {
  return (
    <Specimen>
      <div className="lab-sil">
        <span className="lu-lbl">Mark</span>
        <span className="lu-lbl">nuf-ui (kit)</span>
        <span className="lu-lbl">Spendboard</span>
        {VENDOR_MARK_IDS.map((id) => (
          <div key={id} className="lab-sil-row" data-mark={id}>
            <span className="lu-mono">{id}</span>
            <span className="lab-sil-set">
              {[14, 16, 24, 48].map((size) => (
                <Mark key={size} d={VENDOR_SVG_PATHS[id]} size={size} label={`kit ${id} ${size}px`} />
              ))}
            </span>
            <span className="lab-sil-set">
              {[14, 16, 24, 48].map((size) => (
                <Mark
                  key={size}
                  d={SPENDBOARD_PATHS[id]}
                  size={size}
                  label={`spendboard ${id} ${size}px`}
                  fallback="L"
                />
              ))}
            </span>
          </div>
        ))}
      </div>
    </Specimen>
  );
}

const STATUS = [
  { value: "any", label: "Any status" },
  { value: "running", label: "Running" },
  { value: "failed", label: "Failed", note: "3" },
  { value: "queued", label: "Queued" },
];

const PROJECT = [
  { value: "all", label: "All projects" },
  { value: "spendboard", label: "Spendboard" },
  { value: "nuf-ui", label: "nuf-ui" },
  { value: "hypr-tiling", label: "hypr-tiling" },
];

/** The page's enter transition (--lu-dur-med, 180ms at most) plus a frame or two. */
const SETTLE_MS = 220;

/**
 * The largest change of any tracked box since the first measurement, in px. `settled` turns true once that first
 * measurement is taken (the page shows it as `data-settled`), so a check knows when moves start to count.
 */
function useShiftMeter(
  root: RefObject<HTMLElement | null>,
  epoch: string,
): { max: number; settled: boolean; reset: () => void } {
  const base = useRef<Map<Element, DOMRect>>(new Map());
  // The page slides in over --lu-dur-med; take the first measurement after that.
  const settleAt = useRef(0);
  const [max, setMax] = useState(0);
  const [settled, setSettled] = useState(false);
  const measure = useCallback(() => {
    const el = root.current;
    if (!el || performance.now() < settleAt.current) return;
    let worst = 0;
    for (const node of el.querySelectorAll("[data-track]")) {
      const rect = node.getBoundingClientRect();
      const prev = base.current.get(node);
      if (!prev) {
        base.current.set(node, rect);
        continue;
      }
      worst = Math.max(
        worst,
        Math.abs(rect.x - prev.x),
        Math.abs(rect.y - prev.y),
        Math.abs(rect.width - prev.width),
        Math.abs(rect.height - prev.height),
      );
    }
    setMax((m) => Math.max(m, worst));
    setSettled(base.current.size > 0);
  }, [root]);
  // A new look or profile changes fonts and radii on purpose: measure from there. Light and Dim change only colors,
  // so they keep the meter running.
  // biome-ignore lint/correctness/useExhaustiveDependencies: epoch is the trigger
  useLayoutEffect(() => {
    base.current.clear();
    settleAt.current = performance.now() + SETTLE_MS;
    setMax(0);
    setSettled(false);
  }, [epoch]);
  useEffect(() => {
    let frame = 0;
    const loop = (): void => {
      measure();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    // A resize changes layout on purpose: start over.
    const onResize = (): void => {
      base.current.clear();
      setMax(0);
      setSettled(false);
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, [measure]);
  return {
    max,
    settled,
    reset: () => {
      base.current.clear();
      setMax(0);
    },
  };
}

export function ToolbarStability(): ReactElement {
  const bar = useRef<HTMLDivElement | null>(null);
  const page = useLook(lookStore);
  const meter = useShiftMeter(bar, `${page.look}/${page.profile}`);
  const [status, setStatus] = useState("any");
  const [project, setProject] = useState("all");
  const [period, setPeriod] = useState("month");
  const [day, setDay] = useState("2026-12-21");
  const [month, setMonth] = useState("2026-12");
  const [estimates, setEstimates] = useState(true);
  const [fixed, setFixed] = useState(false);
  return (
    <Specimen
      knobs={
        <>
          <Readout label="Max shift since load">
            <span data-shift-max={meter.max.toFixed(2)} data-ok={meter.max <= 0.5 ? "" : undefined}>
              {meter.max.toFixed(2)}px
            </span>
          </Readout>
          <button type="button" className="lu-btn" data-variant="ghost" onClick={meter.reset}>
            Reset
          </button>
        </>
      }
    >
      <div ref={bar} className="lab-toolbar lu-panel" data-toolbar="" data-settled={meter.settled ? "true" : "false"}>
        <span className="lu-lbl" data-track="">
          Filters
        </span>
        <span data-track="" className="lab-track">
          <Select aria-label="Status" size="sm" value={status} options={STATUS} onChange={setStatus} />
        </span>
        <span data-track="" className="lab-track">
          <Select aria-label="Project" size="sm" value={project} options={PROJECT} onChange={setProject} />
        </span>
        <span data-track="" className="lab-track">
          <Segmented
            aria-label="Period"
            size="sm"
            value={period}
            options={[
              { value: "week", label: "Week" },
              { value: "month", label: "Month" },
              { value: "quarter", label: "Quarter" },
            ]}
            onChange={setPeriod}
          />
        </span>
        <span data-track="" className="lab-track">
          <DateInput aria-label="Day" size="sm" value={day} onChange={setDay} today="2026-12-21" />
        </span>
        <span data-track="" className="lab-track">
          <MonthInput aria-label="Month" size="sm" value={month} onChange={setMonth} currentMonth="2026-12" />
        </span>
        <span data-track="" className="lab-track">
          <Checkbox label="Estimates" checked={estimates} onChange={setEstimates} />
        </span>
        <span data-track="" className="lab-track">
          <Checkbox label="Fixed fees" checked={fixed} onChange={setFixed} dirty={fixed} />
        </span>
        <span data-track="" className="lab-track lab-toolbar-end">
          <LookMenu store={lookStore} />
        </span>
      </div>
      <p className="lab-note">
        Change anything in the bar (values, popups opening and closing, Light and Dim): the readout stays at 0.00px when
        no control moves. A new look, profile or window size changes metrics on purpose and restarts it; Light and Dim
        do not.
      </p>
    </Specimen>
  );
}
