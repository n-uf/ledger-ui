// Showcase building blocks: a specimen frame with its knobs, a prop table, and a nested look scope.

import { Checkbox, Segmented } from "@n-uf/ledger-ui/controls";
import type { LookId, LookProfileId, ThemeId } from "@n-uf/ledger-ui/foundations";
import type { ReactElement, ReactNode } from "react";
import type { LibraryProp } from "./catalogue.ts";

export function Scope(props: {
  look: LookId;
  theme: ThemeId;
  profile: LookProfileId;
  className?: string;
  children: ReactNode;
  label?: string;
}): ReactElement {
  return (
    <div
      data-ledger-scope=""
      data-look={props.look}
      data-theme={props.theme}
      data-look-profile={props.profile}
      className={`lab-scope ${props.className ?? ""}`}
      title={props.label}
    >
      {props.children}
    </div>
  );
}

export function Specimen(props: { knobs?: ReactNode; children: ReactNode; className?: string }): ReactElement {
  return (
    <section className="lab-specimen lu-panel" aria-label="Live specimen">
      {props.knobs ? <div className="lab-knobs">{props.knobs}</div> : null}
      <div className={`lab-stage ${props.className ?? ""}`}>{props.children}</div>
    </section>
  );
}

export interface StateKnobs {
  readonly disabled?: boolean;
  readonly dirty?: boolean;
  readonly invalid?: boolean;
  readonly size?: "md" | "sm";
}

/** The shared knobs: disabled, dirty, invalid and (when offered) size. */
export function StateKnobBar(props: {
  value: StateKnobs;
  onChange: (patch: StateKnobs) => void;
  size?: boolean;
  dirty?: boolean;
  invalid?: boolean;
  children?: ReactNode;
}): ReactElement {
  const { value, onChange } = props;
  return (
    <>
      <Checkbox label="Disabled" checked={!!value.disabled} onChange={(disabled) => onChange({ disabled })} />
      {props.dirty === false ? null : (
        <Checkbox label="Dirty" checked={!!value.dirty} onChange={(dirty) => onChange({ dirty })} />
      )}
      {props.invalid === false ? null : (
        <Checkbox label="Invalid" checked={!!value.invalid} onChange={(invalid) => onChange({ invalid })} />
      )}
      {props.size ? (
        <span className="lab-knob">
          <span className="lu-lbl" id="knob-size">
            Size
          </span>
          <Segmented<"md" | "sm">
            aria-labelledby="knob-size"
            size="sm"
            value={value.size ?? "md"}
            options={[
              { value: "md", label: "Medium" },
              { value: "sm", label: "Small" },
            ]}
            onChange={(size) => onChange({ size })}
          />
        </span>
      ) : null}
      {props.children}
    </>
  );
}

export function PropTable(props: { rows: readonly LibraryProp[] }): ReactElement {
  return (
    <div className="lab-table-wrap">
      <table className="lab-props">
        <thead>
          <tr>
            <th scope="col">Prop</th>
            <th scope="col">Values</th>
            <th scope="col">Default</th>
            <th scope="col">Does</th>
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => (
            <tr key={row.name}>
              <td className="lu-mono" data-label="Prop">
                {row.name}
              </td>
              <td className="lu-mono lab-muted" data-label="Values">
                {row.values}
              </td>
              <td className="lu-mono lab-muted" data-label="Default">
                {row.default}
              </td>
              <td data-label="Does">{row.does}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Readout(props: { label: string; children: ReactNode }): ReactElement {
  return (
    <span className="lab-readout">
      <span className="lu-lbl">{props.label}</span>
      <span className="lu-mono">{props.children}</span>
    </span>
  );
}
