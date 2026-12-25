// The tooltip's page: prose, a breakdown, a chart scrubbed by a virtual rect, triggers inside a trigger, a tooltip inside
// a popup, touch, and the card in every look and theme.

import {
  Checkbox,
  Segmented,
  Tooltip,
  type TooltipAlign,
  TooltipBreakdown,
  type TooltipBreakdownRow,
  type TooltipSide,
} from "@n-uf/ledger-ui/controls";
import { LOOK_IDS, THEME_IDS, useLook } from "@n-uf/ledger-ui/foundations";
import { type PointerEvent, type ReactElement, useRef, useState } from "react";
import { lookStore, useKnobs } from "../lab.ts";
import { Readout, Scope, Specimen } from "../ui.tsx";
import { MenuButton } from "./controls.tsx";

const STRIPES = "repeating-linear-gradient(135deg, var(--usage-edge) 0 1.5px, var(--panel) 1.5px 3px)";

const MIX: readonly TooltipBreakdownRow[] = [
  { id: "burst", swatch: "var(--teal)", label: "n-uf Burst", value: "$148.20", detail: "61%" },
  {
    id: "fleet",
    swatch: { background: STRIPES, borderColor: "var(--usage-edge)" },
    label: "n-uf Fleet, estimated",
    value: "$71.04",
    detail: "29%",
  },
  { id: "edge", swatch: "var(--blue)", label: "Today", value: "$18.60", detail: "8%", tone: "accent" },
  { id: "near", swatch: "var(--orange)", label: "Near its cap", value: "$4.10", detail: "2%", tone: "warn" },
  { id: "over", swatch: "var(--red)", label: "Over its cap", value: "$1.06", detail: "0%", tone: "danger" },
  { id: "local", label: "Local runs", value: "$0.00", detail: "0%", tone: "muted" },
];

function Mix(): ReactElement {
  return <TooltipBreakdown heading="Dec 21" meta="$243.00" rows={MIX} note="Estimates settle within two days." />;
}

const DAYS: readonly number[] = [42, 58, 51, 77, 64, 30, 22, 69, 88, 73, 95, 81, 36, 28, 74, 90, 84, 61];
const BAR = 14;
const CHART_H = 96;

