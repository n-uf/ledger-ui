// The tiling chrome on its own: a small live board drawn by the kit alone (theme, strip, variables, interaction, numbers
// and buttons), then every state of PaneButtons side by side. The `demo-t-*` classes are the prefix hooks an app gets;
// nothing here styles them.

import {
  type MultiSelectionAction,
  type TilingCommandHandle,
  TilingDragHandle,
  type TilingLayoutNode,
  TilingPaneBody,
  TilingPaneRoot,
  TilingPaneTitleBarContent,
  TilingRenderer,
  type TilingRenderTileProps,
  type TilingTile,
} from "@n-uf/hypr-tiling";
import {
  clearMultiSelection,
  createTilingTheme,
  PaneButtons,
  PaneGrip,
  runGroupMultiSelection,
  tilingConfigFor,
  tilingInteraction,
  tilingVars,
} from "@n-uf/ledger-ui/chrome/tiling";
import { Checkbox } from "@n-uf/ledger-ui/controls";
import { useLook } from "@n-uf/ledger-ui/foundations";
import { type ReactElement, type ReactNode, useMemo, useState, useSyncExternalStore } from "react";
import { lookStore, useKnobs } from "../lab.ts";
import { Readout, Specimen } from "../ui.tsx";
import { useIsPhone } from "./use-phone.ts";

const THEME = createTilingTheme({ id: "demo", label: "Demo", prefix: "demo-t" });
const VARS = tilingVars();

// ---------- the board ----------

