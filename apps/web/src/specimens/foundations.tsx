import { Segmented, Select } from "@n-uf/ledger-ui/controls";
import {
  LOOK_IDS,
  type LookId,
  type LookProfileId,
  THEME_IDS,
  type ThemeId,
  useLook,
  VENDOR_MARK_IDS,
  VENDOR_SVG_PATHS,
} from "@n-uf/ledger-ui/foundations";
import { type ReactElement, useLayoutEffect, useRef, useState } from "react";
import { contrast, hex, type Rgba, resolveTokens } from "../contrast.ts";
import { lookStore, setProfile } from "../lab.ts";
import { Readout, Scope, Specimen } from "../ui.tsx";

export const LOOK_LABEL: Readonly<Record<LookId, string>> = Object.fromEntries(
  lookStore.looks.map((meta) => [meta.id, meta.label]),
) as Record<LookId, string>;
export const THEME_LABEL: Readonly<Record<ThemeId, string>> = { light: "Light", dark: "Dim" };

const SWATCHES = ["--paper", "--panel", "--tint", "--hair2", "--lu-ctl-line", "--ink", "--teal", "--blue", "--red"];

interface Ratios {
  readonly text: number;
  readonly mute: number;
  /** --lu-ctl-line-hover on --panel and --paper: the interactive hover edge, at least 3:1. */
  readonly hover: number;
  /** --lu-focus-ring on --panel and --paper, at least 3:1. */
  readonly focus: number;
  readonly red: number;
  /** --solid-ink on --solid, at least 4.5:1. */
  readonly solid: number;
  /** The widest RGB channel gap between --lu-ctl-line and --hair2: the rim is the warm hairline, at most 1. */
  readonly rim: number;
}

/** The contrast figures a cell shows, measured from what the scope computes. */
export function measureScope(scope: Element): { ratios: Ratios; colors: Record<string, string> } | null {
  const t = resolveTokens(scope, [
    "--ink",
    "--mute",
    "--panel",
    "--paper",
    "--tint",
    "--hair2",
    "--lu-ctl-line",
    "--lu-ctl-line-hover",
    "--lu-focus-ring",
    "--red",
    "--red-bg",
    "--solid",
    "--solid-ink",
    ...SWATCHES,
  ]);
  const get = (name: string): Rgba | null => t[name] ?? null;
  const ink = get("--ink");
  const mute = get("--mute");
  const panel = get("--panel");
  const paper = get("--paper");
  const hair2 = get("--hair2");
  const ctl = get("--lu-ctl-line");
  const hover = get("--lu-ctl-line-hover");
  const ring = get("--lu-focus-ring");
  const red = get("--red");
  const redBg = get("--red-bg");
  const solid = get("--solid");
  const solidInk = get("--solid-ink");
  if (!ink || !mute || !panel || !paper || !hair2 || !ctl || !hover || !ring || !red || !redBg || !solid || !solidInk)
    return null;
  const colors: Record<string, string> = {};
  for (const name of SWATCHES) {
    const c = get(name);
    if (c) colors[name] = hex(c);
  }
  return {
    ratios: {
      text: Math.min(contrast(ink, panel), contrast(ink, paper)),
      mute: Math.min(contrast(mute, panel), contrast(mute, paper)),
      hover: Math.min(contrast(hover, panel), contrast(hover, paper)),
      focus: Math.min(contrast(ring, panel), contrast(ring, paper)),
      red: contrast(red, redBg),
      solid: contrast(solidInk, solid),
      rim: Math.max(...[0, 1, 2].map((i) => Math.abs((ctl[i] ?? 0) - (hair2[i] ?? 0)))),
    },
    colors,
  };
}

function Ratio(props: { label: string; value: number; min: number }): ReactElement {
  const ok = props.value >= props.min;
  return (
    <span className="lab-ratio" data-ok={ok ? "" : undefined} title={`needs ≥ ${props.min}:1`}>
      <span className="lab-ratio-l">{props.label}</span>
      <span className="lu-mono">{props.value.toFixed(2)}</span>
    </span>
  );
}

