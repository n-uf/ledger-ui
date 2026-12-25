// The /library catalogue: five layers in a fixed order, each part one page with one live specimen, plus Explorations
// (side-by-side audits that are not parts). The schema follows the kit catalogues (dynia): LibraryLayerId,
// LibraryLayer, LibraryPart with a sentence-case title and an optional `group` whose parts stay contiguous.

export type LibraryLayerId = "foundations" | "controls" | "chrome" | "blocks" | "patterns";

export interface LibraryProp {
  readonly name: string;
  readonly values: string;
  readonly default: string;
  readonly does: string;
}

export interface LibraryPart {
  readonly id: string;
  readonly title: string;
  /** A heading the nav shows above a run of parts; the parts of one group are contiguous. Not part of the URL. */
  readonly group?: string;
  readonly lede: string;
  /** The import a consumer writes. */
  readonly code?: string;
  readonly props?: readonly LibraryProp[];
}

export interface LibraryLayer {
  readonly id: LibraryLayerId;
  readonly title: string;
  readonly lede: string;
  readonly parts: readonly LibraryPart[];
}

export interface LibraryExploration {
  readonly id: string;
  readonly title: string;
  readonly lede: string;
}

const ARIA_PROPS: readonly LibraryProp[] = [
  { name: "aria-label / aria-labelledby", values: "string", default: "—", does: "Names the control." },
  { name: "aria-describedby", values: "string", default: "—", does: "Points at help or error text." },
];

const STATE_PROPS: readonly LibraryProp[] = [
  { name: "disabled", values: "boolean", default: "false", does: "Dims the control and ignores input." },
  { name: "dirty", values: "boolean", default: "false", does: "Marks an unsaved change with a corner dot." },
  { name: "invalid", values: "boolean", default: "false", does: "Red border and aria-invalid; same border width." },
];

const SIZE_PROP: LibraryProp = {
  name: "size",
  values: '"md" | "sm"',
  default: '"md"',
  does: "Height from --lu-ctl-h or --lu-ctl-h-sm.",
};

const PORTAL_PROP: LibraryProp = {
  name: "portalContainer",
  values: "HTMLElement | (anchor) => HTMLElement | null",
  default: "document.body",
  does: "Where the popup mounts; scope attributes are mirrored either way.",
};

const DRAFT_PROP: LibraryProp = {
  name: "onDraftChange",
  values: "({ text, valid, dirty }) => void",
  default: "—",
  does: "The text while someone types, before it is committed. Never the same three twice in a row.",
};

const ANCHOR_PROPS: readonly LibraryProp[] = [
  {
    name: "getAnchorElement / getAnchorRect",
    values: "() => HTMLElement / () => { x, y, width, height }",
    default: "anchorRef",
    does: "An anchor that changes while it is open; a point on a chart.",
  },
  { name: "align", values: '"left" | "center" | "right"', default: '"left"', does: "What it lines up with." },
  { name: "preferSide", values: '"bottom" | "top"', default: '"bottom"', does: "Flips when only the other side fits." },
  { name: "offset", values: "number | { x?, y? }", default: "4", does: "Gap to the anchor; x moves it right." },
];

const PRESS_PROPS: readonly LibraryProp[] = [
  { name: "outsideIgnore", values: "(target) => boolean", default: "—", does: "Targets whose press leaves it open." },
  {
    name: "openGraceMs",
    values: "number",
    default: "0",
    does: "How long a press within 12px of the anchor is still the one that opened it.",
  },
];

/** What a modal and a drawer share. */
const DIALOG_PROPS: readonly LibraryProp[] = [
  { name: "open / onClose", values: "boolean / () => void", default: "—", does: "Controlled presence." },
  {
    name: "busy",
    values: "boolean",
    default: "false",
    does: "Escape and a press outside wait until it is done. You can still close it.",
  },
  { name: "closeOnEscape", values: "boolean", default: "true", does: "Escape closes it, after what stands on it." },
  { name: "initialFocusRef", values: "RefObject", default: "the first control", does: "Where focus goes on opening." },
  { name: "focusKey", values: "string | number", default: "—", does: "A new value moves focus in again." },
  {
    name: "focusReturnRef / restoreFocus",
    values: "RefObject / boolean",
    default: "what had focus / true",
    does: "Where focus goes on closing.",
  },
  { name: "scopeRef", values: "RefObject", default: "what it opened from", does: "Whose look it wears." },
];