function Rows(props: { rows: readonly (readonly [string, string])[] }): ReactElement {
  return (
    <dl className="lab-tc-rows">
      {props.rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd className="lu-num">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const TILES: TilingTile[] = [
  {
    id: "accounts",
    title: "Accounts",
    content: (
      <Rows
        rows={[
          ["Compute", "$1,204.10"],
          ["Storage", "$318.42"],
          ["Transfer", "$96.05"],
          ["Support", "$49.00"],
        ]}
      />
    ),
  },
  {
    id: "total",
    title: "Total",
    content: (
      <div className="lab-tc-total">
        <span className="lu-lbl">December so far</span>
        <strong className="lu-num">$1,667.57</strong>
        <span className="lab-muted">No title bar: the grip and the buttons are in the corner.</span>
      </div>
    ),
  },
  {
    id: "postings",
    title: "Postings",
    content: (
      <Rows
        rows={[
          ["21 Dec, Compute", "$61.20"],
          ["20 Dec, Storage", "$14.96"],
          ["20 Dec, Compute", "$58.77"],
          ["19 Dec, Transfer", "$4.31"],
          ["18 Dec, Compute", "$60.02"],
          ["17 Dec, Support", "$49.00"],
        ]}
      />
    ),
  },
  { id: "notes", title: "Notes", content: <p>Storage moves to the cheaper tier in January.</p> },
];

/** The panes that draw themselves, without a title bar. */
const BARE: ReadonlySet<string> = new Set(["total"]);

const leaf = (id: string): TilingLayoutNode => ({ kind: "leaf", id, tileId: id });
const START: TilingLayoutNode = {
  kind: "split",
  id: "root",
  axis: "horizontal",
  ratio: 0.5,
  first: { kind: "split", id: "left", axis: "vertical", ratio: 0.5, first: leaf("accounts"), second: leaf("total") },
  second: { kind: "split", id: "right", axis: "vertical", ratio: 0.5, first: leaf("postings"), second: leaf("notes") },
};

function Pane(props: { args: TilingRenderTileProps }): ReactElement {
  const { args } = props;
  const id = args.tile.id;
  const title = String(args.tile.title);
  const grouped = Boolean(args.group);
  const bare = BARE.has(id) && !grouped;
  const states = [
    bare ? "bare" : "surf",
    grouped && "grouped",
    args.isCollapsed && "collapsed",
    args.isMaximized && "maximized",
    args.isDragSource && "held",
    args.isInvalidDrop && "invalid",
    args.isMultiSelected && "picked",
  ].filter((state) => typeof state === "string");
  const buttons = (
    <PaneButtons
      title={title}
      prefix="demo-t"
      collapsed={args.isCollapsed}
      canCollapse={args.isCollapseEnabled && !grouped && !bare}
      canExpand={args.canToggleCollapse}
      maximized={args.isMaximized}
      picked={args.isMultiSelected}
      grouped={grouped}
      groupAction={args.multiSelectionAction}
      collapseButtonProps={{ "data-demo-collapse": id }}
      onToggleCollapse={args.onToggleCollapse}
      onToggleMaximize={args.onToggleMaximize}
      onTogglePick={args.isMultiSelectGroupingEnabled ? args.onToggleMultiSelect : undefined}
      onGroup={() => args.onGroupMultiSelection(args.leafId)}
    />
  );
  return (
    <TilingPaneRoot
      pane={args}
      className={["pane", ...states].map((name) => `lu-t-${name} demo-t-${name}`).join(" ")}
      data-pane={id}
    >
      {bare ? (
        <span className="lu-t-chip">
          <TilingDragHandle pane={args} data-tile-handle={id} aria-label={`Move ${title}`}>
            <PaneGrip title={`Drag to move ${title}`} />
          </TilingDragHandle>
          {buttons}
        </span>
      ) : (
        <TilingDragHandle pane={args} className="lu-t-head" data-tile-handle={id} title={`Drag to move ${title}`}>
          <TilingPaneTitleBarContent className="lu-t-slot">
            <div className="lu-panel-head lab-tc-head">
              <span className="lu-lbl">{title}</span>
            </div>
          </TilingPaneTitleBarContent>
          {buttons}
        </TilingDragHandle>
      )}
      <TilingPaneBody pane={args} className="lu-t-bodybox">
        <div className="lu-t-content lab-tc-body">{args.tile.content}</div>
      </TilingPaneBody>
    </TilingPaneRoot>
  );
}

const renderTile = (args: TilingRenderTileProps): ReactElement => <Pane args={args} />;

const NO_HANDLE = { subscribe: () => () => {}, version: () => 0 };

function Board(props: { phone: boolean }): ReactElement {
  const { phone } = props;
  const { look, theme, profile } = useLook(lookStore);
  const [layout, setLayout] = useState(START);
  const [maximized, setMaximized] = useState<string | null>(null);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [toast, setToast] = useState<HTMLDivElement | null>(null);
  const [handle, setHandle] = useState<TilingCommandHandle | null>(null);
  const { subscribe, version } = handle ?? NO_HANDLE;
  useSyncExternalStore(subscribe, version, () => 0);
  const picks = handle?.multiSelection();
  // The look and the profile set the lengths the renderer lays out with, so they are read again with each.
  const config = useMemo(() => {
    void [look, theme, profile];
    return tilingConfigFor(host, { phone });
  }, [host, look, theme, profile, phone]);
  return (
    <>
      <div className="lab-tc-bar">
        <button
          type="button"
          className="lu-btn"
          disabled={!picks?.action || picks.action.kind === "unavailable"}
          onClick={() => runGroupMultiSelection(handle)}
        >
          Group picked panes
        </button>
        <button
          type="button"
          className="lu-btn"
          disabled={!picks?.entries.length}
          onClick={() => clearMultiSelection(handle)}
        >
          Clear picks
        </button>
        <button
          type="button"
          className="lu-btn"
          disabled={layout === START && maximized === null}
          onClick={() => {
            clearMultiSelection(handle);
            setMaximized(null);
            setLayout(START);
          }}
        >
          Reset layout
        </button>
        <span className="lab-tc-numbers" data-demo-config={JSON.stringify(config)}>
          <Readout label="Collapsed">{config.collapsedExtentPx}px</Readout>
          <Readout label="Gutter">{config.gapPx + config.handleSizePx}px</Readout>
        </span>
      </div>
      <div className="lab-tc-board" data-phone={phone ? "" : undefined}>
        <div ref={setHost} className="lu-t-host" style={VARS} data-demo-board="">
          <TilingRenderer
            ref={setHandle}
            layout={layout}
            onLayoutChange={setLayout}
            tiles={TILES}
            config={config}
            theme={THEME}
            renderTile={renderTile}
            maximizedLeafId={maximized}
            onMaximizedLeafChange={setMaximized}
            paneIdentity="stable"
            chromeFocusOutline="native"
            statusContainer={toast}
            overlayPortalContainer={() => host ?? document.body}
            interaction={tilingInteraction(phone)}
          />
          <div ref={setToast} className="lu-t-toast" />
        </div>
      </div>
    </>
  );
}

// ---------- every state of the buttons ----------

interface ButtonState {
  readonly id: string;
  readonly name: string;
  readonly collapsed?: boolean;
  readonly maximized?: boolean;
  readonly picked?: boolean;
  readonly canExpand?: boolean;
  readonly action?: MultiSelectionAction;
}

const STATES: readonly ButtonState[] = [
  { id: "open", name: "Open" },
  { id: "collapsed", name: "Collapsed", collapsed: true },
  { id: "no-room", name: "No room to open", collapsed: true, canExpand: false },
  { id: "maximized", name: "Maximized", maximized: true },
  { id: "picked", name: "Picked", picked: true },
  { id: "group", name: "Group", picked: true, action: { kind: "group" } },
  { id: "add", name: "Add to group", picked: true, action: { kind: "add-to-group" } },
  { id: "several", name: "Several groups", picked: true, action: { kind: "unavailable", reason: "several-groups" } },
];

/** One pane head in one state. Its buttons work, so a press shows that nothing beside them moves. */
function StateCard(props: { state: ButtonState; shortcut: string | null }): ReactElement {
  const { state, shortcut } = props;
  const [collapsed, setCollapsed] = useState(state.collapsed ?? false);
  const [maximized, setMaximized] = useState(state.maximized ?? false);
  const [picked, setPicked] = useState(state.picked ?? false);
  const canExpand = state.canExpand ?? true;
  return (
    <div
      className={`lu-t-pane lu-t-surf lu-t-collapsed lab-tc-card${picked ? " lu-t-picked" : ""}`}
      data-demo-state={state.id}
    >
      <div className="lu-panel-head lu-t-head lab-tc-head">
        <span className="lu-lbl">{state.name}</span>
        <PaneButtons
          title={state.name}
          prefix="demo-t"
          collapsed={collapsed}
          canExpand={canExpand}
          maximized={maximized}
          picked={picked}
          groupAction={state.action}
          groupShortcut={shortcut}
          onToggleCollapse={() => {
            if (!collapsed || canExpand) setCollapsed(!collapsed);
          }}
          onToggleMaximize={() => setMaximized(!maximized)}
          onTogglePick={() => setPicked(!picked)}
          onGroup={() => {}}
        />
      </div>
    </div>
  );
}

function Section(props: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="lab-demo">
      <span className="lu-lbl">{props.label}</span>
      {props.children}
    </div>
  );
}

export function TilingChromeSpecimen(): ReactElement {
  const narrow = useIsPhone();
  const [knobs, setKnobs] = useKnobs("tiling-chrome", { phone: false, shortcut: true });
  return (
    <Specimen
      knobs={
        <>
          <Checkbox label="Phone" checked={knobs.phone} onChange={(phone) => setKnobs({ phone })} />
          <Checkbox
            label="Name the shortcut"
            checked={knobs.shortcut}
            onChange={(shortcut) => setKnobs({ shortcut })}
          />
        </>
      }
    >
      <div className="lab-tc" data-specimen="tiling-chrome">
        <Board phone={knobs.phone || narrow} />
        <Section label="Pane buttons">
          <div className="lab-tc-states">
            {STATES.map((state) => (
              <StateCard key={state.id} state={state} shortcut={knobs.shortcut ? "Alt+G" : null} />
            ))}
          </div>
        </Section>
        <Section label="Pane grip">
          <span className="lab-tc-grip" data-demo-grip="">
            <PaneGrip title="Drag to move" />
          </span>
        </Section>
      </div>
    </Specimen>
  );
}