function MatrixCell(props: { look: LookId; theme: ThemeId; profile: LookProfileId }): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState<ReturnType<typeof measureScope>>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the scope's attributes are the trigger; it reads the DOM
  useLayoutEffect(() => {
    const scope = ref.current?.querySelector("[data-ledger-scope]");
    if (scope) setMeasured(measureScope(scope));
  }, [props.look, props.theme, props.profile]);
  return (
    <div className="lab-cell-wrap" ref={ref} data-cell={`${props.look}/${props.theme}`}>
      <Scope look={props.look} theme={props.theme} profile={props.profile} className="lab-cell">
        <div className="lab-cell-head">
          <span className="lab-cell-title">{LOOK_LABEL[props.look]}</span>
          <span className="lu-chip">{THEME_LABEL[props.theme]}</span>
        </div>
        <div className="lu-panel lab-cell-panel">
          <div className="lab-cell-line">
            <span className="lu-lbl">Spent</span>
            <span className="lu-num lab-cell-num">$1,284.50</span>
          </div>
          <div className="lab-cell-line">
            <span className="lab-muted">Muted note</span>
            <span className="lu-chip" data-tone="red">
              Over
            </span>
          </div>
          <div className="lab-swatches" aria-hidden="true">
            {SWATCHES.map((name) => (
              <span key={name} className="lab-swatch" style={{ background: `var(${name})` }} title={name} />
            ))}
          </div>
        </div>
        {measured ? (
          <div className="lab-ratios" data-ratios={JSON.stringify(measured.ratios)}>
            <Ratio label="Text" value={measured.ratios.text} min={4.5} />
            <Ratio label="Mute" value={measured.ratios.mute} min={4.5} />
            <Ratio label="Hover" value={measured.ratios.hover} min={3} />
            <Ratio label="Ring" value={measured.ratios.focus} min={3} />
            <Ratio label="Red" value={measured.ratios.red} min={4.5} />
            <Ratio label="Solid" value={measured.ratios.solid} min={4.5} />
            <span
              className="lab-ratio"
              data-ok={measured.ratios.rim <= 1 ? "" : undefined}
              title="--lu-ctl-line equals --hair2 (per-channel gap at most 1)"
            >
              <span className="lab-ratio-l">Rim Δ</span>
              <span className="lu-mono">{measured.ratios.rim.toFixed(0)}</span>
            </span>
          </div>
        ) : null}
      </Scope>
    </div>
  );
}

export function TokensMatrix(): ReactElement {
  const { profile } = useLook(lookStore);
  return (
    <Specimen
      knobs={
        <span className="lab-knob">
          <span className="lu-lbl" id="matrix-profile">
            Profile
          </span>
          <Segmented<LookProfileId>
            aria-labelledby="matrix-profile"
            size="sm"
            value={profile}
            options={[
              { value: "compact", label: "Compact" },
              { value: "expressive", label: "Expressive" },
            ]}
            onChange={setProfile}
          />
        </span>
      }
    >
      <div className="lab-matrix">
        {LOOK_IDS.map((look) =>
          THEME_IDS.map((theme) => (
            <MatrixCell key={`${look}/${theme}`} look={look} theme={theme} profile={profile} />
          )),
        )}
      </div>
    </Specimen>
  );
}

const METRICS = ["--sans", "--fs", "--fs-big", "--r-panel", "--r-ctl", "--bw", "--gutter", "--gap", "--bar-h"] as const;