export const LIBRARY_LAYERS: readonly LibraryLayer[] = [
  {
    id: "foundations",
    title: "Foundations",
    lede: "Tokens, profiles, surfaces and type: what every control and app surface is drawn with.",
    parts: [
      {
        id: "tokens-matrix",
        title: "Tokens matrix",
        group: "Color",
        lede: "Five looks × two themes, each a nested [data-ledger-scope] with its own computed colors and contrast readouts.",
        code: 'import "@n-uf/ledger-ui/tokens.css";',
      },
      {
        id: "look-profiles",
        title: "Look profiles",
        group: "Color",
        lede: "Compact (one set of metrics for every look) beside expressive (fonts, radii and borders that follow the look).",
        code: '<html data-look="s2-air" data-theme="light" data-look-profile="expressive">',
      },
      {
        id: "surfaces-shell",
        title: "Surfaces and shell",
        group: "Surfaces",
        lede: "Panels, chips and buttons, and the S42 shell: exactly the viewport tall, never scrolling, panes scroll inside.",
        code: 'import "@n-uf/ledger-ui/surfaces.css";',
      },
      {
        id: "typography",
        title: "Typography",
        group: "Surfaces",
        lede: "Sans, display and mono faces, the size scale, labels and tabular figures.",
      },
    ],
  },
  {
    id: "controls",
    title: "Controls",
    lede: "Form controls with invariant geometry: no state moves a control or its neighbours by more than half a pixel.",
    parts: [
      {
        id: "popup",
        title: "Popup",
        group: "Engine",
        lede: "One popup tree for every control: portal with scope mirroring, viewport clamp, leaf-only Escape, outside press.",
        code: 'import { usePopup } from "@n-uf/ledger-ui/controls";',
        props: [
          { name: "open / onClose", values: "boolean / () => void", default: "—", does: "Controlled presence." },
          { name: "anchorRef / popupRef", values: "RefObject", default: "—", does: "What it hangs from; what moves." },
          ...ANCHOR_PROPS,
          { name: "matchWidth / minWidth", values: "boolean / number", default: "false / —", does: "Width floor." },
          { name: "closeOnTab", values: "boolean", default: "false", does: "Tab from inside closes it." },
          {
            name: "closeOnAnchorLost",
            values: "boolean",
            default: "false",
            does: "Closes once its anchor is out of sight.",
          },
          ...PRESS_PROPS,
          { name: "focusReturnRef", values: "RefObject", default: "anchorRef", does: "Where closing puts focus." },
          { name: "restoreFocus", values: "boolean", default: "true", does: "Whether closing moves focus at all." },
          PORTAL_PROP,
        ],
      },
      {
        id: "tooltip",
        title: "Tooltip",
        group: "Engine",
        lede: "Prose or a breakdown on any element, without a wrapper: the next one opens at once, and touch opens none.",
        code: 'import { Tooltip, TooltipBreakdown, useTooltip } from "@n-uf/ledger-ui/controls";',
        props: [
          {
            name: "content / children",
            values: "ReactNode / one element",
            default: "—",
            does: "What it says and whose it is. Empty content turns it off.",
          },
          { name: "side", values: '"top" | "bottom" | "left" | "right"', default: '"top"', does: "Flips to fit." },
          { name: "align", values: '"start" | "center" | "end"', default: '"center"', does: "Along that edge." },
          { name: "offset / maxWidth", values: "px / px", default: "6 / 320", does: "Gap to the anchor; widest card." },
          {
            name: "anchorRect / anchorRef",
            values: "{ x, y, width, height } / RefObject",
            default: "the child",
            does: "Hang it from a point on a chart; the ref says whose look it takes.",
          },
          {
            name: "interactive",
            values: "boolean",
            default: "true, false with anchorRect",
            does: "The pointer can move onto it and keep it open.",
          },
          {
            name: "open / onOpenChange",
            values: "boolean / (open) => void",
            default: "hover and focus",
            does: "Control it.",
          },
          { name: "disabled", values: "boolean", default: "false", does: "Leaves the child as it is." },
          {
            name: "group",
            values: "createTooltipGroup({ openDelayMs, closeGraceMs, warmWindowMs })",
            default: "shared, 350 / 120 / 300ms",
            does: "Triggers that open one at a time.",
          },
          {
            name: "TooltipBreakdown",
            values: "{ heading?, meta?, rows, note? }",
            default: "—",
            does: "Rows of swatch, label, value, detail and one of five tones.",
          },
          PORTAL_PROP,
        ],
      },
      {
        id: "popover",
        title: "Popover",
        group: "Overlays",
        lede: "A panel that hangs from an anchor and holds what a tooltip can't: links, buttons, a small form.",
        code: 'import { Popover } from "@n-uf/ledger-ui/controls";',
        props: [
          { name: "open / onClose", values: "boolean / () => void", default: "—", does: "Controlled presence." },
          { name: "anchorRef", values: "RefObject", default: "—", does: "What it hangs from." },
          ...ANCHOR_PROPS,
          {
            name: "closeOnAnchorLost",
            values: "boolean",
            default: "true",
            does: "Closes once its anchor is out of sight.",
          },
          ...PRESS_PROPS,
          { name: "trapFocus", values: "boolean", default: "false", does: "Tab stays inside while it is open." },
          {
            name: "autoFocus",
            values: "boolean | RefObject",
            default: "true for a dialog",
            does: "Moves focus in on opening: to the ref, else the first control.",
          },
          { name: "focusKey", values: "string | number", default: "—", does: "New: placed and focused again." },
          {
            name: "role",
            values: '"dialog" | "menu" | "listbox" | "region"',
            default: '"dialog"',
            does: "What it is to a screen reader.",
          },
          { name: "matchWidth / minWidth", values: "boolean / number", default: "false / —", does: "Width floor." },
          { name: "closeOnTab", values: "boolean", default: "false", does: "Tab goes on from the anchor." },
          {
            name: "focusReturnRef / restoreFocus",
            values: "RefObject / boolean",
            default: "anchorRef / true",
            does: "Where focus goes on closing.",
          },
          ...ARIA_PROPS,
        ],
      },
      {
        id: "modal",
        title: "Modal",
        group: "Overlays",
        lede: "A dialog over the page: it keeps focus and scroll, and Escape takes one layer at a time.",
        code: 'import { Modal } from "@n-uf/ledger-ui/controls";',
        props: [
          ...DIALOG_PROPS,
          { name: "closeOnBackdrop", values: "boolean", default: "true", does: "A click beside it closes it." },
          {
            name: "size",
            values: '"sm" | "md" | "lg" | "xl" | "full"',
            default: '"md"',
            does: "360, 480, 640, 880px, or the window less 16px a side.",
          },
          ...ARIA_PROPS,
        ],
      },
      {
        id: "drawer",
        title: "Drawer",
        group: "Overlays",
        lede: "Details at the edge: a column of its row, an overlay when there is no room, and the same fields in both.",
        code: 'import { Drawer } from "@n-uf/ledger-ui/controls";',
        props: [
          ...DIALOG_PROPS,
          { name: "side", values: '"right" | "left"', default: '"right"', does: "The edge it stands at." },
          { name: "mode", values: '"overlay" | "inline"', default: '"overlay"', does: "Over the page, or beside it." },
          {
            name: "portal",
            values: "boolean",
            default: "true for an overlay",
            does: "false keeps it in place, so changing the mode keeps its fields.",
          },
          {
            name: "modal",
            values: "boolean",
            default: "true for an overlay",
            does: "A scrim, focus kept inside, no page scroll.",
          },
          { name: "closeOnOutside", values: "boolean", default: "true for an overlay", does: "A press outside." },
          {
            name: "outsideIgnore",
            values: "(target) => boolean",
            default: "—",
            does: "Without a scrim: the rows that fill it.",
          },
          { name: "--lu-drawer-w", values: "CSS length", default: "400px", does: "Its width, never over its row's." },
          ...ARIA_PROPS,
        ],
      },
      {
        id: "copy-button",
        title: "Copy button",
        group: "Feedback",
        lede: "Copies, and says so in its own place: no jump, nothing said when the write failed, and it works in a modal.",
        code: 'import { CopyButton, FlashLabel, useCopyFlash } from "@n-uf/ledger-ui/controls";',
        props: [
          { name: "text", values: "string | () => string", default: "—", does: "What to copy, or what makes it." },
          {
            name: "label / copiedLabel",
            values: "ReactNode",
            default: '"Copy" / "✓ Copied"',
            does: "Two labels in one cell, as wide as the wider.",
          },
          { name: "icon", values: "ReactNode", default: "—", does: "Before the label." },
          {
            name: "announcement",
            values: "string",
            default: '"Copied to clipboard"',
            does: "What a screen reader hears.",
          },
          { name: "onCopy", values: "(ok) => void", default: "—", does: "Whether it worked, after each try." },
          { name: "writeText", values: "(text) => boolean | Promise", default: "—", does: "Your own way to write it." },
          { name: "durationMs", values: "number", default: "1500", does: "How long it says so." },
          SIZE_PROP,
          { name: "disabled", values: "boolean", default: "false", does: "Dims the button and ignores input." },
          ...ARIA_PROPS,
        ],
      },
      {
        id: "checkbox",
        title: "Checkbox",
        group: "Choice",
        lede: "A native checkbox in a fixed 15×15 box with a 1.5px border in every state and a drawn-in tick.",
        code: 'import { Checkbox } from "@n-uf/ledger-ui/controls";',
        props: [
          {
            name: "checked / onChange",
            values: "boolean / (checked) => void",
            default: "—",
            does: "Controlled value.",
          },
          { name: "indeterminate", values: "boolean", default: "false", does: "Shows a dash (aria-checked mixed)." },
          { name: "label", values: "ReactNode", default: "—", does: "Text beside the box; clicking it toggles." },
          ...STATE_PROPS,
          ...ARIA_PROPS,
        ],
      },
      {
        id: "segmented",
        title: "Segmented",
        group: "Choice",
        lede: "A radio group in one strip. The bold label sits over an invisible bold copy, so widths never change.",
        code: 'import { Segmented } from "@n-uf/ledger-ui/controls";',
        props: [
          { name: "value / onChange", values: "T / (value: T) => void", default: "—", does: "Controlled value." },
          { name: "options", values: "{ value, label, disabled?, title? }[]", default: "—", does: "The segments." },
          {
            name: "options: aria-label / optionProps",
            values: "string / button props, data-*",
            default: "—",
            does: "A full name for a short label; an app's own hooks and class. The kit's props win.",
          },
          SIZE_PROP,
          ...STATE_PROPS,
          ...ARIA_PROPS,
        ],
      },
      {
        id: "select",
        title: "Select",
        group: "Choice",
        lede: "A trigger that keeps focus and a listbox popup: typeahead, disabled options, notes, a reserved width.",
        code: 'import { Select } from "@n-uf/ledger-ui/controls";',
        props: [
          { name: "value / onChange", values: 'T | "" / (value: T) => void', default: "—", does: "Controlled value." },
          { name: "options", values: "{ value, label, note?, disabled? }[]", default: "—", does: "The list." },
          { name: "placeholder", values: "string", default: '"Select…"', does: "Shown while value is empty." },
          {
            name: "stableWidth",
            values: "boolean",
            default: "options ≤ 50",
            does: "Reserves the widest label: changing value moves nothing.",
          },
          { name: "align", values: '"left" | "right"', default: '"left"', does: "Popup alignment." },
          SIZE_PROP,
          ...STATE_PROPS,
          ...ARIA_PROPS,
          PORTAL_PROP,
        ],
      },
      {
        id: "date-input",
        title: "Date input",
        group: "Dates",
        lede: "Type YYYY-MM-DD or pick from a calendar with a fixed 42-cell grid and a Clear that never leaves its slot.",
        code: 'import { DateInput } from "@n-uf/ledger-ui/controls";',
        props: [
          { name: "value / onChange", values: '"YYYY-MM-DD" | ""', default: "—", does: "Controlled value." },
          { name: "today", values: '"YYYY-MM-DD"', default: "local today", does: "The day marked as today." },
          { name: "allowClear", values: "boolean", default: "true", does: "Offers Clear, accepts empty." },
          DRAFT_PROP,
          { name: "readOnly", values: "boolean", default: "false", does: "Shows, never changes." },
          SIZE_PROP,
          ...STATE_PROPS,
          ...ARIA_PROPS,
        ],
      },
      {
        id: "month-input",
        title: "Month input",
        group: "Dates",
        lede: "Type YYYY-MM or pick from a year of months; the same field, popup and keyboard rules as the date input.",
        code: 'import { MonthInput } from "@n-uf/ledger-ui/controls";',
        props: [
          { name: "value / onChange", values: '"YYYY-MM" | ""', default: "—", does: "Controlled value." },
          { name: "currentMonth", values: '"YYYY-MM"', default: "local month", does: "The month marked as current." },
          { name: "allowClear", values: "boolean", default: "true", does: "Offers Clear, accepts empty." },
          DRAFT_PROP,
          SIZE_PROP,
          ...STATE_PROPS,
          ...ARIA_PROPS,
        ],
      },
      {
        id: "look-menu",
        title: "Look menu",
        group: "Look",
        lede: "The look and theme picker: a Select for the look nested in its own popup, and a Light | Dim switch.",
        code: 'import { LookMenu } from "@n-uf/ledger-ui/controls";',
        props: [
          { name: "store", values: "LookStore", default: "the LookProvider's", does: "What it reads and changes." },
          { name: "look / setLook", values: "LookId / (look) => void", default: "from store", does: "Or pass state." },
          {
            name: "theme / setTheme",
            values: "ThemeId / (theme) => void",
            default: "from store",
            does: "Or pass state.",
          },
          { name: "lookLabels / themeLabels", values: "Partial<Record<…>>", default: "sentence case", does: "Labels." },
          {
            name: "open / onOpenChange",
            values: "boolean / (open) => void",
            default: "own state",
            does: "Control it.",
          },
          { name: "align", values: '"left" | "right"', default: '"right"', does: "Popup alignment." },
          {
            name: "trigger / title",
            values: '"full" | "icon" / string',
            default: '"full" / —',
            does: "The look's name, or a square palette button.",
          },
          { name: "footer", values: "ReactNode", default: "—", does: "An app's own settings under the theme switch." },
        ],
      },
    ],
  },
  {
    id: "chrome",
    title: "Chrome",
    lede: "What frames an app rather than fills it. Its stylesheets are opt-in: styles.css does not include them.",
    parts: [
      {
        id: "env-badge",
        title: "Environment badge",
        group: "Status",
        lede: "The solid pill that says which environment a page shows: magenta, orange or green, the same in every look.",
        code: 'import { EnvBadge } from "@n-uf/ledger-ui/chrome"; import "@n-uf/ledger-ui/chrome.css";',
        props: [
          { name: "tone", values: '"proto" | "preview" | "live"', default: "—", does: "Which of the three fills." },
          { name: "children", values: "ReactNode", default: "the tone, upper case", does: "What it says." },
          { name: "title", values: "string", default: "—", does: "A longer explanation on hover." },
          ...ARIA_PROPS,
        ],
      },
      {
        id: "tiling-chrome",
        title: "Tiling chrome",
        group: "Panes",
        lede: "The kit's look for @n-uf/hypr-tiling panes: title bars, buttons, pick ring, tab strip, spines and the held pane.",
        code: 'import { createTilingTheme, PaneButtons } from "@n-uf/ledger-ui/chrome/tiling"; import "@n-uf/ledger-ui/tiling.css";',
        props: [
          {
            name: "createTilingTheme",
            values: "{ id?, label?, prefix?, titleTextClass?, dropTargetClass? }",
            default: "—",
            does: "The renderer's theme. With a prefix every slot also has the app's own class.",
          },
          {
            name: "createTilingStripTheme / tilingVars",
            values: "partial overrides",
            default: "the kit's tokens",
            does: "The group tab strip, and the style for the element around the renderer.",
          },
          {
            name: "tilingInteraction",
            values: "phone, overrides?",
            default: "—",
            does: "Collapse, maximize, drag and group. No grouping on a phone.",
          },
          {
            name: "tilingConfigFor",
            values: "host, { phone, …sizes }",
            default: "—",
            does: "The renderer's numbers from the host's --bw, --ph-h and --gap. Call it again for a new look.",
          },
          {
            name: "PaneButtons: collapsed / canExpand",
            values: "boolean / boolean",
            default: "— / true",
            does: "Without room to open, the button is marked off but still pressable.",
          },
          {
            name: "PaneButtons: picked / groupAction / groupShortcut",
            values: "boolean / MultiSelectionAction | null / string | null",
            default: 'false / null / "Alt+G"',
            does: "The group button shows while the pane is picked and there is something to group.",
          },
          {
            name: "PaneButtons: prefix / collapseButtonProps",
            values: "string / button props",
            default: "—",
            does: "The app's own classes and data- hooks.",
          },
          { name: "PaneGrip", values: "{ className?, title? }", default: "—", does: "For a pane without a title bar." },
        ],
      },
    ],
  },
  {
    id: "blocks",
    title: "Blocks",
    lede: "The parts of dense data tables. The stylesheet is opt-in: styles.css does not include it.",
    parts: [
      {
        id: "data-table",
        title: "Data table",
        group: "Tables",
        lede: "Columns that drop in order as the pane narrows, sort in three clicks, resize by pointer or key, and reset.",
        code: 'import { useTableControls, useTableFit } from "@n-uf/ledger-ui/blocks"; import "@n-uf/ledger-ui/blocks.css";',
        props: [
          {
            name: "useTableFit: order / neverDrop",
            values: "K[] / K[]",
            default: "—",
            does: "What can drop, the column kept longest first, and what never does.",
          },
          {
            name: "useTableFit: nameCol / nameFloor / minNameFloor",
            values: "K / px / px",
            default: "— / 112 / nameFloor",
            does: "The column that takes the rest; when others drop for it; when the table scrolls.",
          },
          {
            name: "useTableFit: userWidths / activeResizeCol",
            values: "widths / K | null",
            default: "—",
            does: "From useTableControls; no column comes or goes during a drag.",
          },
          {
            name: "useTableFit: classPrefix / remeasureEvent",
            values: "string / string | string[]",
            default: '"lu" / —',
            does: "An app's own classes beside the kit's; window events that measure again.",
          },
          {
            name: "createTableStore",
            values: "{ storagePrefix?, storage? }",
            default: '"lu-tbl-v1:", localStorage',
            does: "Sort and widths per table, in step across the page and its tabs.",
          },
          {
            name: "ResizeGrip",
            values: "currentWidth, minWidth, onPreview, onCommit, …",
            default: "—",
            does: "Drag, arrow keys (8px), Home, double click; Escape cancels a drag.",
          },
          {
            name: "ResizeGrip: tableId",
            values: "string",
            default: "—",
            does: "Names the table when onCancel is your own function; another table ends a drag.",
          },
          {
            name: "ResetColumnsButton: reserve",
            values: "boolean",
            default: "true",
            does: "Holds its place while there is nothing to reset.",
          },
        ],
      },
      {
        id: "column-widths",
        title: "Column widths",
        group: "Tables",
        lede: "What a grip needs to know, read from the page: the width a column is drawn at, and the least its words need.",
        code: 'import { useGridColMetrics, useHeadWidths } from "@n-uf/ledger-ui/blocks";',
        props: [
          {
            name: "useHeadWidths",
            values: "(headRef, roomRef, keys, options?)",
            default: "—",
            does: "The drawn width of each header cell, for a table whose columns share out the room left.",
          },
          {
            name: "useGridColMetrics",
            values: "(tableRef, headRef, cols, rowSelector, contentDeps?, options?)",
            default: "—",
            does: "current and least widths of a table of CSS Grid rows.",
          },
          {
            name: "cols",
            values: "{ key, cssVar?, minWidth? }[]",
            default: "minWidth 40",
            does: "The custom property that sets each column's width.",
          },
          {
            name: "measureKey / contentDeps",
            values: "value / values",
            default: "—",
            does: "What the words in the cells follow: a change measures again.",
          },
          {
            name: "remeasureEvent",
            values: "string | string[]",
            default: "—",
            does: "Window events that measure again.",
          },
        ],
      },
    ],
  },
  {
    id: "patterns",
    title: "Patterns",
    lede: "Small charts for dense pages: SVG on the kit's tokens, no chart library. The stylesheet is opt-in.",
    parts: [
      {
        id: "stacked-bar",
        title: "Stacked bar",
        group: "Bars",
        lede: "Parts of a whole on one line: solid, hatched or striped, with a tooltip for each part or for the whole bar.",
        code: 'import { StackedBar } from "@n-uf/ledger-ui/patterns"; import "@n-uf/ledger-ui/patterns.css";',
        props: [
          {
            name: "segments",
            values: "{ id, value, tone? | color?, pattern?, stripeColor?, ariaValueText? }[]",
            default: "—",
            does: "The parts. An id that stays lets its part glide to a new width.",
          },
          { name: "total", values: "number", default: "the sum", does: "More than the sum leaves a quiet track." },
          { name: "size", values: '"xs" | "sm" | "md"', default: '"sm"', does: "5, 8 or 10px high." },
          { name: "gapPx / minSegmentPx", values: "px / px", default: "0 / 0", does: "Between parts; the least one." },
          {
            name: "renderTooltip / tooltip",
            values: "(segment, index) => ReactNode / ReactNode",
            default: "—",
            does: "One for each part, or one for the bar.",
          },
          ...ARIA_PROPS,
        ],
      },
      {
        id: "zoned-meter",
        title: "Zoned meter",
        group: "Bars",
        lede: "A gauge from nothing to its cap: fills over zones, marks that read on any fill, and room past the end.",
        code: 'import { MeterGroup, MeterRow, ZonedMeter } from "@n-uf/ledger-ui/patterns"; import "@n-uf/ledger-ui/patterns.css";',
        props: [
          {
            name: "segments",
            values: "{ id, x0?, x1, tone? | color?, pattern? }[]",
            default: "—",
            does: "Fills left to right, 0 to 1 on the track. Touching ones show no seam.",
          },
          {
            name: "zones",
            values: '{ id, widthShare, tone?: "neutral" | "tint" | "warn" | "danger" }[]',
            default: "one track",
            does: "What the track says before anything fills it.",
          },
          {
            name: "marks",
            values: '{ id, at, kind?: "threshold" | "divider" | "elapsed" | "ghost", tone? }[]',
            default: "—",
            does: "A 1px line on a 3px cut-out of the ground; a ghost is the outline of a second reading.",
          },
          {
            name: "capShare / overflow",
            values: "number / { share, tone?, pattern? }",
            default: "1 / —",
            does: "How much of the width the track takes; what goes past its end.",
          },
          { name: "minFillPx", values: "px", default: "3", does: "The least fill that holds anything." },
          { name: "stale", values: "boolean", default: "false", does: "An old reading: color goes, length stays." },
          {
            name: "MeterRow",
            values: "{ label, meter, figure?, action? }",
            default: "—",
            does: "Three shared columns in a MeterGroup. The action stands outside the meter's image.",
          },
          ...ARIA_PROPS,
        ],
      },
      {
        id: "spark-bars",
        title: "Spark bars",
        group: "Bars",
        lede: "A column a day or an hour: stacked, muted, ticked, divided, and read by pointer or keyboard.",
        code: 'import { SparkBars, useChartScrub } from "@n-uf/ledger-ui/patterns"; import "@n-uf/ledger-ui/patterns.css";',
        props: [
          {
            name: "buckets",
            values: "{ id, value? | segments?, ticks?, dividerBefore?, muted?, ariaValueText? }[]",
            default: "—",
            does: "One column each. One with nothing in it answers the pointer too.",
          },
          { name: "max", values: "number", default: "the largest", does: "What a full column stands for." },
          { name: "height / gapPx / barRadius", values: "px", default: "32 / 2 / 1.5", does: "Its geometry." },
          { name: "minBarPx / minSegmentPx", values: "px", default: "2 / 2", does: "The least that shows." },
          { name: "tickBandPx", values: "px", default: "0", does: "Room kept for ticks, so none moves a bar." },
          {
            name: "renderTooltip / onActiveIndexChange",
            values: "(bucket, index) => ReactNode / (index | null) => void",
            default: "—",
            does: "Either makes it a Tab stop with arrow, Page, Home, End and Escape keys.",
          },
          {
            name: "useChartScrub",
            values: "{ count, getLocalRect, resolveIndexFromPoint?, pageStep?, getAnnouncement? }",
            default: "—",
            does: "The same for a chart of your own: surfaceRef, surfaceProps, activeIndex, anchorRect, clear.",
          },
          ...ARIA_PROPS,
        ],
      },
      {
        id: "series-legend",
        title: "Series legend",
        group: "Reading",
        lede: "The names of a chart's series: click to hide one, Alt or Command to see it alone, and nothing moves.",
        code: 'import { SeriesLegend, SeriesSwatch } from "@n-uf/ledger-ui/patterns"; import "@n-uf/ledger-ui/patterns.css";',
        props: [
          {
            name: "items",
            values: "{ id, label, value?, swatchKind?, tone? | color?, stripeColor? }[]",
            default: "—",
            does: "One name each, in a fixed order.",
          },
          {
            name: "hidden / onHiddenChange",
            values: "ReadonlySet<string> / (next: Set<string>) => void",
            default: "none / —",
            does: "Controlled. Without the callback it is only text.",
          },
          { name: "dense", values: "boolean", default: "false", does: "18px rows and smaller type." },
          {
            name: "SeriesSwatch: kind",
            values: '"rect" | "hatch" | "stripe" | "line" | "dashed"',
            default: '"rect"',
            does: "The 10×10 key alone, for a tooltip's row.",
          },
          ...ARIA_PROPS,
        ],
      },
      {
        id: "kpi-grid",
        title: "KPI grid",
        group: "Reading",
        lede: "Cards with their label, value and chart on common lines, and details that scroll and fade on their own.",
        code: 'import { KpiCard, KpiGrid } from "@n-uf/ledger-ui/patterns"; import "@n-uf/ledger-ui/patterns.css";',
        props: [
          {
            name: "label / meta",
            values: "ReactNode",
            default: "—",
            does: "The first row, a unit or period beside it.",
          },
          {
            name: "value / visual",
            values: "ReactNode",
            default: "—",
            does: "The figure, and a small chart under it.",
          },
          {
            name: "children / detailLabel",
            values: "ReactNode / string",
            default: "— / the label",
            does: "More, under the fixed rows. A Tab stop with that name only while it scrolls.",
          },
          { name: "--lu-kpi-min", values: "CSS length", default: "180px", does: "The least width of a card." },
          ...ARIA_PROPS,
        ],
      },
    ],
  },
];

