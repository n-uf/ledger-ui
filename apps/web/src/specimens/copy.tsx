// Copying: a button that says "Copied" in its own place, the same label on an app's own pill, and a write that fails.

import { Checkbox, CopyButton, FlashLabel, useCopyFlash } from "@n-uf/ledger-ui/controls";
import { type ReactElement, useState } from "react";
import { useKnobs } from "../lab.ts";
import { Readout, Specimen, StateKnobBar, type StateKnobs } from "../ui.tsx";

const COMMAND = "pnpm add @n-uf/ledger-ui";
/** Lines and runs of spaces, which have to arrive as they are. */
const ROWS = ["pool          spend", "n-uf Burst  $148.20", "n-uf Fleet   $71.04"];

function CopyIcon(): ReactElement {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
      <rect x="1.5" y="3.5" width="6.5" height="7" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4 3.5V1.5h6.5v7H8" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

/** An app's own element with the kit's flash: the whole command is the button. */
function CommandPill({ fails }: { fails: boolean }): ReactElement {
  const { copied, copy } = useCopyFlash(fails ? { writeText: () => false } : {});
  return (
    <button
      type="button"
      className="lab-copy-pill"
      aria-label={`Copy ${COMMAND}`}
      data-testid="copy-pill"
      onClick={() => copy(COMMAND, "Command copied")}
    >
      <span className="lu-mono">{COMMAND}</span>
      <FlashLabel label="Copy" copied={copied} align="end" className="lab-copy-hint" />
    </button>
  );
}

export function CopyButtonSpecimen(): ReactElement {
  const [knobs, setKnobs] = useKnobs("copy-button", { fails: false } as StateKnobs & { fails: boolean });
  const [last, setLast] = useState("nothing yet");
  const shared = {
    size: knobs.size,
    disabled: knobs.disabled,
    writeText: knobs.fails ? () => false : undefined,
    onCopy: (ok: boolean) => setLast(ok ? "copied" : "failed"),
  } as const;
  return (
    <Specimen
      knobs={
        <StateKnobBar value={knobs} onChange={setKnobs} size dirty={false} invalid={false}>
          <Checkbox label="Writes fail" checked={knobs.fails} onChange={(fails) => setKnobs({ fails })} />
        </StateKnobBar>
      }
    >
      <div className="lab-demo-grid lab-tip-grid" data-specimen="copy-button">
        <div className="lab-demo">
          <span className="lu-lbl">Button</span>
          <div className="lab-row">
            <CopyButton text="2f9c1e7" {...shared} />
            <CopyButton text={() => ROWS.join("\n")} label="Copy as text" icon={<CopyIcon />} {...shared} />
            <CopyButton text="run-418" label={<CopyIcon />} copiedLabel="✓" aria-label="Copy the id" {...shared} />
            <span className="lab-sibling" data-sibling="">
              Sibling
            </span>
          </div>
          <Readout label="Last">
            <span data-testid="copy-last">{last}</span>
          </Readout>
          <p className="lab-note">As wide as the longer label, so nothing moves when it changes.</p>
        </div>
        <div className="lab-demo">
          <span className="lu-lbl">Your own element</span>
          <CommandPill fails={knobs.fails} />
          <p className="lab-note">useCopyFlash with a FlashLabel. A write that fails says nothing here.</p>
        </div>
      </div>
    </Specimen>
  );
}