function ProfileCard(props: { look: LookId; theme: ThemeId; profile: LookProfileId }): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const [metrics, setMetrics] = useState<Record<string, string>>({});
  const [period, setPeriod] = useState<"month" | "quarter">("month");
  const [vendor, setVendor] = useState("github");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the scope's attributes are the trigger; it reads the DOM
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const style = getComputedStyle(el);
    setMetrics(Object.fromEntries(METRICS.map((name) => [name, style.getPropertyValue(name).trim()])));
  }, [props.look, props.theme, props.profile]);
  return (
    <Scope look={props.look} theme={props.theme} profile={props.profile} className="lab-profile">
      <div ref={ref} className="lab-profile-inner" data-profile-card={props.profile}>
        <div className="lab-profile-title">
          <span>{props.profile === "compact" ? "Compact" : "Expressive"}</span>
          <span className="lu-chip" data-tone="solid">
            {LOOK_LABEL[props.look]}
          </span>
        </div>
        <div className="lu-panel">
          <div className="lu-panel-head">
            <span className="lu-lbl">Compute this month</span>
            <Segmented<"month" | "quarter">
              aria-label="Period"
              size="sm"
              value={period}
              options={[
                { value: "month", label: "Month" },
                { value: "quarter", label: "Quarter" },
              ]}
              onChange={setPeriod}
            />
          </div>
          <div className="lab-profile-body">
            <div className="lab-big lu-num">$4,912</div>
            <div className="lab-profile-row">
              <Select
                aria-label="Vendor"
                size="sm"
                value={vendor}
                options={VENDOR_MARK_IDS.map((id) => ({ value: id, label: id }))}
                onChange={setVendor}
              />
              <span className="lu-chip" data-tone="green">
                Under
              </span>
              <span className="lu-chip" data-tone="orange">
                Pace +6%
              </span>
            </div>
            <div className="lab-bar" aria-hidden="true">
              <i style={{ width: "62%" }} />
            </div>
          </div>
        </div>
        <dl className="lab-metrics">
          {METRICS.map((name) => (
            <div key={name}>
              <dt className="lu-mono">{name}</dt>
              <dd className="lu-mono">{(metrics[name] ?? "").split(",")[0]}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Scope>
  );
}

export function LookProfiles(): ReactElement {
  const { look, theme, profile } = useLook(lookStore);
  return (
    <Specimen
      knobs={
        <span className="lab-knob">
          <span className="lu-lbl" id="page-profile">
            Page profile
          </span>
          <Segmented<LookProfileId>
            aria-labelledby="page-profile"
            size="sm"
            value={profile}
            options={[
              { value: "compact", label: "Compact" },
              { value: "expressive", label: "Expressive" },
            ]}
            onChange={setProfile}
          />
        </span>
      }
    >
      <div className="lab-two">
        <ProfileCard look={look} theme={theme} profile="compact" />
        <ProfileCard look={look} theme={theme} profile="expressive" />
      </div>
      <p className="lab-note">
        Pick a look in the top bar: compact keeps one set of metrics for all five, expressive changes faces, radii and
        borders with the look (Soft air and Ice most).
      </p>
    </Specimen>
  );
}

export function SurfacesShell(): ReactElement {
  return (
    <Specimen>
      <div className="lab-surfaces">
        <div className="lu-panel">
          <div className="lu-panel-head">
            <span className="lu-lbl">Panel head</span>
            <span className="lu-chip">Chip</span>
          </div>
          <div className="lab-pad lab-stack">
            <div className="lab-row">
              <span className="lu-chip">Neutral</span>
              <span className="lu-chip" data-tone="blue">
                Running
              </span>
              <span className="lu-chip" data-tone="green">
                Done
              </span>
              <span className="lu-chip" data-tone="orange">
                Queued
              </span>
              <span className="lu-chip" data-tone="red">
                Failed
              </span>
              <span className="lu-chip" data-tone="solid">
                12
              </span>
            </div>
            <div className="lab-row">
              <button type="button" className="lu-btn">
                Button
              </button>
              <button type="button" className="lu-btn" data-variant="solid">
                Solid
              </button>
              <button type="button" className="lu-btn" data-variant="ghost">
                Ghost
              </button>
              <button type="button" className="lu-btn" disabled>
                Disabled
              </button>
            </div>
            <div className="lab-row">
              <span className="lu-mono">mono 0123456789</span>
              <span className="lu-num">$12,480.00</span>
              <span className="lu-est">≈ estimate</span>
            </div>
          </div>
        </div>
        <div className="lab-s42-frame" data-s42-demo="">
          <div className="lu-shell lab-s42">
            <div className="lab-s42-top">
              <span className="lab-brand-mark" aria-hidden="true" />
              <strong>Ledger</strong>
              <span className="lab-muted">S42 shell</span>
            </div>
            <div className="lu-shell-body lab-s42-body">
              <div className="lu-panel lab-s42-pane">
                <div className="lu-panel-head">
                  <span className="lu-lbl">Pane scrolls inside</span>
                </div>
                <ol className="lab-s42-list">
                  {Array.from({ length: 24 }, (_, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: static demo rows
                    <li key={i}>
                      <span>Row {i + 1}</span>
                      <span className="lu-num">${(i * 137.5).toFixed(2)}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="lu-panel lab-s42-pane">
                <div className="lu-panel-head">
                  <span className="lu-lbl">Second pane</span>
                </div>
                <p className="lab-pad lab-muted">The shell is the frame's full height; only panes scroll.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Specimen>
  );
}

export function Typography(): ReactElement {
  const rows: readonly { role: string; className: string; sample: string }[] = [
    { role: "--fs-big / display", className: "lab-type-big", sample: "$48,210.37" },
    { role: "--fs / sans", className: "lab-type-base", sample: "Compute spend this month, by vendor and project" },
    { role: "--fs-s / secondary", className: "lab-type-s", sample: "Last synced 4 minutes ago" },
    { role: "--fs-xs / chip", className: "lab-type-xs", sample: "RUNNING · 3 JOBS" },
    { role: ".lu-lbl", className: "lu-lbl", sample: "Included minutes" },
    { role: ".lu-mono / .lu-num", className: "lu-num", sample: "1,234,567.89  0O 1lI" },
    { role: "--w-strong", className: "lab-type-strong", sample: "Strong weight for labels and key figures" },
  ];
  return (
    <Specimen>
      <div className="lab-type">
        {rows.map((row) => (
          <div key={row.role} className="lab-type-row">
            <span className="lu-mono lab-muted lab-type-role">{row.role}</span>
            <span className={row.className}>{row.sample}</span>
          </div>
        ))}
      </div>
    </Specimen>
  );
}

export function Mark(props: { d: string | null; size: number; label: string; fallback?: string }): ReactElement {
  if (props.d === null)
    return (
      <span className="lab-monogram" style={{ width: props.size, height: props.size, fontSize: props.size * 0.55 }}>
        {props.fallback ?? "?"}
      </span>
    );
  return (
    <svg viewBox="0 0 24 24" width={props.size} height={props.size} role="img" aria-label={props.label}>
      <path d={props.d} fill="currentColor" />
    </svg>
  );
}

export function VendorMarks(): ReactElement {
  return (
    <Specimen>
      <div className="lab-marks">
        {VENDOR_MARK_IDS.map((id) => (
          <div key={id} className="lab-mark lu-panel" data-mark={id}>
            <div className="lab-mark-sizes">
              {[14, 16, 24, 48].map((size) => (
                <Mark key={size} d={VENDOR_SVG_PATHS[id]} size={size} label={`${id} ${size}px`} />
              ))}
            </div>
            <div className="lab-mark-meta">
              <span className="lu-mono">{id}</span>
              <Readout label="Path">{VENDOR_SVG_PATHS[id].length} chars</Readout>
            </div>
          </div>
        ))}
      </div>
    </Specimen>
  );
}