export const LIBRARY_EXPLORATIONS: readonly LibraryExploration[] = [
  {
    id: "dark-red-contrast",
    title: "Dark red contrast",
    lede: "The unified dark red (#f39a95 on #48282a) against the earlier pair (#f08f8a on #472b2d), on every dark look.",
  },
  {
    id: "toolbar-stability",
    title: "Toolbar stability",
    lede: "A dense ledger filter bar using every control, with a live readout of the largest box shift since load.",
  },
  {
    id: "charts",
    title: "Charts",
    lede: "A % of cap trend with a crosshair, 30-day sparkbars and zoned cap meters, drawn with the kit's patterns.",
  },
  {
    id: "tiling-dashboard",
    title: "Tiling dashboard",
    lede: "Five live panes on @n-uf/hypr-tiling under a toolbar of kit controls: resize, swap, collapse, group, fold.",
  },
];

/** The agent skill's page: its own entry under Overview, not a layer, a part or an exploration. */
export const LIBRARY_SKILL = {
  id: "skill",
  title: "Agent skill",
  lede: "The SKILL.md an AI agent loads to consume the kit in a host app, design and extend it, and develop and verify new elements.",
} as const;

export const SKILL_PATH = "/library/skill";

export type LibraryRoute =
  | { readonly kind: "home" }
  | { readonly kind: "skill" }
  | { readonly kind: "layer"; readonly layer: LibraryLayer }
  | { readonly kind: "part"; readonly layer: LibraryLayer; readonly part: LibraryPart }
  | { readonly kind: "exploration"; readonly exploration: LibraryExploration }
  | { readonly kind: "missing"; readonly path: string };

