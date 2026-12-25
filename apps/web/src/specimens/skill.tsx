// The agent skill page: the playbook (three workflow cards and the install snippet) beside the raw SKILL.md, which is
// the repository's own file (skills/ledger-ui/SKILL.md) imported as text, so the page and /SKILL.md never drift.

import { CopyButton, Segmented } from "@n-uf/ledger-ui/controls";
import { type ReactElement, useState } from "react";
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
      "Import by subpath: ./dates, ./foundations, ./controls, ./chrome, ./chrome/tiling, ./blocks, ./patterns, ./patterns/math; the app imports ./styles.css itself, once, and opts in to ./chrome.css, ./tiling.css, ./blocks.css and ./patterns.css beside it.",
      'Guard unlayered host resets with :where(:not([class^="lu-"], [class*=" lu-"])) so resets stay (0,1,1) and never clobber .lu-* controls.',
      "Create the look store (createLookStore, LookProvider, useLook); set look, theme and profile before first paint with applyInitialLook or getLookBootScript.",
      "Replace title= with <Tooltip>, and figures in it with <TooltipBreakdown>: no wrapper, and touch never opens one.",
      'Keep <Tooltip> mounted and toggle disabled; interactive={false} in 24px rows; title="" on the trigger under an ancestor\'s title.',
      "A popover of your own on window capture asks hasOpenTooltipFor() on Escape and tooltipAnchorOf(event.target) on a press.",
      "Hang links and small forms on <Popover>, ask in a <Modal>, show details in a <Drawer>, copy with <CopyButton>: one Escape closes one layer, and no app listens for it itself.",
      "Put data-testid on the overlay itself, hold a <Drawer> inline while a modal is above it, and let an overlay leave before the next Escape.",
      "Keep a rule that takes a border away for a look inside @media not (forced-colors: active): unlayered, it beats the kit's edges there.",
      "Draw small charts with <StackedBar>, <ZonedMeter>, <SparkBars>, <SeriesLegend> and <KpiCard>; a chart of your own takes useChartScrub and ./patterns/math, which also runs on a server.",
      "Tune a meter with heightPx, overflowGapPx and overflow.color, and mark a day of exactly 0 with zeroBarPx; fills are solid SVG, so no CSS background shimmer; PageUp goes back in time.",
      "Preview another look in place with [data-ledger-scope]; link the live source with LOCAL_LIB_REPOS.",
    ],
  },
  {
    id: "design",
    title: "Design & extend",
    when: "A change touches tokens, Layers, CSS layers, control rules or Look parity (canonical guide: docs/architecture.md).",
    steps: [
      "Tier 0–1 engines (@n-uf/motion, @n-uf/placement, @n-uf/docking, @n-uf/hypr-tiling) own mechanics; Tier 2 (@n-uf/ledger-ui) has five internal Layers: Foundations, Controls, Chrome, Blocks, Patterns.",
      "59 tokens across 5 Looks × 2 Themes × 2 Profiles; compact is the base, expressive is additive; every rule sits in its 7-band CSS layer (@layer ledger.*).",
      "Geometry never moves more than 0.5px: reserve widths, keep weights and borders constant.",
      "Tooltip timing and nesting live in one pure reducer; order, containment, Escape and focus of every overlay live in overlay-stack.ts, and Escape asks tooltips first.",
      "What forced colors take away (fills, shadows) an edge in a system color says, in all six component sheets.",
      "A pattern has no inline style: geometry in SVG attributes, cut by a <clipPath> and never a nested <svg>, tones in patterns.css, every tone at 3:1 on every zone.",
      "Match nuf-ui: bare --paper chrome, calm --panel-line panes, 26px pane headers, 4.5:1 text and 3:1 edge contrast.",
      "Missing element? Build local in Tier 3 on kit tokens first; promote under the Rule of Two and docs/architecture.md gates.",
    ],
  },
  {
    id: "develop",
    title: "Develop & verify",
    when: "A new control, block or pattern is being built.",
    steps: [
      "Pure logic first, then the React control with ARIA and keyboard, and its CSS inside the right CSS layer (@layer ledger.*).",
      "Executable Guards (unit/property tests, boundaries.test.ts, pack-smoke) enforce the Layer DAG and docs/architecture.md invariants.",
      "Add the /library entry and a live specimen; drive it through window.__LEDGER_LAB__.",
      "Run scripts/qa.mjs (20 states, 4 viewports), read the screenshots, then review across model families.",
      "Before release, pass the consumer Gate: scripts/render-diff.mjs compares each app's rendering before and after; then release by CalVer.",
    ],
  },
];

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
            <CopyButton
              text={SKILL_MD}
              label="Copy SKILL.md"
              announcement="SKILL.md copied to the clipboard"
              className="lab-skill-copy"
            />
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
