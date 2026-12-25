// The agent skill page: the playbook (three workflow cards and the install snippet) beside the raw SKILL.md, which is
// the repository's own file (skills/ledger-ui/SKILL.md) imported as text, so the page and /SKILL.md never drift.

import { Segmented } from "@n-uf/ledger-ui/controls";
import { type ReactElement, useEffect, useRef, useState } from "react";
import SKILL_MD from "../../../../skills/ledger-ui/SKILL.md?raw";
import { Specimen } from "../ui.tsx";

type View = "playbook" | "raw";

const VIEWS: readonly { value: View; label: string }[] = [
  { value: "playbook", label: "Playbook" },
  { value: "raw", label: "Raw SKILL.md" },
];

const INSTALL = `# the skill is one folder; link it where your agent reads skills
ln -s "$PWD/skills/ledger-ui" ~/.claude/skills/ledger-ui

# or fetch just the file from any running showcase
curl -o SKILL.md "<showcase-url>/SKILL.md"`;

interface Card {
  readonly id: string;
  readonly title: string;
  readonly when: string;
  readonly steps: readonly string[];
}

const CARDS: readonly Card[] = [
  {
    id: "consume",
    title: "Adopt & consume",
    when: "A host app installs or upgrades @n-uf/ledger-ui.",
    steps: [
      "Install it with @n-uf/placement and React 19; pin the exact YY.M.R version.",
      "Import by subpath: ./dates, ./foundations, ./controls, ./chrome, ./chrome/tiling, ./blocks; the app imports ./styles.css itself, once, and opts in to ./chrome.css, ./tiling.css and ./blocks.css beside it.",
      'Guard unlayered host resets with :where(:not([class^="lu-"], [class*=" lu-"])) so resets stay (0,1,1) and never clobber .lu-* controls.',
      "Create the look store (createLookStore, LookProvider, useLook); set look, theme and profile before first paint with applyInitialLook or getLookBootScript.",
      "Replace title= with <Tooltip>, and figures in it with <TooltipBreakdown>: no wrapper, and touch never opens one.",
      'Keep <Tooltip> mounted and toggle disabled; interactive={false} in 24px rows; title="" on the trigger under an ancestor\'s title.',
      "A popover of your own on window capture asks hasOpenTooltipFor() on Escape and tooltipAnchorOf(event.target) on a press.",
      "Preview another look in place with [data-ledger-scope]; link the live source with LOCAL_LIB_REPOS.",
    ],
  },
  {
    id: "design",
    title: "Design & extend",
    when: "A change touches tokens, layers, control rules or look parity.",
    steps: [
      "Five kit layers: Foundations, Controls, Chrome, Blocks, Patterns; motion, placement and tiling stay in their own packages.",
      "59 tokens across 5 Looks × 2 Themes × 2 Profiles; compact is the base, expressive is additive.",
      "Geometry never moves more than 0.5px: reserve widths, keep weights and borders constant.",
      "Tooltip timing and nesting live in one pure reducer; Escape asks tooltips first, then the popup tree.",
      "Match nuf-ui: bare --paper chrome, calm --panel-line panes, 26px pane headers, 4.5:1 text and 3:1 edge contrast.",
      "Missing element? Build app-locally on kit tokens first; promote only domain-free elements shared across apps.",
    ],
  },
  {
    id: "develop",
    title: "Develop & verify",
    when: "A new control, block or pattern is being built.",
    steps: [
      "Pure logic first, then the React control with ARIA and keyboard, and its CSS inside @layer ledger.*.",
      "Unit and property tests, boundaries.test.ts and pack-smoke guard the package contract.",
      "Add the /library entry and a live specimen; drive it through window.__LEDGER_LAB__.",
      "Run scripts/qa.mjs (20 states, 4 viewports), read the screenshots, then review across model families.",
      "Before release, pass the consumer gate: scripts/render-diff.mjs compares each app's rendering before and after; then release by CalVer.",
    ],
  },
];

function CopyButton(): ReactElement {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = (): void => {
    const done = (): void => {
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    };
    // The clipboard needs a secure context and a gesture; where it is refused the label simply stays "Copy".
    navigator.clipboard?.writeText(SKILL_MD).then(done, () => undefined);
  };
  return (
    <>
      <button type="button" className="lu-btn lab-skill-copy" data-copied={copied || undefined} onClick={copy}>
        {/* Both labels share one grid cell, so the button keeps the wider label's width in either state. */}
        <span className="lab-swap">
          <span aria-hidden={copied || undefined} data-shown={!copied}>
            Copy SKILL.md
          </span>
          <span aria-hidden={!copied || undefined} data-shown={copied}>
            Copied
          </span>
        </span>
      </button>
      <span className="lab-sr" role="status">
        {copied ? "SKILL.md copied to the clipboard" : ""}
      </span>
    </>
  );
}

export function SkillSpecimen(): ReactElement {
  const [view, setView] = useState<View>("playbook");
  return (
    <Specimen
      className="lab-skill-stage"
      knobs={
        <>
          <Segmented<View>
            aria-label="Skill view"
            size="sm"
            value={view}
            options={VIEWS.map((v) => ({ value: v.value, label: v.label }))}
            onChange={setView}
          />
          <span className="lab-skill-actions">
            <CopyButton />
            <a className="lu-btn lab-skill-open" href="/SKILL.md" target="_blank" rel="noreferrer">
              Open /SKILL.md
            </a>
          </span>
        </>
      }
    >
      {view === "playbook" ? (
        <div key="playbook" className="lab-skill-view" data-skill-view="playbook">
          <div className="lab-skill-cards">
            {CARDS.map((card) => (
              <section key={card.id} className="lab-skill-card" data-skill-card={card.id}>
                <h2 className="lu-lbl">{card.title}</h2>
                <p className="lab-skill-when">{card.when}</p>
                <ul>
                  {card.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <section className="lab-skill-card lab-skill-install" data-skill-card="install">
            <h2 className="lu-lbl">Install the skill</h2>
            <pre className="lab-skill-code lu-mono">{INSTALL}</pre>
          </section>
        </div>
      ) : (
        <section
          key="raw"
          className="lab-skill-raw lab-skill-view"
          data-skill-view="raw"
          // The source is long: it scrolls inside its box, so the keyboard has to reach it.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be focusable
          tabIndex={0}
          aria-label="SKILL.md source"
        >
          <pre className="lab-skill-code lu-mono">{SKILL_MD}</pre>
        </section>
      )}
    </Specimen>
  );
}