export function libraryPath(layer: LibraryLayerId, part?: string): string {
  return part ? `/library/${layer}/${part}` : `/library/${layer}`;
}

export function explorationPath(id: string): string {
  return `/library/explorations/${id}`;
}

/** The route for a pathname: `/` and `/library` are the index. */
export function libraryRouteOf(pathname: string): LibraryRoute {
  const parts = pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts.length === 0 || (parts.length === 1 && parts[0] === "library")) return { kind: "home" };
  if (parts[0] !== "library") return { kind: "missing", path: pathname };
  if (parts[1] === LIBRARY_SKILL.id)
    return parts.length === 2 ? { kind: "skill" } : { kind: "missing", path: pathname };
  if (parts[1] === "explorations") {
    if (parts.length === 2) return { kind: "home" };
    const exploration = LIBRARY_EXPLORATIONS.find((entry) => entry.id === parts[2]);
    return exploration && parts.length === 3
      ? { kind: "exploration", exploration }
      : { kind: "missing", path: pathname };
  }
  const layer = LIBRARY_LAYERS.find((entry) => entry.id === parts[1]);
  if (!layer) return { kind: "missing", path: pathname };
  if (parts.length === 2) return { kind: "layer", layer };
  const part = layer.parts.find((entry) => entry.id === parts[2]);
  return part && parts.length === 3 ? { kind: "part", layer, part } : { kind: "missing", path: pathname };
}