/** One tooltip for the whole chart: it hangs from a 0×0 point over the bar under the pointer, and never blocks it. */
function ScrubChart(): ReactElement {
  const svg = useRef<SVGSVGElement | null>(null);
  const [hover, setHover] = useState<{ index: number; x: number; y: number } | null>(null);
  const scrub = (event: PointerEvent<SVGSVGElement>): void => {
    if (event.pointerType === "touch") return;
    const box = event.currentTarget.getBoundingClientRect();
    const at = Math.floor(((event.clientX - box.left) / box.width) * DAYS.length);
    const index = Math.min(DAYS.length - 1, Math.max(0, at));
    const bar = event.currentTarget.children[index]!.getBoundingClientRect();
    setHover({ index, x: bar.left + bar.width / 2, y: bar.top });
  };
  const spend = hover ? DAYS[hover.index]! : 0;
  return (
    <>
      <svg
        ref={svg}
        className="lab-tip-chart"
        viewBox={`0 0 ${DAYS.length * BAR} ${CHART_H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="Daily spend, 18 days"
        data-testid="tip-chart"
        data-hover={hover?.index}
        onPointerMove={scrub}
        onPointerLeave={() => setHover(null)}
      >
        {DAYS.map((value, index) => (
          <rect
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list, one bar per day
            key={index}
            x={index * BAR + 1.5}
            y={CHART_H - (value / 100) * CHART_H}
            width={BAR - 3}
            height={(value / 100) * CHART_H}
            data-on={hover?.index === index || undefined}
          />
        ))}
      </svg>
      <Tooltip
        open={hover !== null}
        anchorRef={svg}
        anchorRect={hover ? { x: hover.x, y: hover.y, width: 0, height: 0 } : null}
        offset={14}
        content={
          hover ? (
            <TooltipBreakdown
              heading={`Dec ${hover.index + 1}`}
              meta="UTC"
              rows={[
                { id: "fixed", swatch: "var(--fixed)", label: "Fixed", value: "$20.00" },
                { id: "usage", swatch: "var(--usage)", label: "Usage", value: `$${(spend - 20).toFixed(2)}` },
              ]}
            />
          ) : null
        }
      />
    </>
  );
}

interface DayRow {
  readonly day: string;
  readonly total: string;
  readonly mix: readonly [number, number, number];
}

const ROWS: readonly DayRow[] = [
  { day: "Dec 21", total: "$243.00", mix: [52, 30, 18] },
  { day: "Dec 20", total: "$198.40", mix: [44, 41, 15] },
  { day: "Dec 19", total: "$87.15", mix: [70, 20, 10] },
];
const PARTS = [
  { id: "kind", title: "By kind", fills: ["var(--teal)", "var(--usage)", "var(--taupe)"] },
  { id: "pool", title: "By pool", fills: ["var(--blue)", "var(--green)", "var(--orange)"] },
  { id: "outcome", title: "By outcome", fills: ["var(--green)", "var(--red)", "var(--mute2)"] },
] as const;
const PART_ROWS = ["First", "Second", "Third"];

/** One small stacked bar with its breakdown. The last kind is an SVG group, the others are spans. */
function PartChart(props: { part: (typeof PARTS)[number]; row: DayRow; testId: string }): ReactElement {
  const { part, row, testId } = props;
  const content = (
    <TooltipBreakdown
      heading={part.title}
      meta={row.day}
      rows={row.mix.map((share, i) => ({
        id: PART_ROWS[i]!,
        swatch: part.fills[i]!,
        label: PART_ROWS[i]!,
        value: `${share}%`,
      }))}
    />
  );
  if (part.id !== "outcome") {
    return (
      <Tooltip content={content}>
        <span className="lab-tip-part" data-testid={testId}>
          {row.mix.map((share, i) => (
            <span key={PART_ROWS[i]} style={{ width: `${share}%`, background: part.fills[i] }} />
          ))}
        </span>
      </Tooltip>
    );
  }
  return (
    <svg
      className="lab-tip-part"
      viewBox="0 0 100 12"
      preserveAspectRatio="none"
      role="img"
      aria-label={`${part.title}, ${row.day}`}
    >
      <Tooltip content={content}>
        <g data-testid={testId}>
          {row.mix.map((share, i) => (
            <rect
              key={PART_ROWS[i]}
              x={row.mix.slice(0, i).reduce((sum, before) => sum + before, 0)}
              width={share}
              height={12}
              fill={part.fills[i]}
            />
          ))}
        </g>
      </Tooltip>
    </svg>
  );
}

/** A row with its own tooltip around three small charts with theirs, 4px apart: crossing a gap never flashes the row's. */
function NestedRows(): ReactElement {
  return (
    <table className="lab-tip-rows" data-testid="tip-rows">
      <thead>
        <tr>
          <th scope="col">Day</th>
          <th scope="col">Mix</th>
          <th scope="col">Total</th>
        </tr>
      </thead>
      <tbody>
        {ROWS.map((row, rowIndex) => (
          <Tooltip key={row.day} content={`${row.day}: ${row.total} in all.`} side="left">
            <tr tabIndex={0} data-testid={`tip-row-${rowIndex}`}>
              <td>{row.day}</td>
              <td>
                <span className="lab-tip-parts">
                  {PARTS.map((part) => (
                    <PartChart key={part.id} part={part} row={row} testId={`tip-part-${rowIndex}-${part.id}`} />
                  ))}
                </span>
              </td>
              <Tooltip content="Settled, without tax." side="right">
                <td className="lu-num" data-testid={`tip-cell-${rowIndex}`}>
                  {row.total}
                </td>
              </Tooltip>
            </tr>
          </Tooltip>
        ))}
      </tbody>
    </table>
  );
}

const SIDES: readonly { value: TooltipSide; label: string }[] = [
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
];
const ALIGNS: readonly { value: TooltipAlign; label: string }[] = [
  { value: "start", label: "Start" },
  { value: "center", label: "Center" },
  { value: "end", label: "End" },
];

export function TooltipSpecimen(): ReactElement {
  const { looks, profile } = useLook(lookStore);
  const [taps, setTaps] = useState(0);
  const [knobs, setKnobs] = useKnobs("tooltip", {
    side: "top" as TooltipSide,
    align: "center" as TooltipAlign,
    disabled: false,
  });
  const { side, align, disabled } = knobs;
  return (
    <Specimen
      knobs={
        <>
          <span className="lab-knob">
            <span className="lu-lbl" id="tip-side">
              Side
            </span>
            <Segmented<TooltipSide>
              aria-labelledby="tip-side"
              size="sm"
              value={side}
              options={SIDES}
              onChange={(next) => setKnobs({ side: next })}
            />
          </span>
          <span className="lab-knob">
            <span className="lu-lbl" id="tip-align">
              Align
            </span>
            <Segmented<TooltipAlign>
              aria-labelledby="tip-align"
              size="sm"
              value={align}
              options={ALIGNS}
              onChange={(next) => setKnobs({ align: next })}
            />
          </span>
          <Checkbox label="Disabled" checked={disabled} onChange={(next) => setKnobs({ disabled: next })} />
        </>
      }
    >
      <div className="lab-demo-grid lab-tip-grid" data-specimen="tooltip">
        <div className="lab-demo">
          <span className="lu-lbl">Prose</span>
          <div className="lab-row" data-testid="tip-prose-row">
            <Tooltip
              content="Downloads the month as CSV, one line per day and pool."
              side={side}
              align={align}
              disabled={disabled}
            >
              <button type="button" className="lu-btn" data-testid="tip-prose">
                Export
              </button>
            </Tooltip>
            <Tooltip content="Reads the ledger again." side={side} align={align} disabled={disabled}>
              <button type="button" className="lu-btn" data-testid="tip-prose-next">
                Refresh
              </button>
            </Tooltip>
            <span className="lab-sibling" data-sibling="">
              Sibling
            </span>
          </div>
          <p className="lab-note">The first waits 350ms. The next one opens at once.</p>
        </div>

        <div className="lab-demo">
          <span className="lu-lbl">Breakdown</span>
          <Tooltip content={<Mix />} side={side} align={align} disabled={disabled}>
            <button type="button" className="lu-btn" data-testid="tip-breakdown">
              Spend on Dec 21
            </button>
          </Tooltip>
          <p className="lab-note">Flat and striped swatches, five tones. The pointer can move onto it.</p>
        </div>

        <div className="lab-demo">
          <span className="lu-lbl">Chart scrub</span>
          <ScrubChart />
          <p className="lab-note">One controlled tooltip on a 0×0 rect, transparent to the pointer.</p>
        </div>

        <div className="lab-demo lab-tip-wide">
          <span className="lu-lbl">Triggers in a trigger</span>
          <NestedRows />
          <p className="lab-note">
            Sweep across the three charts: the row's own tooltip never flashes in the gaps. Rest beside them to see it.
          </p>
        </div>

        <div className="lab-demo">
          <span className="lu-lbl">Inside a popup</span>
          <MenuButton label="Open settings" testId="tip-popup">
            <p className="lab-menu-text">Escape closes the tooltip first, then this popup.</p>
            <Tooltip content="Applies from the first of next month.">
              <button type="button" className="lu-btn" data-testid="tip-inner">
                Raise the cap
              </button>
            </Tooltip>
          </MenuButton>
        </div>

        <div className="lab-demo">
          <span className="lu-lbl">Touch</span>
          <div className="lab-row">
            <Tooltip content="A mouse or a pen shows this. A finger never does.">
              <button type="button" className="lu-btn" data-testid="tip-touch" onClick={() => setTaps(taps + 1)}>
                Tap me
              </button>
            </Tooltip>
            <Readout label="Taps">
              <span data-testid="tip-taps">{taps}</span>
            </Readout>
          </div>
          <p className="lab-note">A tap only clicks, so nothing important lives in a tooltip alone.</p>
        </div>
      </div>

      <div className="lab-tip-scopes" data-testid="tip-scopes">
        {THEME_IDS.flatMap((theme) =>
          LOOK_IDS.map((look) => (
            <Scope key={`${look}/${theme}`} look={look} theme={theme} profile={profile} className="lab-tip-scope">
              <Tooltip content={<Mix />} side="top">
                <button type="button" className="lu-btn" data-testid={`tip-scope-${look}-${theme}`}>
                  {looks.find((meta) => meta.id === look)?.label}, {theme === "dark" ? "Dim" : "Light"}
                </button>
              </Tooltip>
              {/* The same card at rest, to compare all ten at once. */}
              <div className="lu-tip lab-tip-still" data-tip-still={`${look}/${theme}`}>
                <Mix />
              </div>
            </Scope>
          )),
        )}
      </div>
    </Specimen>
  );
}