// ---------- search ----------

export type LibrarySearchKind = "page" | "layer" | "group" | "part" | "exploration";

/** One thing the search finds: a page, a layer, a group (opens its first part), a part or an exploration. */
export interface LibrarySearchEntry {
  readonly id: string;
  readonly kind: LibrarySearchKind;
  readonly title: string;
  /** Where it sits, e.g. "Controls · Choice". */
  readonly context: string;
  /** One line under the title. */
  readonly lede: string;
  readonly href: string;
}

/** Every entry, in catalogue order. */
export function librarySearchEntries(): readonly LibrarySearchEntry[] {
  const entries: LibrarySearchEntry[] = [
    {
      id: "page:overview",
      kind: "page",
      title: "Overview",
      context: "Library",
      lede: "Every layer, part and exploration.",
      href: "/library",
    },
    {
      id: "page:skill",
      kind: "page",
      title: LIBRARY_SKILL.title,
      context: "Library",
      lede: LIBRARY_SKILL.lede,
      href: SKILL_PATH,
    },
  ];
  for (const layer of LIBRARY_LAYERS) {
    entries.push({
      id: `layer:${layer.id}`,
      kind: "layer",
      title: layer.title,
      context: "Layer",
      lede: layer.lede,
      href: libraryPath(layer.id),
    });
    const groups = new Map<string, LibraryPart[]>();
    for (const part of layer.parts) {
      if (part.group) groups.set(part.group, [...(groups.get(part.group) ?? []), part]);
    }
    for (const [group, parts] of groups) {
      entries.push({
        id: `group:${layer.id}/${group}`,
        kind: "group",
        title: group,
        context: layer.title,
        lede: parts.map((part) => part.title).join(", "),
        href: libraryPath(layer.id, parts[0]!.id),
      });
    }
    for (const part of layer.parts) {
      entries.push({
        id: `part:${layer.id}/${part.id}`,
        kind: "part",
        title: part.title,
        context: part.group ? `${layer.title} · ${part.group}` : layer.title,
        lede: part.lede,
        href: libraryPath(layer.id, part.id),
      });
    }
  }
  for (const entry of LIBRARY_EXPLORATIONS) {
    entries.push({
      id: `exploration:${entry.id}`,
      kind: "exploration",
      title: entry.title,
      context: "Explorations",
      lede: entry.lede,
      href: explorationPath(entry.id),
    });
  }
  return entries;
}

/** What an empty query offers: the pages people jump to most. */
export const QUICK_JUMP_IDS: readonly string[] = [
  "page:overview",
  "page:skill",
  "part:foundations/tokens-matrix",
  "part:controls/select",
  "part:controls/date-input",
  "part:controls/look-menu",
  "exploration:charts",
  "exploration:tiling-dashboard",
];

const KIND_RANK: Readonly<Record<LibrarySearchKind, number>> = {
  part: 4,
  exploration: 4,
  page: 3,
  group: 2,
  layer: 1,
};

/**
 * The entries a query finds, best first. Every word of the query must appear in the title, the context or the lede;
 * a match in the title ranks above one in the context, and that above one in the lede. An empty query gives the quick
 * jumps.
 */
export function searchLibrary(
  entries: readonly LibrarySearchEntry[],
  query: string,
  limit = 12,
): readonly LibrarySearchEntry[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return QUICK_JUMP_IDS.map((id) => entries.find((entry) => entry.id === id)).filter(
      (entry): entry is LibrarySearchEntry => entry !== undefined,
    );
  }
  const phrase = words.join(" ");
  const scored: { entry: LibrarySearchEntry; score: number; index: number }[] = [];
  entries.forEach((entry, index) => {
    const title = entry.title.toLocaleLowerCase();
    const context = entry.context.toLocaleLowerCase();
    const lede = entry.lede.toLocaleLowerCase();
    let score = 0;
    for (const word of words) {
      if (title.startsWith(word)) score += 40;
      else if (new RegExp(`\\b${escapeRegExp(word)}`).test(title)) score += 30;
      else if (title.includes(word)) score += 20;
      else if (context.includes(word)) score += 10;
      else if (lede.includes(word)) score += 4;
      else return;
    }
    if (title === phrase) score += 100;
    else if (title.startsWith(phrase)) score += 50;
    scored.push({ entry, score: score * 10 + KIND_RANK[entry.kind], index });
  });
  return scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((item) => item.entry);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Every page the showcase has, for checks: the agent skill, then parts, then explorations. */
export function libraryPaths(): readonly string[] {
  return [
    SKILL_PATH,
    ...LIBRARY_LAYERS.flatMap((layer) => layer.parts.map((part) => libraryPath(layer.id, part.id))),
    ...LIBRARY_EXPLORATIONS.map((entry) => explorationPath(entry.id)),
  ];
}
