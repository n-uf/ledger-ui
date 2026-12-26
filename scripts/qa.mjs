// Headless checks of the /library showcase: contrast and nested-scope fidelity in all 20 look × theme × profile states,
// control stability (<= 0.5px), the popup tree (Escape, outside press, stacking, viewport clamp, reduced motion), tooltips
// (timing, nesting, touch, popups, a chart, every scope), popovers, modals, drawers and copying at four viewports, what
// measuring column widths leaves behind, the patterns (no inline style, contrast, seams, transitions, legends, scrubbing,
// KPI details), forced colors on all six component sheets, the S42 zero-scroll shell, zero console or page errors, and
// screenshots at four viewports.
//
// Usage:
//   node scripts/qa.mjs                            all checks and screenshots
//   node scripts/qa.mjs --smoke                    desktop & phone states, widgets and screenshots
//   node scripts/qa.mjs --shots                    screenshots only
//   node scripts/qa.mjs --part core|widgets|shots  one shard of the full suite
//
// It builds the showcase into apps/web/dist-qa (not dist, so `pnpm build` can run beside it) and serves it with
// `vite preview` on port 5446 (QA_PORT to change; never 5445, the operator's dev server). Screenshots go to
// /tmp/ledger-ui-qa/ (QA_OUT or OUT_DIR to change), the tiling, badge, table, tooltip, segmented and icon look menu ones
// with a JSON snapshot of their boxes and styles beside them. scripts/render-diff.mjs compares two such folders. To run
// it beside another checkout's: QA_PORT=5447 OUT_DIR=/tmp/ledger-ui-qa-mine node scripts/qa.mjs
//
// Browser: playwright-core from PLAYWRIGHT_CORE_PATH (its index.js or package directory), else from this repository's
// node_modules. Chromium from CHROMIUM_PATH, else the one playwright-core expects in its cache.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");
const webDir = join(root, "apps/web");
const PORT = Number(process.env.QA_PORT ?? 5446);
const OUT = process.env.QA_OUT ?? process.env.OUT_DIR ?? "/tmp/ledger-ui-qa";
const argv = process.argv.slice(2);
const args = new Set(argv);
const MODE = args.has("--shots") ? "shots" : args.has("--smoke") ? "smoke" : "full";
const VALID_PARTS = new Set(["all", "core", "widgets", "shots"]);
function parsePart(list) {
  let part = "all";
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i];
    if (arg === "--part") {
      const next = list[i + 1];
      if (!next || next.startsWith("-")) fail("missing value for --part (expected core, widgets, or shots)");
      part = next;
      i += 1;
    } else if (arg.startsWith("--part=")) {
      part = arg.slice("--part=".length);
    }
  }
  if (!VALID_PARTS.has(part)) fail(`unknown --part "${part}" (expected core, widgets, or shots)`);
  return part;
}
const PART = parsePart(argv);
const runPart = (part) => PART === "all" || PART === part;

if (PORT === 5445) fail("QA_PORT 5445 is the operator's dev server; pick another port");

const VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1024x768", width: 1024, height: 768 },
  { name: "390x844", width: 390, height: 844 },
  { name: "1280x560", width: 1280, height: 560 },
];
const SMOKE_VIEWPORTS = [VIEWPORTS[0], VIEWPORTS[2]];
const LOOKS = ["s2-paper", "s2-cool", "s2-ink", "s2-air", "s2-ice"];
const THEMES = ["light", "dark"];
const PROFILES = ["compact", "expressive"];
const SHIFT_LIMIT = 0.5;

const failures = [];
const passes = [];
function check(ok, name, detail = "") {
  if (ok) passes.push(name);
  else failures.push(`${name}${detail ? `: ${detail}` : ""}`);
  return ok;
}
function fail(message) {
  console.error(`qa: ${message}`);
  process.exit(2);
}

async function loadPlaywright() {
  const candidates = [];
  if (process.env.PLAYWRIGHT_CORE_PATH) {
    const p = resolve(process.env.PLAYWRIGHT_CORE_PATH);
    candidates.push(existsSync(p) && statSync(p).isDirectory() ? join(p, "index.js") : p);
  }
  try {
    candidates.push(createRequire(join(root, "package.json")).resolve("playwright-core"));
  } catch {}
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const mod = await import(pathToFileURL(file).href);
    return mod.chromium ? mod : mod.default;
  }
  fail(
    "playwright-core not found. Install it (pnpm add -D -w playwright-core && npx playwright-core install chromium) " +
      "or point PLAYWRIGHT_CORE_PATH at an installed copy's index.js.",
  );
}

/** Chromium from CHROMIUM_PATH, else playwright-core's own, else the newest headless shell in the Playwright cache. */
async function launch(pw) {
  if (process.env.CHROMIUM_PATH)
    return pw.chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
  try {
    return await pw.chromium.launch({ headless: true });
  } catch (error) {
    const caches = [
      ...(process.env.PLAYWRIGHT_BROWSERS_PATH ? [process.env.PLAYWRIGHT_BROWSERS_PATH] : []),
      join(homedir(), "Library/Caches/ms-playwright"),
      join(homedir(), ".cache/ms-playwright"),
    ];
    for (const cache of caches.filter((dir) => existsSync(dir))) {
      const shells = readdirSync(cache)
        .filter((name) => name.startsWith("chromium_headless_shell-"))
        .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
      for (const shell of shells) {
        for (const sub of readdirSync(join(cache, shell))) {
          const bin = join(cache, shell, sub, "chrome-headless-shell");
          if (existsSync(bin)) {
            console.log(`qa: playwright-core's Chromium is missing; using ${bin}`);
            return pw.chromium.launch({ headless: true, executablePath: bin });
          }
        }
      }
    }
    throw error;
  }
}

// Its own output folder, so a `pnpm build` running beside it never writes under the server.
const QA_DIST = "dist-qa";

async function startPreview() {
  execFileSync(join(webDir, "node_modules/.bin/vite"), ["build", "--logLevel", "error", "--outDir", QA_DIST], {
    cwd: webDir,
    stdio: "inherit",
  });
  const server = spawn(
    join(webDir, "node_modules/.bin/vite"),
    ["preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort", "--outDir", QA_DIST],
    { cwd: webDir, stdio: ["ignore", "pipe", "pipe"] },
  );
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  const base = `http://127.0.0.1:${PORT}`;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) fail(`vite preview exited: ${log}`);
    try {
      if ((await fetch(`${base}/library`)).ok) return { server, base };
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  server.kill();
  fail(`vite preview did not answer on ${base}: ${log}`);
}

// ---------- in-page helpers (serialized into the page) ----------

const PAGE_HELPERS = `
window.__qa = {
  parse(text) {
    let m = /^rgba?\\(\\s*([\\d.]+)[\\s,]+([\\d.]+)[\\s,]+([\\d.]+)(?:[\\s,/]+([\\d.]+%?))?\\s*\\)$/.exec(text.trim());
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : +m[4]];
    m = /^color\\(srgb\\s+([-\\d.e]+)\\s+([-\\d.e]+)\\s+([-\\d.e]+)(?:\\s*\\/\\s*([\\d.]+%?))?\\s*\\)$/.exec(text.trim());
    if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : +m[4]];
    return null;
  },
  lum(c) {
    const f = (v) => { v = Math.min(255, Math.max(0, v)) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  },
  ratio(a, b) {
    if (a[3] < 1) a = [a[0] * a[3] + b[0] * (1 - a[3]), a[1] * a[3] + b[1] * (1 - a[3]), a[2] * a[3] + b[2] * (1 - a[3]), 1];
    const x = this.lum(a), y = this.lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  },
  tokens(el, names) {
    const probe = document.createElement("span");
    probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
    el.appendChild(probe);
    const out = {};
    for (const n of names) { probe.style.color = "var(" + n + ")"; out[n] = this.parse(getComputedStyle(probe).color); }
    probe.remove();
    return out;
  },
  rect(el) { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; },
  rects(selector) { return [...document.querySelectorAll(selector)].map((el) => this.rect(el)); },
  // The rect of the <clipPath> that cuts a stretch of a bar, null for one that is not cut.
  clipOf(shape) {
    const id = /#([\\w-]+)/.exec(shape.getAttribute("clip-path") || "")?.[1];
    return (id && document.getElementById(id)?.querySelector("rect.lu-seg-clip")) || null;
  },
  // Where a rect of a chart is seen to start and end at rest, px: as painted, less what its clip cuts off. Its client rect
  // is the uncut one.
  span(shape) {
    const whole = shape.closest("svg").getBoundingClientRect().width;
    const px = (text) => (text.endsWith("%") ? (parseFloat(text) / 100) * whole : parseFloat(text));
    const reach = (rect) => {
      const from = px(rect.getAttribute("x") || "0");
      return [from, from + px(rect.getAttribute("width"))];
    };
    let [from, to] = reach(shape);
    const clip = this.clipOf(shape);
    if (clip) {
      const [start, end] = reach(clip);
      from = Math.max(from, start);
      to = Math.max(from, Math.min(to, end));
    }
    return { from, width: to - from, to };
  },
};
`;

// What the snapshot beside a shot holds: the parts that carry the layout, by a name that means the same in every build.
const SNAPSHOT_PARTS = [
  ["top", ".lab-top"],
  ["top item", ".lab-top > *"],
  ["main", ".lab-main"],
  ["nav", ".lab-nav-wrap"],
  ["title", ".lab-page h1"],
  ["toolbar", ".lab-tl-toolbar"],
  ["workspace tab", "[data-lab-ws-tab]"],
  ["pool toggle", "[data-pool-toggle]"],
  ["frame", ".lab-tl-frame"],
  ["status", ".lab-tl-status"],
  ["spine", ".lab-tl-spine, .lu-t-spine"],
  ["pane", "[data-pane]"],
  ["pane head", "[data-pane] .lu-panel-head"],
  ["pane label", "[data-pane] .lu-panel-head .lu-lbl"],
  ["pane body", ".lu-t-bodybox"],
  ["pane button", ".lu-t-btn"],
  ["pane grip", ".lu-t-grip"],
  ["pane state", "[data-demo-state]"],
  ["board", "[data-demo-board]"],
  ["badge", ".lu-env-badge"],
  ["badge bar", ".lab-env-bar"],
  ["badge bar item", ".lab-env-bar > *"],
  ["badge scope", ".lab-env-scope"],
  ["table", "table"],
  ["head cell", "th"],
  ["first row cell", "tbody tr:first-child > td"],
  ["sort glyph", ".lu-sg"],
  ["resize grip", ".lu-grip"],
  ["reset", ".lu-tbl-reset"],
  ["chip", ".lu-chip"],
  ["tooltip", ".lu-tip"],
  ["tooltip head", ".lu-tip-head"],
  ["tooltip text", ".lu-tip-grid span"],
  ["tooltip note", ".lu-tip-note"],
  ["tooltip trigger", '[data-specimen="tooltip"] .lu-btn'],
  ["look trigger", ".lu-look-btn"],
  ["look menu", ".lu-look-pop"],
  ["look menu footer", ".lu-look-footer"],
  ["segment", '[data-specimen="segmented"] .lu-seg-opt'],
];
const SNAPSHOT_STYLES = [
  "display",
  "visibility",
  "opacity",
  "color",
  "background-color",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-color",
  "border-bottom-color",
  "border-top-left-radius",
  "border-bottom-right-radius",
  "box-shadow",
  "filter",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-transform",
  "white-space",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "column-gap",
  "row-gap",
  "overflow-x",
  "overflow-y",
];

/** The page as laid out and styled now; scripts/render-diff.mjs compares two of these. */
function readSnapshot(page) {
  return page.evaluate(
    ({ parts, styles }) => {
      const round = (value) => Math.round(value * 100) / 100;
      const ID = ["data-pane", "data-demo-state", "data-lab-ws-tab", "data-pool-toggle", "data-lu-col", "data-tone"];
      const counts = new Map();
      // "pane head[accounts]", and "#2" for the second of a name.
      const nameOf = (part, el) => {
        const own = ID.map((name) => el.getAttribute(name)).find((value) => value);
        const inside = el.parentElement?.closest("[data-pane], [data-demo-state]");
        const owner = inside?.getAttribute("data-pane") ?? inside?.getAttribute("data-demo-state");
        const id = [owner, own].filter(Boolean).join(" ");
        const name = id ? `${part}[${id}]` : part;
        const nth = (counts.get(name) ?? 0) + 1;
        counts.set(name, nth);
        return nth === 1 ? name : `${name}#${nth}`;
      };
      const elements = {};
      for (const [part, selector] of parts) {
        for (const el of document.querySelectorAll(selector)) {
          const { x, y, w, h } = window.__qa.rect(el);
          const style = getComputedStyle(el);
          elements[nameOf(part, el)] = {
            rect: { x: round(x), y: round(y), w: round(w), h: round(h) },
            style: Object.fromEntries(styles.map((name) => [name, style.getPropertyValue(name)])),
          };
        }
      }
      const tables = {};
      for (const table of document.querySelectorAll("table")) {
        const heads = [...table.querySelectorAll("thead tr:last-child > *")];
        const label = (th) => th.getAttribute("data-lu-col") ?? th.textContent.trim();
        const drawn = (th) => th.getBoundingClientRect().width > 0 && getComputedStyle(th).visibility !== "hidden";
        tables[nameOf("columns", table)] = {
          shown: heads.filter(drawn).map(label),
          hidden: heads.filter((th) => !drawn(th)).map(label),
        };
      }
      const overflow = {};
      const flags = (el) => ({
        x: el.scrollWidth > el.clientWidth + 1,
        y: el.scrollHeight > el.clientHeight + 1,
      });
      overflow.page = flags(document.scrollingElement);
      for (const el of document.querySelectorAll(".lab *")) {
        const { overflowX, overflowY } = getComputedStyle(el);
        if (![overflowX, overflowY].some((value) => value === "auto" || value === "scroll")) continue;
        overflow[nameOf(`scroller .${el.classList[0] ?? el.localName}`, el)] = flags(el);
      }
      return { elements, tables, overflow };
    },
    { parts: SNAPSHOT_PARTS, styles: SNAPSHOT_STYLES },
  );
}

/** The snapshot once two in a row are the same, or null when the page never comes to rest. */
async function settledSnapshot(page) {
  let last = "";
  for (let i = 0; i < 30; i++) {
    const snapshot = await readSnapshot(page);
    const text = JSON.stringify(snapshot);
    if (text === last) return snapshot;
    last = text;
    await page.waitForTimeout(80);
  }
  return null;
}

const TOKENS = [
  "--ink",
  "--ink2",
  "--mute",
  "--panel",
  "--paper",
  "--tint",
  "--hair2",
  "--lu-ctl-line",
  "--lu-ctl-line-hover",
  "--lu-solid-line",
  "--lu-focus-ring",
  "--red",
  "--red-bg",
  "--teal",
  "--blue",
  "--solid",
  "--solid-ink",
  "--lu-grip",
  "--lu-env-proto-bg",
  "--lu-env-proto-fg",
  "--lu-env-preview-bg",
  "--lu-env-preview-fg",
  "--lu-env-live-bg",
  "--lu-env-live-fg",
  "--lu-tip-bg",
  "--lu-tip-line",
  "--lu-tip-ink",
  "--lu-tip-mute",
  "--lu-tip-accent",
  "--lu-tip-warn",
  "--lu-tip-danger",
];

async function setState(page, state) {
  await page.evaluate((s) => window.__LEDGER_LAB__.setState(s), state);
  await page.waitForTimeout(30);
}

async function go(page, path) {
  await page.evaluate((p) => window.__LEDGER_LAB__.navigate(p), path);
  // Past the page's enter transition, so measured boxes are at rest.
  await page.waitForTimeout(260);
}

async function maxShift(page, before, selector) {
  const after = await page.evaluate((s) => window.__qa.rects(s), selector);
  let worst = 0;
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const a = before[i];
    const b = after[i];
    if (!a || !b) return Number.POSITIVE_INFINITY;
    worst = Math.max(worst, Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h));
  }
  return worst;
}

// ---------- checks ----------

/** The measured --lu-grip contrast of every state, printed at the end. */
const gripRatios = [];
/** The tooltip's edge and text contrast of every state, the lowest printed at the end. */
const tipRatios = [];

async function checkContrastAndScopes(page, state) {
  const label = `${state.look}/${state.theme}/${state.profile}`;
  const result = await page.evaluate(
    ({ names, look, theme }) => {
      const qa = window.__qa;
      const rootT = qa.tokens(document.body, names);
      const r = (a, b) => (rootT[a] && rootT[b] ? qa.ratio(rootT[a], rootT[b]) : 0);
      const cell = document.querySelector(`[data-cell="${look}/${theme}"] [data-ledger-scope]`);
      const cellT = cell ? qa.tokens(cell, names) : null;
      let delta = cellT ? 0 : 999;
      if (cellT)
        for (const n of names) {
          const a = rootT[n],
            b = cellT[n];
          if (!a || !b) {
            delta = 999;
            continue;
          }
          for (let i = 0; i < 4; i++) delta = Math.max(delta, Math.abs(a[i] - b[i]) * (i === 3 ? 255 : 1));
        }
      const cellRatios = [...document.querySelectorAll("[data-ratios]")].map((el) =>
        JSON.parse(el.getAttribute("data-ratios")),
      );
      // Color parity with nuf-ui and Spendboard: the control rim is --hair2, the segmented switch sits on --panel and
      // the top bar paints nothing, so the warm --paper shows through.
      const rim = rootT["--lu-ctl-line"];
      const hair2 = rootT["--hair2"];
      const rimDelta = rim && hair2 ? Math.max(...[0, 1, 2].map((i) => Math.abs(rim[i] - hair2[i]))) : 999;
      const seg = document.querySelector(".lab-knobs .lu-seg");
      const segBg = seg ? qa.parse(getComputedStyle(seg).backgroundColor) : null;
      const panelT = rootT["--panel"];
      const segDelta = segBg && panelT ? Math.max(...[0, 1, 2].map((i) => Math.abs(segBg[i] - panelT[i]))) : 999;
      const topBg = getComputedStyle(document.querySelector(".lab-top")).backgroundColor;
      return {
        text: Math.min(r("--ink", "--panel"), r("--ink", "--paper")),
        mute: Math.min(r("--mute", "--panel"), r("--mute", "--paper")),
        hover: Math.min(r("--lu-ctl-line-hover", "--panel"), r("--lu-ctl-line-hover", "--paper")),
        ring: Math.min(r("--lu-focus-ring", "--panel"), r("--lu-focus-ring", "--paper")),
        red: r("--red", "--red-bg"),
        solid: r("--solid-ink", "--solid"),
        gripTint: r("--lu-grip", "--tint"),
        gripPanel: r("--lu-grip", "--panel"),
        tipLinePanel: r("--lu-tip-line", "--panel"),
        tipLinePaper: r("--lu-tip-line", "--paper"),
        tipText: Object.fromEntries(
          ["ink", "mute", "accent", "warn", "danger"].map((t) => [t, r(`--lu-tip-${t}`, "--lu-tip-bg")]),
        ),
        tipInk2: r("--ink2", "--lu-tip-bg"),
        rimDelta,
        segDelta,
        topBg,
        delta,
        cells: cellRatios,
        scheme: getComputedStyle(document.documentElement).colorScheme,
      };
    },
    { names: TOKENS, look: state.look, theme: state.theme },
  );
  check(result.text >= 4.5, `contrast text ${label}`, result.text.toFixed(2));
  check(result.mute >= 4.5, `contrast muted text ${label}`, result.mute.toFixed(2));
  check(result.solid >= 4.5, `contrast solid ${label}`, result.solid.toFixed(2));
  check(result.red >= 4.5, `contrast red chip ${label}`, result.red.toFixed(2));
  check(result.hover >= 3, `contrast control hover edge ${label}`, result.hover.toFixed(2));
  check(result.ring >= 3, `contrast focus ring ${label}`, result.ring.toFixed(2));
  check(result.gripTint >= 3, `contrast resize grip on --tint ${label}`, result.gripTint.toFixed(2));
  check(result.gripPanel >= 3, `contrast resize grip on --panel ${label}`, result.gripPanel.toFixed(2));
  gripRatios.push({ ...state, tint: result.gripTint, panel: result.gripPanel });
  check(result.tipLinePanel >= 3, `contrast tooltip edge on --panel ${label}`, result.tipLinePanel.toFixed(2));
  check(result.tipLinePaper >= 3, `contrast tooltip edge on --paper ${label}`, result.tipLinePaper.toFixed(2));
  for (const [name, ratio] of Object.entries({ ...result.tipText, "--ink2": result.tipInk2 })) {
    check(ratio >= 4.5, `contrast tooltip ${name} ${label}`, ratio.toFixed(2));
  }
  tipRatios.push({ ...state, panel: result.tipLinePanel, paper: result.tipLinePaper, ...result.tipText });
  check(result.rimDelta <= 1, `control rim equals --hair2 ${label}`, `max channel delta ${result.rimDelta.toFixed(2)}`);
  check(
    result.segDelta <= 1,
    `segmented background equals --panel ${label}`,
    `max channel delta ${result.segDelta.toFixed(2)}`,
  );
  check(result.topBg === "rgba(0, 0, 0, 0)", `top bar paints nothing ${label}`, result.topBg);
  check(result.delta <= 1, `nested scope fidelity ${label}`, `max channel delta ${result.delta.toFixed(2)}`);
  check(result.scheme === state.theme, `color-scheme ${label}`, result.scheme);
  const worstCell = Math.min(
    ...result.cells.map((c) =>
      Math.min(c.text / 4.5, c.mute / 4.5, c.hover / 3, c.focus / 3, c.red / 4.5, c.solid / 4.5, c.rim <= 1 ? 1 : 0),
    ),
  );
  check(result.cells.length === 10 && worstCell >= 1, `matrix cells pass ${label}`, `${result.cells.length} cells`);
}

// The widest move of any box between two readings of the same selectors: x, y, width, height.
function worstDelta(a, b) {
  if (a.length !== b.length || a.length === 0) return Number.POSITIVE_INFINITY;
  let worst = 0;
  for (let i = 0; i < a.length; i++)
    worst = Math.max(
      worst,
      Math.abs(a[i].x - b[i].x),
      Math.abs(a[i].y - b[i].y),
      Math.abs(a[i].w - b[i].w),
      Math.abs(a[i].h - b[i].h),
    );
  return worst;
}

// Every Segmented toggle keeps its outer width and its thumb's width while the choice moves, and the thumb sits under
// the choice to the subpixel.
async function checkToggleWidths(page, label) {
  const toggles = [
    { name: "profile switch", path: "/library/foundations/tokens-matrix", strip: ".lab-knobs .lu-seg" },
    { name: "look strip", path: "/library/controls/segmented", strip: ".lab-top .lab-look-seg" },
    { name: "segmented specimen", path: "/library/controls/segmented", strip: '[data-specimen="segmented"] .lu-seg' },
  ];
  for (const toggle of toggles) {
    await go(page, toggle.path);
    const strip = page.locator(toggle.strip).first();
    const options = strip.getByRole("radio");
    const count = await options.count();
    const readStrip = () =>
      page.evaluate((s) => {
        const el = document.querySelector(s);
        const thumb = el.querySelector(".lu-seg-thumb").getBoundingClientRect();
        const on = el.querySelector('.lu-seg-opt[data-state="on"]').getBoundingClientRect();
        const outer = el.getBoundingClientRect();
        return {
          outer: outer.width,
          thumb: thumb.width,
          under: Math.max(Math.abs(thumb.x - on.x), Math.abs(thumb.width - on.width)),
        };
      }, toggle.strip);
    const initial = await readStrip();
    // End on the option it started on, so the state under test is left as found.
    const startIndex = await options.evaluateAll((els) =>
      els.findIndex((el) => el.getAttribute("aria-checked") === "true"),
    );
    let worstOuter = 0;
    let worstThumb = 0;
    let worstUnder = initial.under;
    for (const index of [...Array(count).keys(), Math.max(0, startIndex)]) {
      await options.nth(index).click();
      await page.waitForTimeout(260);
      const read = await readStrip();
      worstOuter = Math.max(worstOuter, Math.abs(read.outer - initial.outer));
      worstThumb = Math.max(worstThumb, Math.abs(read.thumb - initial.thumb));
      worstUnder = Math.max(worstUnder, read.under);
    }
    check(count >= 2, `${toggle.name} has options ${label}`, String(count));
    check(worstOuter <= SHIFT_LIMIT, `${toggle.name} outer width constant ${label}`, `${worstOuter.toFixed(2)}px`);
    check(worstThumb <= SHIFT_LIMIT, `${toggle.name} thumb width constant ${label}`, `${worstThumb.toFixed(2)}px`);
    check(worstUnder <= SHIFT_LIMIT, `${toggle.name} thumb under the choice ${label}`, `${worstUnder.toFixed(2)}px`);
  }
}

// The floating sidebar sits on the right: beside the content on a desktop (18px from the viewport edge, as the top
// bar's right edge), docked flush to the right edge as a drawer on a phone.
async function checkNavGeometry(page, viewportLabel, narrow) {
  await go(page, "/library/controls/segmented");
  if (narrow) {
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.waitForTimeout(320);
  }
  const g = await page.evaluate(() => {
    const nav = document.querySelector(".lab-nav-wrap").getBoundingClientRect();
    const main = document.querySelector(".lab-main").getBoundingClientRect();
    return { navLeft: nav.left, navRight: nav.right, mainRight: main.right, inner: innerWidth };
  });
  if (narrow) {
    const gap = Math.abs(g.inner - g.navRight);
    check(gap <= 1, `nav drawer docked to the right edge ${viewportLabel}`, `${gap.toFixed(2)}px`);
    await page.getByRole("button", { name: "Close navigation" }).first().click();
    await page.waitForTimeout(320);
  } else {
    check(
      g.navLeft >= g.mainRight - 1,
      `sidebar right of the content ${viewportLabel}`,
      `${g.navLeft} >= ${g.mainRight}`,
    );
    const gap = g.inner - g.navRight;
    check(Math.abs(gap - 18) <= 1, `sidebar 18px from the right edge ${viewportLabel}`, `${gap.toFixed(2)}px`);
    // The top bar reads left to right: Look + Theme, then the brand, then the search straight above the sidebar.
    const t = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return {
        look: r(".lab-top .lab-look-picker"),
        theme: r(".lab-top .lab-theme-btn"),
        brand: r(".lab-top .lab-brand"),
        search: r(".lab-top .lab-search-btn"),
        nav: r(".lab-nav-wrap"),
      };
    });
    check(
      t.theme.right < t.look.left && t.look.right < t.brand.left,
      `top bar: Theme, then Look, then the brand ${viewportLabel}`,
      `theme ${t.theme.right.toFixed(1)} < look ${t.look.left.toFixed(1)}..${t.look.right.toFixed(1)} < brand ${t.brand.left.toFixed(1)}`,
    );
    check(
      t.brand.left - t.look.right >= 40,
      `top bar: at least 40px of spacer between Look and the brand ${viewportLabel}`,
      `${(t.brand.left - t.look.right).toFixed(1)}px`,
    );
    check(t.brand.right < t.search.left, `top bar: brand left of the search ${viewportLabel}`);
    const dl = Math.abs(t.search.left - t.nav.left);
    const dr = Math.abs(t.search.right - t.nav.right);
    const dw = Math.abs(t.search.width - t.nav.width);
    check(
      dl <= 1 && dr <= 1 && dw <= 1,
      `search aligned above the sidebar ${viewportLabel}`,
      `left ${dl.toFixed(2)} right ${dr.toFixed(2)} width ${dw.toFixed(2)}`,
    );
  }
  if (narrow) {
    const fit = await page.evaluate(() => {
      const bar = document.querySelector(".lab-top");
      const kids = [...bar.children].filter(
        (el) => getComputedStyle(el).display !== "none" && el.getBoundingClientRect().width > 0,
      );
      return {
        overflow: bar.scrollWidth - bar.clientWidth,
        right: Math.max(...kids.map((el) => el.getBoundingClientRect().right)),
        inner: innerWidth,
        brandVisible: getComputedStyle(document.querySelector(".lab-brand")).display !== "none",
      };
    });
    check(
      fit.overflow <= 0 && fit.right <= fit.inner && fit.brandVisible,
      `top bar fits without overflow, brand mark visible ${viewportLabel}`,
      JSON.stringify(fit),
    );
  }
}

// The showcase's top bar: across all 5 looks × 2 profiles × 2 themes its search trigger, Look select and theme toggle
// never move or resize, and neither does clicking any of them.
const TOP_BAR = ".lab-top .lab-theme-btn, .lab-top .lab-look-picker, .lab-top .lab-search-btn";

async function checkTopBarStability(page, viewportLabel) {
  const sel = TOP_BAR;
  await go(page, "/library/controls/segmented");
  await setState(page, { look: "s2-paper", theme: "light", profile: "compact" });
  await page.waitForTimeout(260);
  const base = await page.evaluate((s) => window.__qa.rects(s), sel);
  check(base.length === 3, `top bar controls present ${viewportLabel}`, String(base.length));
  let worst = 0;
  let worstAt = "";
  for (const theme of THEMES)
    for (const look of LOOKS)
      for (const profile of ["expressive", "compact"]) {
        await setState(page, { look, theme, profile });
        await page.waitForTimeout(260);
        const now = await page.evaluate((s) => window.__qa.rects(s), sel);
        const delta = worstDelta(base, now);
        if (delta > worst) {
          worst = delta;
          worstAt = `${look}/${theme}/${profile}`;
        }
      }
  check(
    worst <= SHIFT_LIMIT,
    `top bar stable across looks × profiles ${viewportLabel}`,
    `${worst.toFixed(2)}px at ${worstAt}`,
  );
  // The theme toggle: one click each way from Light, its name and pressed state following.
  await setState(page, { look: "s2-paper", theme: "light", profile: "compact" });
  await page.waitForTimeout(260);
  const toggle = page.locator(".lab-top .lab-theme-btn");
  for (const expected of ["dark", "light"]) {
    await toggle.click();
    await page.waitForTimeout(260);
    const state = await page.evaluate(() => ({
      theme: window.__LEDGER_LAB__.getState().theme,
      pressed: document.querySelector(".lab-top .lab-theme-btn").getAttribute("aria-pressed"),
      label: document.querySelector(".lab-top .lab-theme-btn").getAttribute("aria-label"),
    }));
    check(
      state.theme === expected &&
        state.pressed === String(expected === "dark") &&
        state.label === (expected === "dark" ? "Switch to Light" : "Switch to Dim"),
      `theme toggle: one click to ${expected} ${viewportLabel}`,
      JSON.stringify(state),
    );
    const now = await page.evaluate((s) => window.__qa.rects(s), sel);
    check(worstDelta(base, now) <= SHIFT_LIMIT, `top bar stable after toggling to ${expected} ${viewportLabel}`);
  }
  // The Look picker: a strip on a wide bar (one click per look), a select on a narrow one (two clicks), every look,
  // ending on the first.
  const lookStrip = page.locator(".lab-top .lab-look-seg");
  const lookSelect = page.locator(".lab-top .lab-look-select");
  const isStrip = (await lookStrip.count()) === 1;
  check(
    isStrip !== ((await lookSelect.count()) === 1),
    `exactly one Look control is mounted ${viewportLabel}`,
    `strip ${await lookStrip.count()}, select ${await lookSelect.count()}`,
  );
  let worstLook = 0;
  for (const label of ["Black ink", "Soft air", "Ice", "Cool hairline", "Warm paper"]) {
    if (isStrip) {
      await lookStrip.getByRole("radio", { name: label, exact: true }).click();
    } else {
      await lookSelect.click();
      await page.waitForTimeout(80);
      await page.getByRole("option", { name: label, exact: true }).click();
    }
    await page.waitForTimeout(260);
    worstLook = Math.max(worstLook, worstDelta(base, await page.evaluate((s) => window.__qa.rects(s), sel)));
  }
  check(
    (await page.evaluate(() => window.__LEDGER_LAB__.getState().look)) === "s2-paper",
    `look picker picks ${isStrip ? "in one click" : "in two clicks"} ${viewportLabel}`,
  );
  check(worstLook <= SHIFT_LIMIT, `top bar stable choosing every look ${viewportLabel}`, `${worstLook.toFixed(2)}px`);
}

// ⌘K / Ctrl+K and / open the search; typing filters live; arrows move; Enter goes there and closes; Escape closes and
// gives focus back.
async function checkSearch(page, label) {
  await go(page, "/library/controls/segmented");
  const dialog = page.locator('.lab-search-pop[role="dialog"]');
  await page.locator(".lab-main h1").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.waitForTimeout(220);
  check(
    (await dialog.count()) === 1 &&
      (await page.evaluate(() => document.activeElement?.classList.contains("lab-search-input"))),
    `search opens on Ctrl/⌘K with focus in the field ${label}`,
  );
  const quick = await page.locator(".lab-search-opt").count();
  check(quick >= 5, `search offers quick jumps when empty ${label}`, String(quick));
  await page.keyboard.type("date");
  await page.waitForTimeout(60);
  const titles = await page.locator(".lab-search-opt-title").allTextContents();
  check(titles[0] === "Date input", `search filters live ${label}`, titles.slice(0, 3).join(" | "));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  const active = await page.locator(".lab-search-opt[data-active] .lab-search-opt-title").textContent();
  check(active === "Date input", `search arrows move the highlight ${label}`, String(active));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(260);
  check(
    (await page.evaluate(() => window.__LEDGER_LAB__.getState().path)) === "/library/controls/date-input" &&
      (await dialog.count()) === 0,
    `search Enter navigates and closes ${label}`,
  );
  // "/" outside a field opens it; Escape closes it and gives focus back to the trigger it was opened from.
  await page.locator(".lab-top .lab-search-btn").focus();
  await page.keyboard.press("/");
  await page.waitForTimeout(220);
  check((await dialog.count()) === 1, `search opens on / ${label}`);
  await page.keyboard.type("toolbar");
  await page.waitForTimeout(60);
  const found = await page.locator(".lab-search-opt-title").allTextContents();
  check(found.includes("Toolbar stability"), `search finds an exploration ${label}`, found.join(" | "));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(260);
  check(
    (await dialog.count()) === 0 &&
      (await page.evaluate(() => document.activeElement?.classList.contains("lab-search-btn"))),
    `search Escape closes and returns focus ${label}`,
  );
  // A click on the trigger opens it with focus in the field too.
  await page.locator(".lab-top .lab-search-btn").click();
  await page.waitForTimeout(220);
  check(
    await page.evaluate(() => document.activeElement?.classList.contains("lab-search-input")),
    `search opened by a click focuses the field ${label}`,
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(220);
  // The new explorations are found by name.
  for (const [query, title] of [
    ["charts", "Charts"],
    ["tiling dash", "Tiling dashboard"],
  ]) {
    await page.keyboard.press("ControlOrMeta+k");
    await page.waitForTimeout(200);
    await page.keyboard.type(query);
    await page.waitForTimeout(60);
    const first = await page.locator(".lab-search-opt-title").first().textContent();
    check(first === title, `search finds ${title} ${label}`, String(first));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(220);
  }
  // "/" typed into a text field stays a character.
  await go(page, "/library/controls/date-input");
  const field = page.locator('[data-specimen="date-input"] .lu-date-input').first();
  await field.click();
  await page.keyboard.press("/");
  await page.waitForTimeout(120);
  check((await dialog.count()) === 0, `/ in a text field does not open search ${label}`);
  await page.keyboard.press("Escape");
}

// The agent skill: /SKILL.md served raw, the /library/skill page (both views, no overflow, a copy button that keeps its
// width), and the search finding it.
async function checkSkill(page, base, label) {
  const raw = await fetch(`${base}/SKILL.md`);
  const text = await raw.text();
  check(raw.status === 200, `/SKILL.md answers 200 ${label}`, String(raw.status));
  check(
    (raw.headers.get("content-type") ?? "").startsWith("text/markdown"),
    `/SKILL.md is served as markdown ${label}`,
    String(raw.headers.get("content-type")),
  );
  check(/^---\n(?:[\s\S]*?\n)?name: ledger-ui\n/.test(text), `/SKILL.md has the ledger-ui frontmatter ${label}`);

  await go(page, "/library/skill");
  await page.locator(".lab-skill-stage").waitFor({ timeout: 5000 });
  check((await page.locator(".lab-page h1").textContent()) === "Agent skill", `skill page renders ${label}`);
  check(
    (await page.locator('[data-skill-card]:not([data-skill-card="install"])').count()) === 3,
    `skill playbook has the three workflow cards ${label}`,
  );
  const overflow = () =>
    page.evaluate(() => {
      const main = document.querySelector(".lab-main");
      return { x: main.scrollWidth - main.clientWidth, doc: document.scrollingElement.scrollWidth - innerWidth };
    });
  let o = await overflow();
  check(o.x <= 1 && o.doc <= 0, `skill playbook has no horizontal overflow ${label}`, JSON.stringify(o));

  // The copy button keeps its box through a click and its revert (<= 0.5px), and puts the exact file on the clipboard.
  try {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  } catch {}
  const copy = page.getByRole("button", { name: "Copy SKILL.md" });
  const before = await page.evaluate(() => window.__qa.rects(".lab-skill-copy"));
  await copy.click();
  await page.waitForTimeout(120);
  const during = await page.evaluate(() => ({
    rects: window.__qa.rects(".lab-skill-copy"),
    copied: document.querySelector(".lab-skill-copy")?.hasAttribute("data-copied") ?? false,
    label: document.querySelector(".lab-skill-copy")?.textContent?.trim(),
  }));
  const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => null));
  if (clip !== null) {
    check(during.copied, `skill copy button shows Copied ${label}`, String(during.label));
    check(
      clip === text,
      `skill copy puts the exact SKILL.md on the clipboard ${label}`,
      `${clip.length} vs ${text.length}`,
    );
  }
  const copyShift = worstDelta(before, during.rects);
  check(
    copyShift <= SHIFT_LIMIT,
    `skill copy button width and position stay put on click ${label}`,
    `${copyShift.toFixed(2)}px`,
  );
  await page.waitForTimeout(1800);
  const reverted = await page.evaluate(() => window.__qa.rects(".lab-skill-copy"));
  const revertShift = worstDelta(before, reverted);
  check(
    revertShift <= SHIFT_LIMIT,
    `skill copy button stays put when Copied reverts ${label}`,
    `${revertShift.toFixed(2)}px`,
  );

  // The raw view: the exact file, in a box that scrolls on its own; switching views moves neither the toggle nor the button.
  const toggle = await page.evaluate(() => window.__qa.rects(".lab-skill-copy, .lab-skill-open, .lab-knobs .lu-seg"));
  await page.getByRole("radio", { name: "Raw SKILL.md" }).click();
  await page.waitForTimeout(260);
  const shown = await page.locator('[data-skill-view="raw"]').textContent();
  check(shown === text, `skill raw view shows the exact SKILL.md ${label}`, `${shown?.length} vs ${text.length}`);
  const toggled = await page.evaluate(() => window.__qa.rects(".lab-skill-copy, .lab-skill-open, .lab-knobs .lu-seg"));
  const toggleShift = worstDelta(toggle, toggled);
  check(toggleShift <= SHIFT_LIMIT, `skill view toggle keeps the controls put ${label}`, `${toggleShift.toFixed(2)}px`);
  o = await overflow();
  check(o.x <= 1 && o.doc <= 0, `skill raw view has no horizontal overflow ${label}`, JSON.stringify(o));
  const link = await page.locator(".lab-skill-open").getAttribute("href");
  check(link === "/SKILL.md", `skill page links to /SKILL.md ${label}`, String(link));
  await page.getByRole("radio", { name: "Playbook" }).click();
  await page.waitForTimeout(200);

  // Search finds it by name and by what it is about.
  for (const query of ["skill", "agent", "design", "develop", "consume"]) {
    await page.locator(".lab-main h1").click();
    await page.keyboard.press("ControlOrMeta+k");
    await page.waitForTimeout(200);
    await page.keyboard.type(query);
    await page.waitForTimeout(80);
    const titles = await page.locator(".lab-search-opt-title").allTextContents();
    check(titles.includes("Agent skill"), `search "${query}" finds Agent skill ${label}`, titles.join(" | "));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(220);
  }
  // The sidebar lists it right under Overview, and the layers stay the five of the kit.
  const nav = await page.evaluate(() =>
    [...document.querySelectorAll(".lab-nav > a")].map((a) => a.textContent.trim()),
  );
  check(
    nav[0] === "Overview" && nav[1] === "Agent skill",
    `sidebar lists Agent skill under Overview ${label}`,
    nav.join(" | "),
  );
}

async function checkStability(page, label) {
  // Select: value change, open and close, dirty and invalid.
  await go(page, "/library/controls/select");
  await page.evaluate(() => window.__LEDGER_LAB__.resetKnobs());
  const sel = '[data-specimen="select"] .lu-sel, [data-specimen="select"] [data-sibling]';
  let before = await page.evaluate((s) => window.__qa.rects(s), sel);
  const trigger = page.locator('[data-specimen="select"] .lu-sel').first();
  // By index: n-uf Burst 0, n-uf Fleet 1, n-uf Edge 2, Local 3, Legacy pool 4 (disabled), Ice 5.
  for (const index of [4, 0, 2, 3, 5]) {
    await trigger.click();
    await page.waitForTimeout(40);
    const el = page.locator(`[role="listbox"] [data-index="${index}"]`);
    if (index === 4) {
      await el.click({ force: true });
      await page.keyboard.press("Escape");
    } else await el.click();
    await page.waitForTimeout(160);
  }
  await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("select", { dirty: true, invalid: true }));
  await page.waitForTimeout(40);
  check((await maxShift(page, before, sel)) <= SHIFT_LIMIT, `select stable ${label}`);
  check(
    (await page.locator('[data-specimen="select"] .lu-sel').first().getAttribute("data-value")) === "ice",
    `select picks and skips disabled ${label}`,
  );

  await checkToggleWidths(page, label);

  // Segmented: every option.
  await go(page, "/library/controls/segmented");
  const seg = '[data-specimen="segmented"] .lu-seg-opt, [data-specimen="segmented"] [data-sibling]';
  before = await page.evaluate((s) => window.__qa.rects(s), seg);
  for (const name of ["Day", "Week", "Quarter", "Year", "Month"]) {
    await page.getByRole("radio", { name, exact: true }).first().click();
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(200);
  check((await maxShift(page, before, seg)) <= SHIFT_LIMIT, `segmented stable ${label}`);
  const thumb = await page.evaluate(() => {
    const t = document.querySelector('[data-specimen="segmented"] .lu-seg-thumb').getBoundingClientRect();
    const on = document
      .querySelector('[data-specimen="segmented"] .lu-seg-opt[data-state="on"]')
      .getBoundingClientRect();
    return Math.max(Math.abs(t.x - on.x), Math.abs(t.width - on.width));
  });
  check(thumb <= 1, `segmented thumb under the choice ${label}`, thumb.toFixed(2));

  // Checkbox.
  await go(page, "/library/controls/checkbox");
  const cb = '[data-specimen="checkbox"] .lu-cb';
  before = await page.evaluate((s) => window.__qa.rects(s), cb);
  for (const name of ["Include fixed fees", "Show estimates", "All pools", "n-uf Edge"]) {
    await page.getByLabel(name, { exact: true }).first().click();
  }
  await page.evaluate(() =>
    window.__LEDGER_LAB__.setKnobs("checkbox", { dirty: true, invalid: true, indeterminate: true }),
  );
  await page.waitForTimeout(40);
  check((await maxShift(page, before, cb)) <= SHIFT_LIMIT, `checkbox stable ${label}`);
  const box = await page.evaluate(() => window.__qa.rect(document.querySelector(".lu-cb-box")));
  check(Math.abs(box.w - 15) < 0.01 && Math.abs(box.h - 15) < 0.01, `checkbox box 15x15 ${label}`);

  // Date input: open, step months, pick, clear.
  await go(page, "/library/controls/date-input");
  const di = '[data-specimen="date-input"] .lu-date, [data-specimen="date-input"] [data-sibling]';
  before = await page.evaluate((s) => window.__qa.rects(s), di);
  await page.getByRole("button", { name: "Choose date" }).first().click();
  await page.waitForTimeout(60);
  const heights = [];
  for (let i = 0; i < 4; i++) {
    heights.push(
      await page.evaluate(() => document.querySelector(".lu-cal-grid")?.getBoundingClientRect().height ?? -1),
    );
    await page.getByRole("button", { name: "Next month" }).click();
  }
  check(new Set(heights.map((h) => h.toFixed(1))).size === 1 && heights[0] > 0, `calendar height fixed ${label}`);
  check((await page.locator(".lu-cal-cell").count()) === 42, `calendar has 42 cells ${label}`);
  await page.locator(".lu-cal-cell:not([data-outside])").nth(14).click();
  await page.waitForTimeout(60);
  await page.getByRole("button", { name: "Clear date" }).click();
  await page.waitForTimeout(40);
  check((await maxShift(page, before, di)) <= SHIFT_LIMIT, `date input stable ${label}`);

  // Toolbar: every control, then the page's own readout, once the meter has taken its first measurement.
  await go(page, "/library/explorations/toolbar-stability");
  await page.locator('[data-toolbar][data-settled="true"]').waitFor({ timeout: 3000 });
  const bar = page.locator("[data-toolbar]");
  await bar.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: "Failed" }).click();
  await bar.getByRole("radio", { name: "Quarter" }).click();
  await bar.getByLabel("Fixed fees").click();
  await bar.getByRole("button", { name: "Choose month" }).click();
  await page.waitForTimeout(60);
  await page.keyboard.press("Escape");
  await bar.getByRole("combobox", { name: "Project" }).click();
  await page.getByRole("option", { name: "hypr-tiling" }).click();
  await page.waitForTimeout(250);
  const shift = Number(await page.locator("[data-shift-max]").getAttribute("data-shift-max"));
  check(shift <= SHIFT_LIMIT, `toolbar stable ${label}`, `${shift}px`);
}

// ---------- environment badge, live draft and data table ----------

// Every badge as painted: the page's own three tones and those in the ten nested scopes read at 4.5:1 or better, are
// 20px tall with no border, and a badge that changes its tone keeps its box.
async function checkEnvBadges(page, label) {
  await go(page, "/library/chrome/env-badge");
  await page.evaluate(() => window.__LEDGER_LAB__.resetKnobs("env-badge"));
  const badges = await page.evaluate(() =>
    [...document.querySelectorAll('[data-specimen="env-badge"] :not(.lab-env-room) > .lu-env-badge')].map((el) => {
      const style = getComputedStyle(el);
      const before = window.__qa.rect(el);
      const tone = el.getAttribute("data-tone");
      let shift = 0;
      for (const other of ["proto", "preview", "live"]) {
        el.setAttribute("data-tone", other);
        const now = window.__qa.rect(el);
        for (const side of ["x", "y", "w", "h"]) shift = Math.max(shift, Math.abs(now[side] - before[side]));
      }
      el.setAttribute("data-tone", tone);
      const [fg, bg] = [window.__qa.parse(style.color), window.__qa.parse(style.backgroundColor)];
      const ratio = fg && bg && bg[3] === 1 ? window.__qa.ratio(fg, bg) : 0;
      return { ratio, h: before.h, b: style.borderWidth, shift };
    }),
  );
  check(badges.length >= 40, `environment badges present ${label}`, String(badges.length));
  const worst = Math.min(...badges.map((b) => b.ratio));
  check(worst >= 4.5, `contrast environment badges ${label}`, worst.toFixed(2));
  check(
    badges.every((b) => Math.abs(b.h - 20) <= 0.01 && b.b === "0px"),
    `environment badges are 20px tall with no border ${label}`,
  );
  const shift = Math.max(...badges.map((b) => b.shift));
  check(shift <= SHIFT_LIMIT, `environment badge keeps its box in every tone ${label}`, `${shift.toFixed(2)}px`);

  // The page's own controls, pressed: whatever the badge says, the words beside it and the controls stay where they are.
  const still = ".lab-env-bar > strong, .lab-env-bar > .lab-muted, .lab-knobs .lu-seg-opt, .lab-knobs .lu-cb";
  const start = await page.evaluate((s) => window.__qa.rects(s), still);
  const words = await page.locator(".lab-env-bar > strong, .lab-env-bar > .lab-muted").allTextContents();
  const own = page.locator(".lab-knobs").getByLabel("Own copy", { exact: true });
  const said = [];
  let moved = 0;
  for (const copy of ["default", "own"]) {
    if (copy === "own") await own.click();
    for (const tone of ["Proto", "Preview", "Live"]) {
      await page.locator('[aria-labelledby="env-tone"]').getByRole("radio", { name: tone, exact: true }).click();
      await page.waitForTimeout(30);
      said.push(await page.locator(".lab-env-slot > .lu-env-badge").textContent());
      moved = Math.max(moved, await maxShift(page, start, still));
    }
  }
  check(
    words.join() === "Ledger,December 2026" && said.join() === "PROTO,PREVIEW,LIVE,Sketch,Fixture,Main",
    `Tone and Own copy change the badge in the bar ${label}`,
    `${words.join()} beside ${said.join()}`,
  );
  check(moved <= SHIFT_LIMIT, `Ledger and December 2026 stay put beside every badge ${label}`, `${moved.toFixed(2)}px`);
  await page.evaluate(() => window.__LEDGER_LAB__.resetKnobs("env-badge"));
}

// The prop table on a phone: a block of labelled lines per prop, nothing to scroll sideways, every text wrapped in full.
async function checkPhoneProps(page, label) {
  await go(page, "/library/chrome/tiling-chrome");
  const got = await page.evaluate(() => {
    const wrap = document.querySelector(".lab-table-wrap");
    const cells = [...wrap.querySelectorAll(".lab-props tbody td")];
    const edge = wrap.getBoundingClientRect().right;
    return {
      cells: cells.length,
      overflow: wrap.scrollWidth - wrap.clientWidth,
      outside: cells.filter((td) => td.scrollWidth > td.clientWidth || td.getBoundingClientRect().right > edge).length,
      nowrap: cells.filter((td) => getComputedStyle(td).whiteSpace !== "normal").length,
      narrowest: Math.min(...cells.map((td) => td.getBoundingClientRect().width)),
      // More than one line of text: 1.5 lines is past any rounding.
      wrapped: cells.filter((td) => {
        const range = document.createRange();
        range.selectNodeContents(td);
        return range.getBoundingClientRect().height > 1.5 * Number.parseFloat(getComputedStyle(td).fontSize) * 1.3;
      }).length,
      labels: [...new Set(cells.map((td) => getComputedStyle(td, "::before").content))].join(),
    };
  });
  check(got.cells >= 32 && got.overflow <= 0, `prop table does not scroll sideways ${label}`, JSON.stringify(got));
  check(
    got.outside === 0 && got.nowrap === 0 && got.wrapped >= 4 && got.narrowest >= 280,
    `prop cells wrap and stay whole ${label}`,
    JSON.stringify(got),
  );
  check(got.labels === '"Prop","Values","Default","Does"', `prop cells name their column ${label}`, got.labels);
}

const CHROME = '[data-specimen="tiling-chrome"]';
const BOARD = "[data-demo-board]";

async function openTilingChrome(page) {
  await go(page, "/library/chrome/tiling-chrome");
  await page.evaluate(() => window.__LEDGER_LAB__.resetKnobs("tiling-chrome"));
  await page.locator(`${BOARD} .lu-t-pane`).first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(260);
}

// The pane buttons and the grip in one state: every icon reads at 3:1 on what is behind it, a head alone is exactly the
// collapsed height the renderer is told, and the kit's layer wins over the renderer's own `@layer base`.
async function checkPaneButtons(page, label) {
  await openTilingChrome(page);
  const got = await page.evaluate(
    ({ root, board }) => {
      const qa = window.__qa;
      const behind = (el) => {
        for (let at = el; at; at = at.parentElement) {
          const bg = qa.parse(getComputedStyle(at).backgroundColor);
          if (bg && bg[3] === 1) return bg;
        }
        return [255, 255, 255, 1];
      };
      const parts = [...document.querySelectorAll(`${root} [data-demo-state] .lu-t-btn, ${root} .lu-t-grip`)];
      const icons = parts
        .filter((el) => el.getAttribute("aria-disabled") !== "true")
        .map((el) => ({
          name: el.getAttribute("aria-label") ?? el.className,
          ratio: qa.ratio(qa.parse(getComputedStyle(el).color), behind(el)),
        }));
      const t = qa.tokens(document.querySelector(board), ["--ink", "--ink2", "--mute", "--tint", "--panel"]);
      const style = getComputedStyle(document.documentElement);
      const px = (name) => Number.parseFloat(style.getPropertyValue(name));
      const config = JSON.parse(document.querySelector("[data-demo-config]").dataset.demoConfig);
      const cards = [...document.querySelectorAll(`${root} [data-demo-state]`)].map((el) => qa.rect(el).h);
      const pane = getComputedStyle(document.querySelector(`${board} .lu-t-surf`));
      const line = qa.tokens(document.querySelector(board), ["--panel-line"])["--panel-line"];
      return {
        count: icons.length,
        worst: icons.reduce((a, b) => (b.ratio < a.ratio ? b : a)),
        hover: Math.min(qa.ratio(t["--ink"], t["--tint"]), qa.ratio(t["--mute"], t["--tint"])),
        ring: Math.min(qa.ratio(t["--ink2"], t["--panel"]), qa.ratio(t["--ink2"], t["--tint"])),
        want: px("--ph-h") + 2 * px("--bw"),
        gap: px("--gap"),
        config,
        cards,
        overflow: getComputedStyle(document.querySelector(`${board} .lu-t-viewport`)).overflow,
        line:
          qa.parse(pane.borderTopColor).every((v, i) => Math.abs(v - line[i]) <= 1) || pane.borderTopWidth === "0px",
      };
    },
    { root: CHROME, board: BOARD },
  );
  check(got.count >= 25, `pane buttons and grips present ${label}`, String(got.count));
  check(
    got.worst.ratio >= 3,
    `contrast pane buttons and grip ${label}`,
    `${got.worst.name} ${got.worst.ratio.toFixed(2)}`,
  );
  check(got.hover >= 3, `contrast pane buttons under the pointer ${label}`, got.hover.toFixed(2));
  check(got.ring >= 3, `contrast pick ring and focus ring ${label}`, got.ring.toFixed(2));
  check(
    got.config.collapsedExtentPx === got.want && got.config.gapPx + got.config.handleSizePx === got.gap,
    `tiling numbers follow --ph-h, --bw and --gap ${label}`,
    JSON.stringify(got.config),
  );
  check(
    got.cards.every((h) => Math.abs(h - got.want) <= SHIFT_LIMIT),
    `a pane head alone is the collapsed height ${label}`,
    `${got.cards.map((h) => h.toFixed(2)).join()} for ${got.want}`,
  );
  check(got.overflow === "visible", `the kit's layer wins over the renderer's base layer ${label}`, got.overflow);
  check(got.line, `panes keep the calm --panel-line border ${label}`);
}

// The tiling chrome in use: presses move no button, a pane lifts with both theme classes and lands back on cancel, a
// collapsed pane is exactly its head, only the keyboard draws a ring, panes group, fold and survive a host's reset.
async function checkTilingChrome(page, label) {
  await openTilingChrome(page);
  // Any toggle, in any state: the buttons are held to the right end, so none moves.
  let worst = 0;
  for (const id of ["open", "collapsed", "maximized", "group"]) {
    const card = `${CHROME} [data-demo-state="${id}"]`;
    const read = () =>
      page.evaluate((s) => {
        const names = ["Maximize", "Show", "Collapse", "Pick", "Unpick"];
        const out = [window.__qa.rect(document.querySelector(s))];
        for (const el of document.querySelectorAll(`${s} .lu-t-btn`)) {
          if (names.some((n) => el.getAttribute("aria-label").startsWith(`${n} `))) out.push(window.__qa.rect(el));
        }
        return out;
      }, card);
    const start = await read();
    for (const name of [/^Maximize /, /^(Show|Collapse) /, /^(Pick|Unpick) /]) {
      for (let press = 0; press < 2; press++) {
        await page.locator(card).getByRole("button", { name }).first().click();
        await page.waitForTimeout(140);
        worst = Math.max(worst, worstDelta(start, await read()));
      }
    }
  }
  check(worst <= SHIFT_LIMIT, `pane buttons stay in place through every toggle ${label}`, `${worst.toFixed(2)}px`);

  const panes = () => page.evaluate((s) => window.__qa.rects(`${s} .lu-t-pane`), BOARD);
  const rest = await panes();
  const lift = () =>
    page.evaluate((s) => {
      const el = document.querySelector(`${s} .lu-t-lifted`);
      if (!el) return null;
      const { filter, boxShadow } = getComputedStyle(el);
      return { both: el.classList.contains("demo-t-lifted"), filter, boxShadow };
    }, BOARD);
  // By a title bar, and by the grip of a pane without one.
  for (const id of ["accounts", "total"]) {
    await page.locator(`${BOARD} [data-pane="${id}"]`).hover();
    await page.waitForTimeout(160);
    const handle = await page.locator(`${BOARD} [data-tile-handle="${id}"]`).boundingBox();
    const x = handle.x + Math.min(60, handle.width / 2);
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 130, y + 24, { steps: 8 });
    await page.waitForTimeout(220);
    const held = await lift();
    check(
      held?.both && held.filter.includes("drop-shadow") && held.boxShadow === "none",
      `${id} lifts with the kit's and the prefix class, on a drop-shadow filter ${label}`,
      JSON.stringify(held),
    );
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.waitForTimeout(450);
    const back = worstDelta(rest, await panes());
    check(
      (await lift()) === null && back <= SHIFT_LIMIT,
      `${id} lands back in place when the drag is cancelled ${label}`,
      `${back.toFixed(2)}px`,
    );
  }

  const accounts = page.locator(`${BOARD} [data-pane="accounts"]`);
  await accounts.hover();
  await accounts.getByRole("button", { name: "Collapse Accounts" }).click();
  await page.waitForTimeout(500);
  const folded = await page.evaluate((s) => {
    const pane = document.querySelector(`${s} [data-pane="accounts"]`);
    const { collapsedExtentPx } = JSON.parse(document.querySelector("[data-demo-config]").dataset.demoConfig);
    const rule = getComputedStyle(pane.querySelector(".lu-panel-head")).borderBottomColor;
    return { h: window.__qa.rect(pane).h, want: collapsedExtentPx, rule };
  }, BOARD);
  check(
    Math.abs(folded.h - folded.want) <= SHIFT_LIMIT && folded.rule === "rgba(0, 0, 0, 0)",
    `a collapsed pane is exactly its head, without a second rule ${label}`,
    JSON.stringify(folded),
  );
  await accounts.getByRole("button", { name: "Show Accounts" }).click();
  await page.waitForTimeout(500);
  const opened = worstDelta(rest, await panes());
  check(opened <= SHIFT_LIMIT, `it opens to where it was ${label}`, `${opened.toFixed(2)}px`);

  const outline = () =>
    page.evaluate(() => {
      const { outlineStyle, outlineWidth } = getComputedStyle(document.activeElement);
      const inside = !!document.activeElement.closest("[data-demo-board]");
      return { inside, drawn: outlineStyle !== "none" && outlineWidth === "2px" };
    });
  await page.locator(`${BOARD} [data-pane="notes"] .lu-t-content`).click();
  await page.waitForTimeout(160);
  const clicked = await outline();
  check(!clicked.inside || !clicked.drawn, `a click draws no ring ${label}`, JSON.stringify(clicked));
  await page.locator(`${BOARD} [data-pane="notes"] .lu-t-btn`).last().focus();
  await page.keyboard.press("Shift+Tab");
  await page.waitForTimeout(160);
  const tabbed = await outline();
  check(tabbed.inside && tabbed.drawn, `the keyboard draws the focus ring ${label}`, JSON.stringify(tabbed));

  for (const name of ["Accounts", "Postings"]) {
    await page.locator(`${BOARD} [data-pane="${name.toLowerCase()}"]`).hover();
    await page
      .locator(BOARD)
      .getByRole("button", { name: `Pick ${name} for grouping` })
      .click();
  }
  await page.waitForTimeout(160);
  check((await page.locator(`${BOARD} .lu-t-picked`).count()) === 2, `two panes are picked ${label}`);
  await page.locator(CHROME).getByRole("button", { name: "Group picked panes" }).first().click();
  await page.waitForTimeout(500);
  const group = await page.evaluate((s) => {
    const el = document.querySelector(`${s} .lu-t-group`);
    return el && { both: el.classList.contains("demo-t-group"), tabs: el.querySelectorAll('[role="tab"]').length };
  }, BOARD);
  check(group?.both && group.tabs === 2, `picked panes become one tab group ${label}`, JSON.stringify(group));
  await page.locator(CHROME).getByRole("button", { name: "Reset layout" }).click();
  await page.waitForTimeout(500);
  const reset = worstDelta(rest, await panes());
  check(reset <= SHIFT_LIMIT, `Reset layout brings the board back ${label}`, `${reset.toFixed(2)}px`);

  // A guarded host reset, as the skill writes it, leaves the kit's buttons alone.
  const look = () =>
    page.evaluate((s) => {
      return [...document.querySelectorAll(`${s} .lu-t-btn`)].map((el) => {
        const { color, backgroundColor, borderTopColor, cursor } = getComputedStyle(el);
        return JSON.stringify({ color, backgroundColor, borderTopColor, cursor, ...window.__qa.rect(el) });
      });
    }, `${CHROME} [data-demo-state]`);
  const calm = (await look()).join();
  const host = await page.addStyleTag({
    content: 'button:where(:not([class^="lu-"], [class*=" lu-"])) { all: unset }',
  });
  check((await look()).join() === calm, `host reset: the pane buttons are untouched ${label}`);
  await host.evaluate((el) => el.remove());

  await page.emulateMedia({ reducedMotion: "reduce" });
  const still = await page.evaluate((s) => {
    const parts = document.querySelectorAll(`${s} :is(.lu-t-btn, .lu-t-btns, .lu-t-grip, .lu-t-head)`);
    return [...parts].every((el) =>
      getComputedStyle(el)
        .transitionDuration.split(", ")
        .every((d) => d === "0s"),
    );
  }, CHROME);
  await page.emulateMedia({ reducedMotion: null });
  check(still, `reduced motion: nothing in the tiling chrome animates ${label}`);

  await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("tiling-chrome", { phone: true }));
  await page.waitForTimeout(700);
  const spine = await page.evaluate((s) => {
    const el = document.querySelector(`${s} .lu-t-spine`);
    if (!el) return null;
    const bg = window.__qa.parse(getComputedStyle(el).backgroundColor);
    const panel = window.__qa.tokens(el, ["--panel"])["--panel"];
    return {
      both: el.classList.contains("demo-t-spine") && el.classList.contains("lu-t-surf"),
      panel: !!bg && bg.every((v, i) => Math.abs(v - panel[i]) <= 1),
    };
  }, BOARD);
  check(spine?.both && spine.panel, `a phone's folded panes are spines on --panel ${label}`, JSON.stringify(spine));
  await page.evaluate(() => window.__LEDGER_LAB__.resetKnobs("tiling-chrome"));
}

// The live draft of both pickers: a half-typed date turns the border red at the same width, moves nothing and reports
// itself; Enter settles a changed field without submitting the form around it, and submits an unchanged one.
async function checkDrafts(page, label) {
  for (const field of [
    { id: "date-input", bad: "2026-02-3", good: "2026-02-03", start: "2026-12-21" },
    { id: "month-input", bad: "2026-1", good: "2026-11", start: "2026-12" },
  ]) {
    const name = `${field.id} ${label}`;
    await go(page, `/library/controls/${field.id}`);
    await page.evaluate(() => window.__LEDGER_LAB__.resetKnobs());
    const root = `[data-specimen="${field.id}"]`;
    const input = page.locator(`${root} .lu-date-input`);
    const boxes = `${root} .lu-date, ${root} .lu-date-input, ${root} .lu-btn, ${root} [data-sibling], ${root} .lab-readout`;
    const read = () =>
      page.evaluate((selector) => {
        const wrap = document.querySelector(`${selector} .lu-date`);
        const log = document.querySelector(`${selector} .lab-draft`);
        const style = getComputedStyle(wrap);
        const red = window.__qa.tokens(wrap, ["--red"])["--red"];
        const line = window.__qa.parse(style.borderTopColor);
        return {
          draft: JSON.parse(log.dataset.draft),
          calls: Number(log.dataset.draftCalls),
          submits: Number(log.dataset.submits),
          value: log.dataset.value,
          text: wrap.querySelector("input").value,
          bad: wrap.hasAttribute("data-invalid-draft"),
          aria: wrap.querySelector("input").getAttribute("aria-invalid"),
          red: !!line && [0, 1, 2].every((i) => Math.abs(line[i] - red[i]) <= 1),
          border: style.borderTopWidth,
          submit: !document.querySelector(`${selector} button[type="submit"]`).disabled,
        };
      }, root);
    const is = (draft, text, valid, dirty) => draft.text === text && draft.valid === valid && draft.dirty === dirty;

    const start = await read();
    check(start.calls === 0 && start.value === field.start, `draft: silent at first ${name}`, JSON.stringify(start));
    await input.click();
    const before = await page.evaluate((s) => window.__qa.rects(s), boxes);
    await input.fill(field.bad);
    // The pointer still rests on the field: red has to win over the hover color.
    await input.hover();
    await page.waitForTimeout(200);
    const bad = await read();
    check(
      is(bad.draft, field.bad, false, true) && bad.bad && bad.aria === "true" && !bad.submit,
      `draft: a half-typed text is reported and marked ${name}`,
      JSON.stringify(bad),
    );
    check(bad.red && bad.border === start.border, `draft: red border at the same width ${name}`, JSON.stringify(bad));
    const shift = await maxShift(page, before, boxes);
    check(shift <= SHIFT_LIMIT, `draft: marking it moves nothing ${name}`, `${shift.toFixed(2)}px`);

    await page.keyboard.press("Enter");
    await page.waitForTimeout(60);
    const back = await read();
    check(
      back.text === field.start && is(back.draft, field.start, true, false) && !back.bad && back.submits === 0,
      `draft: Enter reverts a bad text and does not submit ${name}`,
      JSON.stringify(back),
    );
    await input.fill(field.good);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(60);
    const kept = await read();
    check(
      kept.value === field.good && is(kept.draft, field.good, true, false) && kept.submits === 0,
      `draft: Enter commits a good text and does not submit ${name}`,
      JSON.stringify(kept),
    );
    await page.keyboard.press("Enter");
    await page.waitForTimeout(60);
    check((await read()).submits === 1, `draft: Enter on an unchanged field submits ${name}`);
    await input.fill(field.start);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(60);
    const gone = await read();
    check(
      gone.value === field.good && gone.text === field.good && is(gone.draft, field.good, true, false),
      `draft: Escape gives the text up ${name}`,
      JSON.stringify(gone),
    );
  }
}

const TABLE = '[data-specimen="data-table"]';
const TABLE_KEY = "ledger-lab-tbl:workloads";

function readTable(page) {
  return page.evaluate(
    ({ root, key }) => {
      const table = document.querySelector(`${root} table`);
      const wrap = table.parentElement;
      const heads = [...table.querySelectorAll("th")];
      return {
        shown: table.dataset.shown.split(" "),
        cls: table.className,
        room: wrap.clientWidth,
        width: table.getBoundingClientRect().width,
        scrolls: wrap.scrollWidth - wrap.clientWidth,
        cols: Object.fromEntries(heads.map((th) => [th.dataset.luCol, th.getBoundingClientRect().width])),
        sort: Object.fromEntries(heads.map((th) => [th.dataset.luCol, th.getAttribute("aria-sort")])),
        reset: !document.querySelector(`${root} .lu-tbl-reset`).hasAttribute("data-hidden"),
        stored: localStorage.getItem(key),
      };
    },
    { root: TABLE, key: TABLE_KEY },
  );
}

async function openTable(page, width = 960) {
  await go(page, "/library/blocks/data-table");
  await page.evaluate((w) => {
    window.__LEDGER_LAB__.resetKnobs();
    window.__LEDGER_LAB__.setKnobs("data-table", { width: w });
  }, width);
  const reset = page.locator(`${TABLE} .lu-tbl-reset:not([data-hidden])`);
  if (await reset.count()) await reset.click();
  // Past the pointer's hover and the button's fade.
  await page.mouse.move(2, 2);
  await page.waitForTimeout(220);
}

// Sorting every column all the way round, and the reset button coming and going, move nothing in either head.
async function checkTableStability(page, label) {
  await openTable(page);
  const boxes = [
    `${TABLE} th`,
    `${TABLE} .lab-dt-label > :first-child`,
    `${TABLE} .lu-sg`,
    `${TABLE} .lu-grip`,
    `${TABLE} .lu-tbl-reset-slot`,
    `${TABLE} [data-dt-head] > *`,
    `${TABLE} td.lu-num`,
  ].join(", ");
  const before = await page.evaluate((s) => window.__qa.rects(s), boxes);
  let worst = 0;
  for (const col of ["name", "spend", "updated"]) {
    for (let i = 0; i < 3; i++) {
      await page.locator(`${TABLE} th[data-lu-col="${col}"]`).click({ position: { x: 12, y: 10 } });
      await page.waitForTimeout(170);
      worst = Math.max(worst, await maxShift(page, before, boxes));
    }
  }
  check(worst <= SHIFT_LIMIT, `sort glyph and reset button move nothing ${label}`, `${worst.toFixed(2)}px`);
  check(!(await readTable(page)).reset, `three clicks on a head end where they began ${label}`);
}

// The data table by hand: columns drop in order and come back, a drag previews without saving and rolls back, the keys
// resize, and the button in the pane's head resets the table in its body.
async function checkDataTable(page, label) {
  await openTable(page);
  const start = await readTable(page);
  const all = ["name", "spend", "change", "cap", "status", "updated", "note"];
  check(start.shown.join() === all.join() && !start.reset, `table shows every column ${label}`, JSON.stringify(start));

  // Narrower never shows more; what it shows fits, or the table says it scrolls.
  let previous = all;
  let ordered = true;
  let fits = true;
  let clipped = 0;
  const seen = [];
  for (const width of [880, 760, 640, 560, 480, 400, 320, 280]) {
    await page.evaluate((w) => window.__LEDGER_LAB__.setKnobs("data-table", { width: w }), width);
    await page.waitForTimeout(90);
    const now = await readTable(page);
    // Always the first few of the drawing order, which here is the order of the drops too.
    ordered &&= now.shown.length <= previous.length && all.join().startsWith(now.shown.join());
    fits &&= now.scrolls <= 1 || now.cls.includes("lu-tbl-unfit");
    clipped = Math.max(
      clipped,
      await page.evaluate(
        (root) =>
          Math.max(
            ...[...document.querySelectorAll(`${root} td.lu-num`)]
              .filter((td) => td.getBoundingClientRect().width > 0)
              .map((td) => td.scrollWidth - td.clientWidth),
          ),
        TABLE,
      ),
    );
    previous = now.shown;
    seen.push(now.shown.length);
  }
  check(ordered && new Set(seen).size >= 5, `table drops its columns in order ${label}`, seen.join(" "));
  check(fits, `table never overflows its pane unannounced ${label}`);
  check(clipped <= 1, `no figure is cut at any width ${label}`, `${clipped}px`);
  await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("data-table", { width: 960 }));
  await page.waitForTimeout(90);
  const wide = await readTable(page);
  check(
    wide.shown.join() === start.shown.join() && Math.abs(wide.cols.name - start.cols.name) <= SHIFT_LIMIT,
    `table is back as it was at its first width ${label}`,
    JSON.stringify(wide.cols),
  );

  // The grip's own width is what a drag adds to; the drag shows live and saves nothing until it ends.
  const grip = page.locator(`${TABLE} th[data-lu-col="spend"] .lu-grip`);
  const press = async (dx) => {
    const box = await grip.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y, { steps: 3 });
    await page.mouse.move(x + dx, y, { steps: 3 });
    await page.waitForTimeout(60);
  };
  const near = (a, b) => Math.abs(a - b) <= 1.5;
  await press(300);
  const during = await readTable(page);
  check(
    near(during.cols.spend, start.cols.spend + 300) && during.stored === null && during.reset,
    `a drag previews live and saves nothing ${label}`,
    JSON.stringify(during),
  );
  check(during.shown.join() === all.join(), `no column drops during a drag ${label}`, during.shown.join());
  await grip.dispatchEvent("pointercancel", { pointerId: 1, bubbles: true });
  await page.waitForTimeout(60);
  const cancelled = await readTable(page);
  check(
    worstOf(cancelled.cols, start.cols) <= SHIFT_LIMIT && cancelled.stored === null && !cancelled.reset,
    `pointercancel puts the width back ${label}`,
    JSON.stringify(cancelled),
  );
  await page.mouse.up();
  await press(60);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.waitForTimeout(60);
  const escaped = await readTable(page);
  check(
    worstOf(escaped.cols, start.cols) <= SHIFT_LIMIT && escaped.stored === null && escaped.sort.spend === "none",
    `Escape puts the width back, and the release neither saves nor sorts ${label}`,
    JSON.stringify(escaped),
  );
  await press(300);
  await page.mouse.up();
  await page.waitForTimeout(200);
  const kept = await readTable(page);
  check(
    near(kept.cols.spend, start.cols.spend + 300) && kept.stored !== null && kept.sort.spend === "none",
    `a drag saves its width when it ends, and does not sort ${label}`,
    JSON.stringify(kept),
  );
  check(
    kept.shown.includes("spend") && !kept.shown.includes("note"),
    `the widened column pushes out another, not itself ${label}`,
    kept.shown.join(),
  );
  // From the other pane: the head's button resets the table.
  await page.locator(`${TABLE} [data-dt-head] .lu-tbl-reset`).click();
  await page.waitForTimeout(220);
  const reset = await readTable(page);
  check(
    worstOf(reset.cols, start.cols) <= SHIFT_LIMIT && reset.stored === null && !reset.reset,
    `the pane head's button resets the table ${label}`,
    JSON.stringify(reset),
  );

  // Keys: 8px a press, Home back to automatic, and none of them sorts.
  await grip.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(160);
  const keyed = await readTable(page);
  const bar = await page.evaluate((root) => {
    const el = document.querySelector(`${root} th[data-lu-col="spend"] .lu-grip`);
    const style = getComputedStyle(el, "::after");
    const head = window.__qa.parse(getComputedStyle(el.parentElement).backgroundColor);
    const color = window.__qa.parse(style.backgroundColor);
    return { opacity: style.opacity, ratio: color && head ? window.__qa.ratio(color, head) : 0, now: el.ariaValueNow };
  }, TABLE);
  check(
    Math.abs(keyed.cols.spend - Math.round(start.cols.spend) - 16) <= 1 && near(Number(bar.now), keyed.cols.spend),
    `arrow keys resize by 8px ${label}`,
    JSON.stringify({ was: start.cols.spend, is: keyed.cols.spend, now: bar.now }),
  );
  check(bar.opacity === "1" && bar.ratio >= 3, `the focused grip shows its bar at 3:1 ${label}`, JSON.stringify(bar));
  await page.keyboard.press("Enter");
  await page.keyboard.press("Home");
  await page.waitForTimeout(220);
  const home = await readTable(page);
  check(
    worstOf(home.cols, start.cols) <= SHIFT_LIMIT && home.stored === null && home.sort.spend === "none",
    `Home goes back to the automatic width, and no key sorts ${label}`,
    JSON.stringify(home),
  );
  await page.keyboard.press("ArrowRight");
  await grip.dblclick();
  await page.waitForTimeout(220);
  check((await readTable(page)).stored === null, `a double click goes back to the automatic width ${label}`);

  // The head itself sorts from the keyboard, and the choice is there after a reload.
  await page.locator(`${TABLE} th[data-lu-col="spend"]`).focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(60);
  const first = await page.locator(`${TABLE} tbody td`).first().textContent();
  check(
    (await readTable(page)).sort.spend === "descending" && first === "Mutation sweep",
    `Enter on a head sorts, figures largest first ${label}`,
    String(first),
  );
  await page.reload();
  await page.locator(`${TABLE} table`).waitFor();
  await page.waitForTimeout(260);
  check((await readTable(page)).sort.spend === "descending", `the sort is there after a reload ${label}`);
  await openTable(page);
}

function worstOf(a, b) {
  return Math.max(...Object.keys(b).map((key) => Math.abs((a[key] ?? Number.POSITIVE_INFINITY) - b[key])));
}

// A host with the worst resets: a button reset guarded the way the skill says, and cells that are flex boxes. The kit's
// button and badge look the same, a dropped column stays hidden, a shown cell keeps the host's display, and the table
// still measures.
async function checkHostileHost(page, label) {
  await openTable(page);
  const look = () =>
    page.evaluate((root) => {
      const el = document.querySelector(`${root} .lu-tbl-reset`);
      const { color, font, padding, textDecorationLine, cursor } = getComputedStyle(el);
      return JSON.stringify({ color, font, padding, textDecorationLine, cursor, ...window.__qa.rect(el) });
    }, TABLE);
  const calm = await look();
  const clean = await readTable(page);
  const host = await page.addStyleTag({
    content:
      'button:where(:not([class^="lu-"], [class*=" lu-"])) { all: unset } td { display: flex } ' +
      ".lab-dt { min-width: 900px; table-layout: fixed; width: 100% }",
  });
  check((await look()) === calm, `host reset: the reset button is untouched ${label}`, await look());
  const displays = () =>
    page.evaluate((root) => {
      const table = document.querySelector(`${root} table`);
      const cells = [...table.querySelectorAll("tbody td")];
      const hidden = cells.filter((td) => td.classList.contains("lu-tbl-col-hidden"));
      const shown = cells.filter((td) => !td.classList.contains("lu-tbl-col-hidden"));
      const of = (list) => [...new Set(list.map((td) => getComputedStyle(td).display))].join();
      table.classList.add("lu-tbl-fit-measure");
      const measuring = of(cells);
      table.classList.remove("lu-tbl-fit-measure");
      return { count: hidden.length, hidden: of(hidden), shown: of(shown), measuring };
    }, TABLE);
  await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("data-table", { width: 400 }));
  await page.waitForTimeout(120);
  const narrow = await displays();
  check(
    narrow.count > 0 && narrow.hidden === "none" && narrow.shown === "flex",
    `host td { display: flex }: dropped cells stay hidden, shown ones keep the host's display ${label}`,
    JSON.stringify(narrow),
  );
  check(narrow.measuring === "flex", `host td { display: flex }: measuring brings every cell back as it is ${label}`);
  // A new look measures again, now under the host's rules: true widths, not the 900px the host asks for.
  const { profile } = await page.evaluate(() => window.__LEDGER_LAB__.getState());
  for (const next of [profile === "compact" ? "expressive" : "compact", profile]) {
    await setState(page, { profile: next });
    await page.waitForTimeout(120);
  }
  const measured = await readTable(page);
  check(
    !measured.cls.includes("unmeasured") && measured.cols.spend > 0 && measured.cols.spend < 200,
    `host rules: the table still measures ${label}`,
    JSON.stringify(measured),
  );
  await host.evaluate((el) => el.remove());
  for (const next of [profile === "compact" ? "expressive" : "compact", profile]) {
    await setState(page, { profile: next });
    await page.waitForTimeout(120);
  }
  await openTable(page);
  const after = await readTable(page);
  check(
    worstOf(after.cols, clean.cols) <= SHIFT_LIMIT,
    `the table is as before once the host rules are gone ${label}`,
    JSON.stringify(after.cols),
  );

  // A host that gives everything a near-zero transition for reduced motion: a measurement that reads a width still on
  // its way finds a narrower column each time. Measured again at several widths, the columns stay as `clean` has them.
  const reduced = await page.addStyleTag({
    content:
      "@media (prefers-reduced-motion: reduce) { *, *::before, *::after { " +
      "transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; } }",
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [400, 720, 960]) {
    await page.evaluate((w) => window.__LEDGER_LAB__.setKnobs("data-table", { width: w }), width);
    await page.waitForTimeout(120);
    for (const next of [profile === "compact" ? "expressive" : "compact", profile]) {
      await setState(page, { profile: next });
      await page.waitForTimeout(120);
    }
  }
  const still = await readTable(page);
  check(
    still.shown.join() === clean.shown.join() && worstOf(still.cols, clean.cols) <= SHIFT_LIMIT,
    `reduced motion: measuring again never narrows a column ${label}`,
    JSON.stringify({ clean: clean.cols, still: still.cols }),
  );
  // What an app puts in a cell keeps its transitions, so it still hears `transitionend` under the same host rule.
  const ended = await page.evaluate(async (root) => {
    const cell = [...document.querySelectorAll(`${root} tbody td`)].find((td) => td.getBoundingClientRect().width > 0);
    const probe = document.createElement("span");
    probe.style.cssText = "display: inline-block; opacity: 1; transition: opacity 20ms linear";
    cell.append(probe);
    void probe.offsetWidth;
    const heard = new Promise((resolve) => {
      probe.addEventListener("transitionend", () => resolve(true), { once: true });
      setTimeout(() => resolve(false), 1000);
    });
    probe.style.opacity = "0.5";
    const result = await heard;
    probe.remove();
    return result;
  }, TABLE);
  check(ended, `reduced motion: a transition in a cell still ends ${label}`);
  await page.emulateMedia({ reducedMotion: null });
  await reduced.evaluate((el) => el.remove());

  // Measures again as a late font would, with the app's own inline transition on the table and, if asked, a scroll.
  const remeasure = (property, value, scroll) =>
    page.evaluate(
      ({ root, property, value, scroll }) => {
        const table = document.querySelector(`${root} table`);
        const wrap = table.parentElement;
        wrap.scrollLeft = scroll;
        table.style.setProperty(property, value);
        void table.offsetWidth;
        const classes = new MutationObserver(() => {});
        classes.observe(table, { attributeFilter: ["class"], attributeOldValue: true });
        document.fonts.dispatchEvent(new Event("loadingdone"));
        const measured = classes.takeRecords().some((record) => record.oldValue?.includes("lu-tbl-fit-measure"));
        classes.disconnect();
        const kept = table.style.getPropertyValue(property);
        const range = wrap.scrollWidth - wrap.clientWidth;
        const left = wrap.scrollLeft;
        const room = wrap.clientWidth;
        const spend = table.querySelector('th[data-lu-col="spend"]').getBoundingClientRect().width;
        table.style.removeProperty(property);
        return { measured, kept, range, left, room, spend };
      },
      { root: TABLE, property, value, scroll },
    );
  const longhand = await remeasure("transition-duration", "150ms", 0);
  check(
    longhand.measured && longhand.kept === "150ms",
    `a measurement keeps the table's own transition longhands ${label}`,
    JSON.stringify(longhand),
  );
  // A column that fits the narrowest pane by itself and not beside the name's floor: only the table's least width makes
  // it scroll. (A wider column would hold a fixed layout wide on its own, and the check would pass whatever happened.)
  const spendHead = page.locator(`${TABLE} th[data-lu-col="spend"]`);
  const by = 270 - (await spendHead.boundingBox()).width;
  const grip = await spendHead.locator(".lu-grip").boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + by, grip.y + grip.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("data-table", { width: 280 }));
  await page.waitForTimeout(220);
  const scrolled = await remeasure("transition", "min-width 200ms", 80);
  check(
    scrolled.measured && scrolled.spend < scrolled.room && scrolled.range > 80 && Math.abs(scrolled.left - 80) <= 1,
    `a measurement keeps the scroll position under an app's min-width transition ${label}`,
    JSON.stringify(scrolled),
  );
  await openTable(page);
}

// The first open of a date or month field moves focus into its calendar (not the frame before it is placed and shown).
async function checkFirstOpenFocus(page, label) {
  for (const field of [
    { path: "/library/controls/date-input", button: "Choose date" },
    { path: "/library/controls/month-input", button: "Choose month" },
  ]) {
    await go(page, field.path);
    await page.getByRole("button", { name: field.button }).first().click();
    await page.waitForTimeout(120);
    const focus = await page.evaluate(() => {
      const dialog = document.querySelector('.lu-cal[role="dialog"]');
      return {
        inside: !!dialog && dialog.contains(document.activeElement),
        iso: document.activeElement?.getAttribute("data-iso") ?? document.activeElement?.tagName,
      };
    });
    check(focus.inside, `${field.button}: first open focuses the calendar ${label}`, JSON.stringify(focus));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
  }
}

// A checked checkbox in every dark look: its border is the warm --lu-solid-line rim (--hair2, as nuf-ui draws it) and
// its tick (--solid-ink) reads on the --solid fill at 4.5:1.
async function checkDarkCheckbox(page) {
  await go(page, "/library/controls/checkbox");
  for (const look of LOOKS) {
    await setState(page, { look, theme: "dark", profile: "compact" });
    await page.waitForTimeout(160);
    const result = await page.evaluate(() => {
      const qa = window.__qa;
      const box = document.querySelector('[data-specimen="checkbox"] .lu-cb[data-state="checked"] .lu-cb-box');
      if (!box) return null;
      const t = qa.tokens(document.body, ["--lu-solid-line", "--hair2"]);
      const line = qa.parse(getComputedStyle(box).borderTopColor);
      const fill = qa.parse(getComputedStyle(box).backgroundColor);
      const tick = qa.parse(getComputedStyle(box).color);
      const gap = (a, b) => (a && b ? Math.max(...[0, 1, 2].map((i) => Math.abs(a[i] - b[i]))) : 999);
      return {
        solidLine: gap(line, t["--lu-solid-line"]),
        hair2: gap(t["--lu-solid-line"], t["--hair2"]),
        tick: fill && tick ? qa.ratio(tick, fill) : 0,
      };
    });
    check(
      result !== null && result.solidLine <= 1,
      `dark checked checkbox border is --lu-solid-line ${look}`,
      JSON.stringify(result),
    );
    check(result !== null && result.hair2 <= 1, `dark --lu-solid-line is --hair2 ${look}`, JSON.stringify(result));
    check(
      result !== null && result.tick >= 4.5,
      `dark checkbox tick contrast ${look}`,
      String(result?.tick?.toFixed?.(2)),
    );
  }
  await setState(page, { look: "s2-paper", theme: "light", profile: "compact" });
}

// Charts: the crosshair answers keys, a series toggles in place, the period changes the window.
async function checkCharts(page, label) {
  await go(page, "/library/explorations/charts");
  const plot = page.locator('[data-chart="trend"] .lab-chart-plot');
  await plot.focus();
  await page.keyboard.press("Home");
  await page.waitForTimeout(40);
  check((await plot.getAttribute("aria-valuenow")) === "0", `chart crosshair Home ${label}`);
  await page.keyboard.press("PageDown");
  await page.keyboard.press("ArrowRight");
  check((await plot.getAttribute("aria-valuenow")) === "8", `chart crosshair keys ${label}`);
  const readout = await page.locator('[data-chart="trend"] .lab-readout-value').first().textContent();
  check(/^\d+\.\d%$/.test(readout ?? ""), `chart readout in tabular percent ${label}`, String(readout));
  const sel = '[data-chart="trend"] .lab-chart-controls, [data-chart="trend"] .lab-chart-controls .lu-cb';
  const before = await page.evaluate((s) => window.__qa.rects(s), sel);
  await page.locator('[data-chart="trend"]').getByLabel("n-uf Burst").click();
  await page.waitForTimeout(220);
  check(
    (await page.locator('[data-chart="trend"] .lab-line[data-slot="1"][data-off]').count()) === 1,
    `chart series toggles off ${label}`,
  );
  await page.locator('[data-chart="trend"]').getByLabel("n-uf Burst").click();
  await page.locator('[data-chart="trend"]').getByRole("radio", { name: "7d" }).click();
  await page.waitForTimeout(260);
  check((await plot.getAttribute("aria-valuemax")) === "6", `chart period 7d ${label}`);
  await page.locator('[data-chart="trend"]').getByRole("radio", { name: "90d" }).click();
  await page.waitForTimeout(260);
  check((await plot.getAttribute("aria-valuemax")) === "89", `chart period 90d ${label}`);
  check((await maxShift(page, before, sel)) <= SHIFT_LIMIT, `chart controls stable ${label}`);
  const spark = page.locator('[data-chart="spark"] .lab-spark-plot').first();
  await spark.hover({ position: { x: 5, y: 20 } });
  await page.waitForTimeout(40);
  check((await spark.getAttribute("aria-valuenow")) === "0", `sparkbars follow the pointer ${label}`);
  check((await page.locator(".lab-meter").count()) === 6, `cap meters drawn ${label}`);
  // The pace caret clears the head (name, figures, status chip) above it and ends at the track's top edge.
  const meters = await page.evaluate(() =>
    [...document.querySelectorAll(".lab-meter")].map((meter) => {
      const head = meter.querySelector(".lab-meter-head").getBoundingClientRect();
      const pace = meter.querySelector(".lab-meter-pace")?.getBoundingClientRect();
      const track = meter.querySelector(".lab-meter-track").getBoundingClientRect();
      return pace ? { clear: pace.top - head.bottom, overTrack: pace.bottom - track.top } : null;
    }),
  );
  const paced = meters.filter(Boolean);
  check(paced.length >= 1, `cap meters show a pace caret ${label}`, String(paced.length));
  const minClear = Math.min(...paced.map((m) => m.clear));
  const maxOver = Math.max(...paced.map((m) => m.overTrack));
  check(minClear >= 4, `pace caret clears the status chip by >= 4px ${label}`, `${minClear.toFixed(2)}px`);
  check(maxOver <= 0.5, `pace caret ends at the track's top ${label}`, `${maxOver.toFixed(2)}px`);
  // The watch and over zones are visible inside the clipped .lab-meter-bands, not the old faint soft tints.
  const zones = await page.evaluate(() =>
    [...document.querySelectorAll('.lab-meter[data-variant="zoned"] .lab-meter-bands')].map((bands) => {
      const watch = getComputedStyle(bands.querySelector('[data-zone="watch"]'));
      const over = getComputedStyle(bands.querySelector('[data-zone="over"]'));
      return {
        clip: getComputedStyle(bands).overflow,
        watch: watch.backgroundColor !== "rgba(0, 0, 0, 0)",
        hatch: over.backgroundImage.includes("repeating-linear-gradient"),
      };
    }),
  );
  check(
    zones.length === 3 && zones.every((z) => z.clip === "hidden" && z.watch && z.hatch),
    `cap meter watch and over zones are visible in the clipped bands ${label}`,
    JSON.stringify(zones),
  );
}

// The tiling dashboard: the renderer and its five panes, the least size, and a reset that is off until the layout
// moves.
async function checkTiling(page, label) {
  await go(page, "/library/explorations/tiling-dashboard");
  await page.locator(".lab-tl-root").waitFor({ timeout: 5000 });
  await page.waitForTimeout(200);
  const titles = await page.locator(".lab-tl-title").allTextContents();
  check(
    ["KPIs", "Cap curves", "Pools & 30d", "Ledger", "Activity"].every((t) => titles.includes(t)),
    `tiling has five panes ${label}`,
    titles.join(" | "),
  );
  await checkTilingFills(page, `${label} (checkTiling)`);
  // Calm chrome: single-row title bars, and a clicked pane keeps its panel line (no black focus frame).
  // (Only the active workspace's bars: the others stay mounted but hidden.)
  const heads = await page.evaluate(() =>
    [...document.querySelectorAll(".lab-tl-head")]
      .filter((el) => el.checkVisibility?.({ visibilityProperty: true }) ?? el.offsetParent !== null)
      .map((el) => el.getBoundingClientRect().height),
  );
  check(
    heads.length === 5 && heads.every((h) => h <= 30),
    `tiling pane title bars are one compact row (<= 30px) ${label}`,
    heads.map((h) => h.toFixed(1)).join(","),
  );
  for (const id of ["activity", "ledger", "kpis"]) {
    await page.locator(`.lab-tl-pane[data-pane="${id}"] .lab-tl-body`).click({ position: { x: 24, y: 6 } });
    await page.waitForTimeout(220);
    const border = await page.evaluate((paneId) => {
      const pane = document.querySelector(`.lab-tl-pane[data-pane="${paneId}"]`);
      const line = window.__qa.tokens(pane, ["--panel-line"])["--panel-line"];
      const got = window.__qa.parse(getComputedStyle(pane).borderTopColor);
      return { line, got, focused: document.activeElement === pane || pane.contains(document.activeElement) };
    }, id);
    const delta =
      border.line && border.got
        ? Math.max(
            ...[0, 1, 2].map((i) => Math.abs(border.line[i] - border.got[i])),
            Math.abs(border.line[3] - border.got[3]) * 255,
          )
        : 999;
    check(delta <= 1, `tiling ${id} pane keeps its --panel-line border when clicked ${label}`, `${delta.toFixed(2)}`);
  }
  const least = await page.locator("[data-least]").getAttribute("data-least");
  check(/^\d+x\d+$/.test(least ?? ""), `tiling least size measured ${label}`, String(least));
  check(
    (await page.locator('.lab-tl-toolbar .lu-env-badge[data-tone="preview"]').isVisible()) &&
      (await page.locator(".lab-tl-toolbar .lu-env-badge").textContent()) === "Demo",
    `tiling toolbar shows the Demo badge ${label}`,
  );
  // The Demo badge is solid amber, flat (no border), as Spendboard's Preview badge is.
  const demo = await page.evaluate(() => {
    const style = getComputedStyle(document.querySelector(".lab-tl-toolbar .lu-env-badge"));
    return {
      bg: style.backgroundColor,
      border: style.borderTopWidth,
      theme: window.__LEDGER_LAB__.getState().theme,
    };
  });
  const demoWant = demo.theme === "dark" ? "rgb(239, 149, 82)" : "rgb(194, 65, 12)";
  check(
    demo.bg === demoWant && demo.border === "0px",
    `Demo badge is solid amber with no border ${label}`,
    JSON.stringify(demo),
  );
  // An active pool toggle is a light --panel chip, not the heavy --solid fill.
  const toggleLook = await page.evaluate(() => {
    const on = document.querySelector('.lab-pool-toggle[aria-pressed="true"]');
    const tokens = window.__qa.tokens(on, ["--panel", "--solid"]);
    const bg = window.__qa.parse(getComputedStyle(on).backgroundColor);
    const same = (a, b) => !!a && !!b && [0, 1, 2].every((i) => Math.abs(a[i] - b[i]) <= 1);
    return { panel: same(bg, tokens["--panel"]), solid: same(bg, tokens["--solid"]) };
  });
  check(
    toggleLook.panel && !toggleLook.solid,
    `active pool toggle uses the light --panel chip ${label}`,
    JSON.stringify(toggleLook),
  );
  // The Pools & 30d meters: the watch band is a visible amber tint and the over band a red hatch, inside the clipped bands.
  const bands = await page.evaluate(() => {
    const out = [];
    for (const meter of document.querySelectorAll(".lab-tl-pools .lab-meter[data-variant='zoned']")) {
      const watch = meter.querySelector(".lab-meter-bands .lab-zone[data-zone='watch']");
      const over = meter.querySelector(".lab-meter-bands .lab-zone[data-zone='over']");
      if (!watch || !over) {
        out.push(null);
        continue;
      }
      out.push({
        watchBg: getComputedStyle(watch).backgroundColor,
        overImg: getComputedStyle(over).backgroundImage,
        overW: over.getBoundingClientRect().width,
        watchW: watch.getBoundingClientRect().width,
      });
    }
    return out;
  });
  check(
    bands.length >= 1 &&
      bands.every(
        (b) =>
          b &&
          b.watchBg !== "rgba(0, 0, 0, 0)" &&
          b.overImg.includes("repeating-linear-gradient") &&
          b.watchW > 4 &&
          b.overW > 4,
      ),
    `tiling cap meters show visible watch and over zones ${label}`,
    JSON.stringify(bands),
  );
  const hyprLink = page.locator('.lab-tl-toolbar a[href="https://hypr-tiling.n-uf.com/"]');
  check(
    (await hyprLink.count()) === 1 && (await hyprLink.isVisible()),
    `tiling toolbar links @n-uf/hypr-tiling ${label}`,
  );
  // Lifting a pane: the shadow is a drop-shadow filter that follows the clipped title bar (a box-shadow on the wrapper
  // draws an empty rectangle under it), and the lifted pane itself is not dimmed.
  const handle = await page.locator('[data-tile-handle="curves"]').boundingBox();
  if (handle) {
    const x = handle.x + 60;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 120, y + 15, { steps: 8 });
    await page.waitForTimeout(220);
    const lifted = await page.evaluate(() => {
      const wrap = document.querySelector(".lab-tl-lifted");
      const pane = wrap?.querySelector('[data-pane="curves"]') ?? document.querySelector('[data-pane="curves"]');
      const style = wrap ? getComputedStyle(wrap) : null;
      return {
        found: !!wrap,
        kit: !!wrap?.classList.contains("lu-t-lifted"),
        boxShadow: style?.boxShadow,
        filter: style?.filter,
        opacity: pane ? getComputedStyle(pane).opacity : null,
      };
    });
    check(lifted.found && lifted.kit, `tiling lifts a pane while dragging, in the kit's class and its own ${label}`);
    check(
      lifted.boxShadow === "none" && (lifted.filter ?? "").includes("drop-shadow"),
      `lifted pane uses a drop-shadow filter, no box-shadow ${label}`,
      JSON.stringify(lifted),
    );
    check(lifted.opacity === "1", `lifted pane is not dimmed ${label}`, String(lifted.opacity));
    await page.keyboard.press("Escape");
    await page.mouse.up();
    // The pane glides home for about 320ms and stays lifted until it is there.
    await page.waitForTimeout(600);
    check((await page.locator(".lab-tl-lifted").count()) === 0, `tiling puts a cancelled pane down ${label}`);
  }
  const reset = page.getByRole("button", { name: "Reset layout" });
  check(await reset.isDisabled(), `tiling reset off at the start layout ${label}`);
  // Drag the first vertical gutter (KPIs / body) down: the layout diverges and Reset turns on, then puts it back.
  const kpis = await page.locator('.lab-tl-pane:has(.lab-tl-title:text-is("KPIs"))').first().boundingBox();
  if (kpis) {
    const x = kpis.x + kpis.width / 2;
    const y = kpis.y + kpis.height + 3;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 40, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(500);
  }
  check(!(await reset.isDisabled()), `tiling reset on after a resize ${label}`);
  await reset.click();
  await page.waitForTimeout(500);
  check(await reset.isDisabled(), `tiling reset restores the start layout ${label}`);
  // Filters reach the panes: the pool toggles isolate one pool, and a click on the last one left brings all back.
  const metersOf = () => page.locator('.lab-tl-pools .lab-meter[data-variant="zoned"]').count();
  const stripBefore = await page.evaluate(() => window.__qa.rects("[data-pool-toggles], [data-pool-toggle]"));
  await page.locator('[data-pool-toggle="burst"]').click();
  await page.locator('[data-pool-toggle="fleet"]').click();
  await page.waitForTimeout(200);
  check((await metersOf()) === 1, `tiling pool toggles isolate one pool ${label}`);
  const stripAfter = await page.evaluate(() => window.__qa.rects("[data-pool-toggles], [data-pool-toggle]"));
  const stripShift = worstDelta(stripBefore, stripAfter);
  check(stripShift <= SHIFT_LIMIT, `tiling pool toggle strip keeps its width and place ${label}`, `${stripShift}`);
  await page.locator('[data-pool-toggle="edge"]').click();
  await page.waitForTimeout(200);
  check((await metersOf()) === 3, `tiling the last pool toggle restores every pool ${label}`);
  // Sorting the ledger by amount.
  await page.locator('[data-pane="ledger"] .lab-ledger').getByRole("button", { name: "Amount" }).click();
  await page.waitForTimeout(60);
  const sorted = await page.evaluate(() =>
    [...document.querySelectorAll('[data-pane="ledger"] .lab-ledger tbody td.lu-num')].map((td) =>
      Number(td.textContent.replace(/[$,]/g, "")),
    ),
  );
  check(
    sorted.length > 3 && sorted.every((v, i) => i === 0 || sorted[i - 1] >= v),
    `tiling ledger sorts by amount ${label}`,
  );
  await checkTilingWorkspaces(page, reset, label);
}

// The workspaces: Overview (5 panes), Rollups (3) and Fleet (2); a switch is no change; a new one is empty and turns
// Reset on; Reset and closing it both come back to the curated three.
async function checkTilingWorkspaces(page, reset, label) {
  const tabState = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("[data-lab-ws-tab]")].map((tab) => ({
        id: tab.getAttribute("data-lab-ws-tab"),
        name: tab.querySelector(".lab-ws-name")?.textContent,
        active: tab.classList.contains("is-active"),
        count: tab.querySelector(".lab-ws-count")?.textContent,
      })),
    );
  const visibleTitles = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".lab-tl-title")]
        .filter((el) => el.checkVisibility?.({ visibilityProperty: true }) ?? el.offsetParent !== null)
        .map((el) => el.textContent),
    );
  let tabs = await tabState();
  check(
    tabs.map((t) => `${t.name}:${t.count}`).join() === "Overview:5,Rollups:4,Fleet:3" && tabs[0]?.active,
    `tiling workspaces: Overview 5, Rollups 4, Fleet 3 ${label}`,
    JSON.stringify(tabs),
  );
  for (const [id, expected] of [
    ["rollups", ["Pool rollups", "Share mix", "Daily spend", "Workload breakdown"]],
    ["fleet", ["Cap headroom", "Posting mix", "Cap forecast & watchlist"]],
    ["overview", ["KPIs", "Cap curves", "Pools & 30d", "Ledger", "Activity"]],
  ]) {
    await page.locator(`[data-lab-ws-tab="${id}"]`).click();
    await page.waitForTimeout(700);
    const shown = await visibleTitles();
    check(
      expected.length === shown.length && expected.every((t) => shown.includes(t)),
      `tiling workspace ${id} shows its panes ${label}`,
      shown.join(" | "),
    );
    if (id === "rollups") {
      // Daily spend: stacked bars in a framed plot with gridlines, Y and X ticks and a dashed average line.
      const daily = await page.evaluate(() => {
        const plot = document.querySelector('[data-pane="daily"] .lab-dsc-plot');
        if (!plot) return null;
        const bars = plot.querySelectorAll(".lab-dsc-seg").length;
        const widths = [...plot.querySelectorAll(".lab-dsc-day-bars")].map((g) => g.getBoundingClientRect().width);
        return {
          grid: plot.querySelectorAll(".lab-dsc-grid line").length,
          ticks: [...plot.querySelectorAll(".lab-dsc-axis text")].map((t) => t.textContent),
          avg:
            !!plot.querySelector(".lab-dsc-avg line") &&
            /^Avg \$/.test(plot.querySelector(".lab-dsc-avg text")?.textContent ?? ""),
          bars,
          maxBar: Math.max(...widths),
          scrub: plot.getAttribute("role"),
        };
      });
      check(
        !!daily &&
          daily.grid === 3 &&
          daily.bars >= 30 &&
          daily.avg &&
          daily.ticks.filter((t) => /^\$\d+$/.test(t)).length === 3 &&
          daily.ticks.filter((t) => /^[A-Z][a-z]{2} \d+$/.test(t)).length >= 2 &&
          daily.maxBar <= 18.5 &&
          daily.scrub === "slider",
        `Daily spend draws stacked bars, gridlines, ticks and an average line ${label}`,
        JSON.stringify(daily),
      );
    }
    if (id === "rollups") {
      const wl = await page.evaluate(() => {
        const pane = document.querySelector('[data-pane="breakdown"]');
        const head = pane?.querySelector(".lab-ledger thead th");
        return pane
          ? {
              rows: pane.querySelectorAll("tbody tr").length,
              head: head?.getBoundingClientRect().height,
              strip: pane.querySelector(".lab-breakdown-strip")?.textContent ?? "",
              repos: [...pane.querySelectorAll(".lab-wl-repo")].every((el) => /^n-uf\//.test(el.textContent)),
            }
          : null;
      });
      check(
        !!wl &&
          wl.rows >= 5 &&
          Math.abs(wl.head - 24) <= 0.5 &&
          wl.repos &&
          /Peak day.*Median.*Weekday.*weekend/.test(wl.strip),
        `Workload breakdown lists workloads with a summary strip ${label}`,
        JSON.stringify(wl),
      );
    }
    if (id === "overview") {
      const pools = await page.evaluate(() => {
        const mix = document.querySelector(".lab-tl-pools .lab-mix");
        const spark = document.querySelector(".lab-tl-pools .lab-tl-spark");
        const body = document.querySelector('[data-pane="pools"] .lab-tl-body');
        if (!mix || !spark || !body) return null;
        const bodyRect = body.getBoundingClientRect();
        const sparkRect = spark.getBoundingClientRect();
        return {
          border: getComputedStyle(mix).borderTopWidth,
          chart: !!spark.querySelector(".lab-dsc-plot svg"),
          slack: bodyRect.bottom - sparkRect.bottom,
          sparkH: sparkRect.height,
        };
      });
      check(
        !!pools && pools.border === "1px" && pools.chart && pools.slack <= 12 && pools.sparkH >= 100,
        `Pools & 30d frames the mix and fills the pane with the daily chart ${label}`,
        JSON.stringify(pools),
      );
    }
    if (id === "fleet") {
      // The top row's panes fill their height: no pane is more than half empty, and none overflows.
      const fill = await page.evaluate(() =>
        ["headroom", "posting"].map((paneId) => {
          const body = document.querySelector(`[data-pane="${paneId}"] .lab-tl-body`);
          const rect = body.getBoundingClientRect();
          const bottom = Math.max(...[...body.querySelectorAll("*")].map((el) => el.getBoundingClientRect().bottom));
          return { paneId, used: (bottom - rect.top) / rect.height, over: body.scrollHeight - body.clientHeight };
        }),
      );
      check(
        fill.every((f) => f.used >= 0.5),
        `Fleet top-row panes fill their height, no lopsided void ${label}`,
        JSON.stringify(fill),
      );
      const forecast = await page.evaluate(() => {
        const watch = document.querySelector('[data-pane="forecast"] .lab-forecast-watch');
        const head = watch?.querySelector(".lab-ledger thead th");
        return watch
          ? { rows: watch.querySelectorAll("tbody tr").length, head: head?.getBoundingClientRect().height }
          : null;
      });
      check(
        !!forecast && forecast.rows > 0 && Math.abs(forecast.head - 24) <= 0.5,
        `Fleet watchlist lists items under a 24px header ${label}`,
        JSON.stringify(forecast),
      );
    }
    check(await reset.isDisabled(), `tiling reset stays off after switching to ${id} ${label}`);
  }
  // Alt+2 switches by key.
  await page.locator('[data-pane="activity"] .lab-tl-body').click({ position: { x: 24, y: 6 } });
  await page.keyboard.press("Alt+Digit2");
  await page.waitForTimeout(700);
  tabs = await tabState();
  check(
    tabs.find((t) => t.active)?.id === "rollups",
    `tiling Alt+2 opens the second workspace ${label}`,
    JSON.stringify(tabs),
  );
  await page.locator('[data-lab-ws-tab="overview"]').click();
  await page.waitForTimeout(700);
  // A new workspace is empty and counts as a change; Reset brings back the curated three.
  await page.locator("[data-lab-ws-add]").click();
  await page.waitForTimeout(700);
  check(
    (await page.locator("[data-tl-empty-ws]").count()) === 1 && (await page.locator("[data-tl-empty-ws]").isVisible()),
    `tiling a new workspace is empty ${label}`,
  );
  check(!(await reset.isDisabled()), `tiling reset on after a new workspace ${label}`);
  await reset.click();
  await page.waitForTimeout(700);
  tabs = await tabState();
  check(
    tabs.length === 3 && tabs[0]?.active && (await reset.isDisabled()),
    `tiling reset returns to Overview and the curated three ${label}`,
    JSON.stringify(tabs),
  );
  // Closing the new workspace is a way back too.
  await page.locator("[data-lab-ws-add]").click();
  await page.waitForTimeout(500);
  await page.locator(".lab-ws-item:last-child .lab-ws-close").click();
  await page.waitForTimeout(700);
  tabs = await tabState();
  check(
    tabs.length === 3 && (await reset.isDisabled()),
    `tiling closing the new workspace is no change ${label}`,
    JSON.stringify(tabs),
  );
  await page.locator('[data-lab-ws-tab="overview"]').click();
  await page.waitForTimeout(700);
}

async function checkPopups(page, browser, base) {
  await go(page, "/library/controls/popup");
  await page.getByTestId("popup-root").click();
  await page.waitForTimeout(60);
  await page.getByTestId("popup-child").click();
  await page.waitForTimeout(220);
  const z = await page.evaluate(() => {
    const zi = (id) => Number(getComputedStyle(document.querySelector(`[data-testid="${id}"]`)).zIndex);
    return { root: zi("popup-root-popup"), child: zi("popup-child-popup") };
  });
  check(z.root >= 200 && z.child > z.root, "popup stacking", JSON.stringify(z));

  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  const afterEsc = await page.evaluate(() => ({
    child: !!document.querySelector('[data-testid="popup-child-popup"]'),
    root: !!document.querySelector('[data-testid="popup-root-popup"]'),
    focus: document.activeElement?.getAttribute("data-testid"),
  }));
  check(
    !afterEsc.child && afterEsc.root && afterEsc.focus === "popup-child",
    "Escape closes the leaf only",
    JSON.stringify(afterEsc),
  );

  await page.getByTestId("popup-child").click();
  await page.waitForTimeout(220);
  await page.locator('[data-testid="popup-root-popup"] .lab-menu-text').click();
  await page.waitForTimeout(250);
  const inside = await page.evaluate(() => ({
    child: !!document.querySelector('[data-testid="popup-child-popup"]'),
    root: !!document.querySelector('[data-testid="popup-root-popup"]'),
  }));
  check(!inside.child && inside.root, "press in parent closes only the child", JSON.stringify(inside));

  await page.locator(".lab-page-head h1").click();
  await page.waitForTimeout(250);
  const outside = await page.evaluate(() => ({
    root: !!document.querySelector('[data-testid="popup-root-popup"]'),
    focus: document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.tagName,
  }));
  check(
    !outside.root && outside.focus !== "popup-root",
    "outside press closes without taking focus",
    JSON.stringify(outside),
  );

  // Scope mirroring: the scoped select's list carries the scope's theme.
  const scoped = await page.evaluate(() => document.querySelector(".lab-scope-demo")?.getAttribute("data-theme"));
  await page.getByRole("combobox", { name: "Scoped region" }).click();
  await page.waitForTimeout(220);
  const mirrored = await page.evaluate(() => {
    const list = document.querySelector('[role="listbox"]');
    const layer = list?.closest("[data-ledger-scope]");
    return { theme: layer?.getAttribute("data-theme"), body: list?.closest("body") !== null };
  });
  check(mirrored.theme === scoped && mirrored.body, "popup mirrors its scope", JSON.stringify({ scoped, ...mirrored }));
  await page.keyboard.press("Escape");

  // Clamp at a short viewport.
  const short = await browser.newPage({ viewport: { width: 1280, height: 560 } });
  await short.addInitScript(PAGE_HELPERS);
  await short.goto(`${base}/library/controls/popup`);
  await short.getByTestId("popup-edge").scrollIntoViewIfNeeded();
  await short.getByTestId("popup-edge").click();
  await short.waitForTimeout(220);
  const clamp = await short.evaluate(() => {
    const r = document.querySelector('[data-testid="popup-edge-popup"]').getBoundingClientRect();
    return { l: r.left, t: r.top, r: innerWidth - r.right, b: innerHeight - r.bottom };
  });
  check(
    Math.min(clamp.l, clamp.t, clamp.r, clamp.b) >= 7.5,
    "popup clamped 8px inside a short viewport",
    JSON.stringify(clamp),
  );
  await short.close();

  // Reduced motion: zero-length transitions and an unmount in the same task as Escape.
  const reduced = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await reduced.addInitScript(PAGE_HELPERS);
  await reduced.goto(`${base}/library/controls/select`);
  await reduced.locator('[data-specimen="select"] .lu-sel').first().click();
  await reduced.waitForTimeout(60);
  // React renders the close in a microtask; a timeout of 0 is long before the 110ms exit transition would end.
  const rm = await reduced.evaluate(async () => {
    const list = document.querySelector('[role="listbox"]');
    const duration = list ? getComputedStyle(list).transitionDuration : "missing";
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    return { duration, gone: !document.querySelector('[role="listbox"]') };
  });
  check(
    rm.duration.split(",").every((d) => Number.parseFloat(d) === 0),
    "reduced motion: 0ms popup transitions",
    rm.duration,
  );
  check(rm.gone, "reduced motion: popup unmounts with Escape");
  await go(reduced, "/library/blocks/data-table");
  const still = await reduced.evaluate(() =>
    [
      [".lu-sg", null],
      [".lu-sg > svg", null],
      [".lu-grip", "::after"],
      [".lu-tbl-reset", null],
    ].map(([selector, pseudo]) => getComputedStyle(document.querySelector(selector), pseudo).transitionDuration),
  );
  await go(reduced, "/library/chrome/env-badge");
  still.push(
    await reduced.evaluate(() => getComputedStyle(document.querySelector(".lu-env-badge")).transitionDuration),
  );
  check(
    still.every((list) => list.split(",").every((d) => Number.parseFloat(d) === 0)),
    "reduced motion: 0ms table and badge transitions",
    still.join(" | "),
  );
  await reduced.close();
}

// ---------- tooltip, look menu trigger and footer, segmented option attributes ----------

const TIP = '.lu-tip-layer > [role="tooltip"]';
const TIP_PAGE = "/library/controls/tooltip";
/** Every trigger of the page and what stands beside it. */
const TIP_BOXES =
  '[data-specimen="tooltip"] .lu-btn, [data-specimen="tooltip"] [data-sibling], [data-testid="tip-rows"] :is(tr, td, th), ' +
  '[data-specimen="tooltip"] .lab-tip-part, [data-testid^="tip-part-"], [data-testid="tip-chart"], .lab-tip-scope';

/** The tooltips on screen that are not on their way out. */
function readTips(page) {
  return page.evaluate(
    (s) =>
      [...document.querySelectorAll(s)]
        .filter((el) => el.dataset.state !== "closing")
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            text: el.textContent,
            side: el.dataset.side,
            z: Number(getComputedStyle(el).zIndex),
            inset: Math.min(r.left, r.top, innerWidth - r.right, innerHeight - r.bottom),
            theme: el.parentElement.getAttribute("data-theme"),
            described: document.querySelectorAll(`[aria-describedby~="${CSS.escape(el.id)}"]`).length,
          };
        }),
    TIP,
  );
}

const testIdOf = (id) => `[data-testid="${id}"]`;

/** Opens the tooltip page with the pointer out of the way and the group cold. */
async function openTooltips(page) {
  await page.mouse.move(2, 2);
  await go(page, TIP_PAGE);
  await page.evaluate(() => {
    window.__LEDGER_LAB__.resetKnobs();
    document.querySelector(".lab-main").scrollTop = 0;
  });
  await page.waitForTimeout(500);
}

/** The pointer onto the middle of an element, scrolled into view first. */
async function pointAt(page, selector) {
  const el = page.locator(selector).first();
  await el.scrollIntoViewIfNeeded();
  await page.waitForTimeout(60);
  const box = await el.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
  return box;
}

// The cards as painted, in every nested scope of the page: text and tones at 4.5:1, the edge at 3:1 on the card and on
// the scope's paper, swatches that read on the card, and nothing cut.
async function checkTooltipCards(page, label) {
  await openTooltips(page);
  const cards = await page.evaluate(() => {
    const qa = window.__qa;
    const color = (el, property) => qa.parse(getComputedStyle(el).getPropertyValue(property));
    return [...document.querySelectorAll("[data-tip-still]")].map((card) => {
      const bg = color(card, "background-color");
      const paper = color(card.parentElement, "background-color");
      const text = [...card.querySelectorAll(".lu-tip-heading, .lu-tip-meta, .lu-tip-row > span, .lu-tip-note")].filter(
        (el) => el.textContent,
      );
      const swatches = [...card.querySelectorAll(".lu-tip-swatch")];
      const striped = swatches.find((el) => getComputedStyle(el).backgroundImage !== "none");
      const frame = /^(?:rgba?|color)\([^)]*\)/.exec(getComputedStyle(striped).boxShadow)?.[0];
      return {
        name: card.dataset.tipStill,
        text: Math.min(...text.map((el) => qa.ratio(color(el, "color"), bg))),
        edgeCard: qa.ratio(color(card, "border-top-color"), bg),
        edgePaper: qa.ratio(color(card, "border-top-color"), paper),
        flat: Math.min(
          ...swatches.filter((el) => el !== striped).map((el) => qa.ratio(color(el, "background-color"), bg)),
        ),
        striped: qa.ratio(qa.parse(frame), bg),
        box: swatches.every((el) => el.offsetWidth === 8 && el.offsetHeight === 8),
        cut: card.scrollWidth > card.clientWidth || card.scrollHeight > card.clientHeight,
        tabular: getComputedStyle(card.querySelector(".lu-tip-value")).fontVariantNumeric,
      };
    });
  });
  const low = (key) => Math.min(...cards.map((card) => card[key]));
  check(cards.length === 10, `tooltip: a card per look and theme ${label}`, String(cards.length));
  check(low("text") >= 4.5, `tooltip: every text and tone at 4.5:1 ${label}`, low("text").toFixed(2));
  check(low("edgeCard") >= 3, `tooltip: edge at 3:1 on the card ${label}`, low("edgeCard").toFixed(2));
  check(low("edgePaper") >= 3, `tooltip: edge at 3:1 on the page ${label}`, low("edgePaper").toFixed(2));
  check(low("flat") >= 3, `tooltip: flat swatches read on the card ${label}`, low("flat").toFixed(2));
  check(low("striped") >= 2.5, `tooltip: a striped swatch's frame reads ${label}`, low("striped").toFixed(2));
  check(
    cards.every((card) => card.box && !card.cut && card.tabular.includes("tabular-nums")),
    `tooltip: 8px swatches, tabular figures, nothing cut ${label}`,
    JSON.stringify(cards.filter((card) => !card.box || card.cut).map((card) => card.name)),
  );
}

// Hover, keyboard, nesting, popups and the viewport, with a real pointer.
async function checkTooltips(page, label) {
  await openTooltips(page);
  const mark = () => page.evaluate((s) => window.__qa.rects(s), TIP_BOXES);
  const nodes = () => page.evaluate(() => document.querySelectorAll(".lab-main *").length);

  // Each kind of trigger: nothing moves by more than 0.5px, no element is added beside it, and it is described.
  for (const [kind, id] of [
    ["button", "tip-prose"],
    ["breakdown", "tip-breakdown"],
    ["row", "tip-row-1"],
    ["cell", "tip-cell-1"],
    ["span", "tip-part-1-pool"],
    ["svg group", "tip-part-1-outcome"],
  ]) {
    await page.mouse.move(2, 2);
    await page.waitForTimeout(500);
    const target = kind === "row" ? `${testIdOf(id)} > td:first-child` : testIdOf(id);
    await page.locator(target).scrollIntoViewIfNeeded();
    await page.waitForTimeout(60);
    const before = await mark();
    const count = await nodes();
    await pointAt(page, target);
    await page.waitForTimeout(150);
    const early = await readTips(page);
    await page.waitForTimeout(400);
    const tips = await readTips(page);
    const shift = worstDelta(before, await mark());
    check(early.length === 0, `tooltip on a ${kind}: a cold hover waits ${label}`, JSON.stringify(early));
    check(tips.length === 1 && tips[0].described === 1, `tooltip on a ${kind}: opens ${label}`, JSON.stringify(tips));
    check(tips[0]?.inset >= 7.5, `tooltip on a ${kind}: 8px inside the viewport ${label}`, `${tips[0]?.inset}px`);
    check(shift <= SHIFT_LIMIT, `tooltip on a ${kind}: nothing moves ${label}`, `${shift.toFixed(2)}px`);
    check((await nodes()) === count, `tooltip on a ${kind}: no wrapper ${label}`);
  }

  // Warm: the next one is there at once, and only that one.
  await openTooltips(page);
  await pointAt(page, testIdOf("tip-prose"));
  await page.waitForTimeout(500);
  await pointAt(page, testIdOf("tip-prose-next"));
  await page.waitForTimeout(50);
  const warm = await readTips(page);
  check(
    warm.length === 1 && warm[0].text.startsWith("Reads the ledger"),
    `tooltip: a warm neighbour opens at once ${label}`,
    JSON.stringify(warm),
  );

  // Onto the tooltip and it stays; Escape closes it and the focus stays.
  await pointAt(page, testIdOf("tip-breakdown"));
  await page.waitForTimeout(500);
  const card = await page.locator(`${TIP}:not([data-state="closing"])`).boundingBox();
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2, { steps: 4 });
  await page.waitForTimeout(400);
  check((await readTips(page)).length === 1, `tooltip: stays under the pointer ${label}`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  check((await page.locator(TIP).count()) === 0, `tooltip: Escape closes it ${label}`);

  // Across the 4px gaps between the charts of a row: the row's own tooltip never shows.
  await openTooltips(page);
  await page.evaluate((s) => {
    window.__rowTips = 0;
    const count = () => {
      for (const el of document.querySelectorAll(s)) if (el.textContent.includes("in all")) window.__rowTips++;
    };
    window.__rowWatch = new MutationObserver(count);
    window.__rowWatch.observe(document.body, { childList: true, subtree: true, characterData: true });
  }, TIP);
  await pointAt(page, testIdOf("tip-part-1-kind"));
  await page.waitForTimeout(500);
  const parts = [];
  for (const id of ["kind", "pool", "outcome"]) {
    parts.push(await page.locator(testIdOf(`tip-part-1-${id}`)).boundingBox());
  }
  const middle = parts[0].y + parts[0].height / 2;
  for (const [i, j, title] of [
    [0, 1, "By pool"],
    [1, 2, "By outcome"],
    [2, 1, "By pool"],
    [1, 0, "By kind"],
  ]) {
    const [a, b] = i < j ? [parts[i], parts[j]] : [parts[j], parts[i]];
    await page.mouse.move((a.x + a.width + b.x) / 2, middle);
    await page.waitForTimeout(50);
    await page.mouse.move(parts[j].x + parts[j].width / 2, middle);
    await page.waitForTimeout(30);
    const now = await readTips(page);
    check(
      now.length === 1 && now[0].text.startsWith(title),
      `tooltip: ${title} opens at once across a gap ${label}`,
      JSON.stringify(now),
    );
  }
  check((await page.evaluate(() => window.__rowTips)) === 0, `tooltip: the row never flashes in a gap ${label}`);
  // Resting on the row, off its charts, does open it.
  await pointAt(page, `${testIdOf("tip-row-1")} > td:first-child`);
  await page.waitForTimeout(700);
  const row = await readTips(page);
  check(row.length === 1 && row[0].text.includes("in all"), `tooltip: the row opens when rested on ${label}`);
  await page.evaluate(() => window.__rowWatch.disconnect());

  // The keyboard: focus opens at once, a press on the way to focus does not.
  await openTooltips(page);
  await page.locator(testIdOf("tip-prose")).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(60);
  const focused = await readTips(page);
  check(focused.length === 1, `tooltip: keyboard focus opens it at once ${label}`, JSON.stringify(focused));
  await page.keyboard.press("Tab");
  await page.waitForTimeout(60);
  const next = await readTips(page);
  check(
    next.length === 1 && next[0].text.startsWith("Reads the ledger"),
    `tooltip: moves with the focus ${label}`,
    JSON.stringify(next),
  );
  await page.locator(testIdOf("tip-touch")).click();
  await page.waitForTimeout(600);
  check((await readTips(page)).length === 0, `tooltip: a press closes it and keeps it closed ${label}`);

  // The chart: one tooltip on a point follows the pointer and lets it through.
  await openTooltips(page);
  const chart = await pointAt(page, testIdOf("tip-chart"));
  let scrubbed = 0;
  // Past the entrance; from here on it only follows.
  await page.waitForTimeout(250);
  for (const share of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    await page.mouse.move(chart.x + chart.width * share, chart.y + chart.height - 4);
    await page.waitForTimeout(40);
    const at = await page.evaluate(
      ([chartSel, tipSel]) => {
        const svg = document.querySelector(chartSel);
        const tip = document.querySelector(tipSel);
        const bar = svg.querySelector("[data-on]")?.getBoundingClientRect();
        const r = tip?.getBoundingClientRect();
        return {
          day: tip?.textContent.startsWith(`Dec ${Number(svg.dataset.hover) + 1}`),
          gap: bar && r ? bar.top - r.bottom : null,
          through: tip ? getComputedStyle(tip).pointerEvents : null,
          inset: r ? Math.min(r.left, r.top, innerWidth - r.right) : -1,
        };
      },
      [testIdOf("tip-chart"), TIP],
    );
    if (at.day && Math.abs(at.gap - 14) <= 1 && at.through === "none" && at.inset >= 7.5) scrubbed++;
    else check(false, `tooltip: follows the chart at ${share} ${label}`, JSON.stringify(at));
  }
  check(scrubbed === 5, `tooltip: scrubs the chart 14px above each bar ${label}`, `${scrubbed} of 5`);
  await page.mouse.move(2, 2);
  await page.waitForTimeout(250);
  check((await page.locator(TIP).count()) === 0, `tooltip: leaves with the chart's pointer ${label}`);

  // Inside a popup: above it, and Escape takes the tooltip, then the popup.
  await page.locator(testIdOf("tip-popup")).scrollIntoViewIfNeeded();
  await page.locator(testIdOf("tip-popup")).click();
  await page.waitForTimeout(250);
  await page.locator(testIdOf("tip-inner")).focus();
  await pointAt(page, testIdOf("tip-inner"));
  await page.waitForTimeout(550);
  const popup = () =>
    page.evaluate((tipSel) => {
      const pop = document.querySelector('[data-testid="tip-popup-popup"]:not([data-state="closing"])');
      return {
        popup: pop ? Number(getComputedStyle(pop).zIndex) : null,
        tip: Number(getComputedStyle(document.querySelector(tipSel) ?? document.body).zIndex) || null,
        focus: document.activeElement?.getAttribute("data-testid"),
      };
    }, `${TIP}:not([data-state="closing"])`);
  const both = await popup();
  check(both.popup >= 200 && both.tip > both.popup, `tooltip: stacks above its popup ${label}`, JSON.stringify(both));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  const first = await popup();
  check(
    first.popup !== null && first.tip === null && first.focus === "tip-inner",
    `tooltip: the first Escape closes only the tooltip ${label}`,
    JSON.stringify(first),
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  const second = await popup();
  check(
    second.popup === null && second.focus === "tip-popup",
    `tooltip: the second Escape closes the popup ${label}`,
    JSON.stringify(second),
  );

  // A nested scope's tooltip is drawn in that scope's look.
  for (const theme of THEMES) {
    await pointAt(page, testIdOf(`tip-scope-s2-air-${theme}`));
    await page.waitForTimeout(550);
    const scoped = await readTips(page);
    const same = await page.evaluate(
      ([tipSel, still]) => {
        const of = (el) => {
          const { backgroundColor, borderTopColor, color, fontFamily, borderTopLeftRadius } = getComputedStyle(el);
          return JSON.stringify({ backgroundColor, borderTopColor, color, fontFamily, borderTopLeftRadius });
        };
        const tip = document.querySelector(tipSel);
        return tip !== null && of(tip) === of(document.querySelector(still));
      },
      [`${TIP}:not([data-state="closing"])`, `[data-tip-still="s2-air/${theme}"]`],
    );
    check(scoped[0]?.theme === theme && same, `tooltip: carries a ${theme} scope ${label}`, JSON.stringify(scoped));
  }

  // Every side and alignment keeps it inside the viewport.
  for (const side of ["top", "bottom", "left", "right"]) {
    for (const align of ["start", "center", "end"]) {
      await openTooltips(page);
      await page.evaluate((knobs) => window.__LEDGER_LAB__.setKnobs("tooltip", knobs), { side, align });
      await pointAt(page, testIdOf("tip-breakdown"));
      await page.waitForTimeout(500);
      const [tip] = await readTips(page);
      check(tip?.inset >= 7.5, `tooltip: ${side} ${align} stays in the viewport ${label}`, JSON.stringify(tip));
    }
  }
  await openTooltips(page);
}

// An app's unlayered resets do not reach the card, a finger never opens it, and reduced motion takes it away at once.
async function checkTooltipHosts(browser, base, errors) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  watch(page, errors);
  await page.addInitScript(PAGE_HELPERS);
  await page.goto(`${base}${TIP_PAGE}`);
  const look = async () => {
    await openTooltips(page);
    await pointAt(page, testIdOf("tip-breakdown"));
    await page.waitForTimeout(550);
    return page.evaluate((s) => {
      const tip = document.querySelector(s);
      // Boxes from the card's own corner: the resets may move the page, and the card with its trigger.
      const from = window.__qa.rect(tip);
      return JSON.stringify(
        [tip, ...tip.querySelectorAll("*")].map((el) => {
          const { color, font, padding, margin, display, backgroundColor, borderTopColor } = getComputedStyle(el);
          const box = window.__qa.rect(el);
          // A row is display: contents and has no box; its cells do.
          const at = display === "contents" ? [] : [box.x - from.x, box.y - from.y, box.w, box.h];
          const style = { color, font, padding, margin, display, backgroundColor, borderTopColor };
          return { name: el.className, ...style, at: at.map((v) => v.toFixed(1)) };
        }),
      );
    }, TIP);
  };
  const calm = await look();
  await page.addStyleTag({
    content:
      ':where(div, span):where(:not([class^="lu-"], [class*=" lu-"], [class^="lab"], #root)) { color: red; font: 20px serif }',
  });
  const [was, now] = [JSON.parse(calm), JSON.parse(await look())];
  const differs = was.findIndex((el, i) => JSON.stringify(el) !== JSON.stringify(now[i]));
  check(
    was.length > 10 && was.length === now.length && differs === -1,
    "tooltip: a guarded host reset leaves the card as it is",
    JSON.stringify([was[differs], now[differs]]),
  );
  await page.close();

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const touch = await phone.newPage();
  watch(touch, errors);
  await touch.goto(`${base}${TIP_PAGE}`);
  await touch.evaluate((s) => {
    window.__tips = 0;
    new MutationObserver(() => {
      window.__tips += document.querySelectorAll(s).length;
    }).observe(document.body, { childList: true, subtree: true });
  }, TIP);
  for (const id of ["tip-touch", "tip-touch", "tip-breakdown", "tip-row-0", "tip-part-0-pool", "tip-chart"]) {
    await touch.locator(testIdOf(id)).scrollIntoViewIfNeeded();
    await touch.locator(testIdOf(id)).tap();
    await touch.waitForTimeout(500);
  }
  const tapped = await touch.evaluate(() => ({
    tips: window.__tips,
    taps: document.querySelector('[data-testid="tip-taps"]').textContent,
  }));
  check(tapped.tips === 0 && tapped.taps === "2", "tooltip: taps click and never open one", JSON.stringify(tapped));
  await phone.close();

  const reduced = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  watch(reduced, errors);
  await reduced.addInitScript(PAGE_HELPERS);
  await reduced.goto(`${base}${TIP_PAGE}`);
  await openTooltips(reduced);
  await pointAt(reduced, testIdOf("tip-prose"));
  await reduced.waitForTimeout(500);
  const still = await reduced.evaluate(async (s) => {
    const tip = document.querySelector(s);
    const duration = tip ? getComputedStyle(tip).transitionDuration : "missing";
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    return { duration, gone: !document.querySelector(s) };
  }, TIP);
  check(
    still.gone && still.duration.split(",").every((d) => Number.parseFloat(d) === 0),
    "tooltip: reduced motion takes it away with Escape, no transition",
    JSON.stringify(still),
  );
  await reduced.close();
}

// The look menu's square trigger never changes its box, and its footer is under the theme switch and in the Tab cycle.
async function checkLookTrigger(page, label) {
  await page.mouse.move(2, 2);
  await go(page, "/library/controls/look-menu");
  const start = await page.evaluate(() => window.__LEDGER_LAB__.getState());
  const boxes = '.lu-look-btn[data-trigger="icon"], .lu-look-btn[data-trigger="icon"] ~ [data-sibling]';
  const read = () => page.evaluate((s) => window.__qa.rects(s), boxes);
  const before = await read();
  const height = await page.evaluate(() => {
    const button = document.querySelector('.lu-look-btn[data-trigger="icon"]');
    return Number.parseFloat(getComputedStyle(button).getPropertyValue("--lu-ctl-h"));
  });
  check(
    before.length === 2 && Math.abs(before[0].w - height) < 0.01 && Math.abs(before[0].h - height) < 0.01,
    `look menu icon is a square as tall as a control ${label}`,
    JSON.stringify(before[0]),
  );
  const trigger = page.locator('.lu-look-btn[data-trigger="icon"]');
  check(
    (await trigger.getAttribute("title")) === "Look and theme" &&
      /^Look: .+, (Light|Dim)$/.test(await trigger.getAttribute("aria-label")),
    `look menu icon has a name and a title ${label}`,
  );
  await trigger.hover();
  await page.waitForTimeout(120);
  let worst = worstDelta(before, await read());
  await trigger.click();
  await page.waitForTimeout(250);
  worst = Math.max(worst, worstDelta(before, await read()));
  const dialog = page.getByRole("dialog", { name: "Look and theme" });
  const footer = await dialog.evaluate((el) => {
    const foot = el.querySelector(".lu-look-footer");
    const theme = el.querySelector(".lu-seg").getBoundingClientRect();
    const box = foot.getBoundingClientRect();
    return {
      under: box.top - theme.bottom,
      rule: getComputedStyle(foot).borderTopWidth,
      last: el.lastElementChild === foot,
      cut: el.scrollWidth > el.clientWidth,
      inset: Math.min(el.getBoundingClientRect().left, innerWidth - el.getBoundingClientRect().right),
    };
  });
  check(
    footer.under > 0 && footer.rule === "1px" && footer.last && !footer.cut && footer.inset >= 7.5,
    `look menu footer sits under the theme switch ${label}`,
    JSON.stringify(footer),
  );
  // Tab from the first control visits the footer's, then comes back.
  const active = () => page.evaluate(() => document.activeElement?.closest("a, input, button")?.className ?? "");
  await dialog.getByRole("combobox").focus();
  const visited = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    visited.push(await active());
  }
  check(
    visited.join(" ") === "lu-seg-opt lu-cb-input lab-look-link lu-sel",
    `look menu Tab cycle goes through the footer ${label}`,
    visited.join(" > "),
  );
  // The other theme, picked in the menu itself: the same box.
  const other = start.theme === "dark" ? "Light" : "Dim";
  await dialog.getByRole("radio", { name: other }).click();
  await page.waitForTimeout(250);
  worst = Math.max(worst, worstDelta(before, await read()));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  await setState(page, start);
  await page.waitForTimeout(200);
  worst = Math.max(worst, worstDelta(before, await read()));
  check(worst <= SHIFT_LIMIT, `look menu icon never moves ${label}`, `${worst.toFixed(2)}px`);
}

// Options with a full name and a data- hook: found by both, and as still as the rest.
async function checkSegmentedOptions(page, label) {
  await go(page, "/library/controls/segmented");
  const options = '[data-specimen="segmented"] [data-range]';
  const before = await page.evaluate((s) => window.__qa.rects(s), options);
  for (const [name, range] of [
    ["Last 7 days", "7"],
    ["Last 90 days", "90"],
    ["Last 30 days", "30"],
  ]) {
    await page.getByRole("radio", { name, exact: true }).click();
    await page.waitForTimeout(200);
    const chosen = page.locator(`${options}[data-state="on"]`);
    const on = await chosen.evaluateAll((els) => els.map((el) => el.dataset.range));
    check(on.join() === range, `segmented option "${name}" by name and data-range ${label}`, on.join());
  }
  const shift = worstDelta(before, await page.evaluate((s) => window.__qa.rects(s), options));
  check(before.length === 3 && shift <= SHIFT_LIMIT, `segmented options stay put ${label}`, `${shift.toFixed(2)}px`);
}

// The tiling dashboard fills the viewport under the top bar: .lab-main never scrolls, and on a desktop the toolbar's top
// and the bottom status strip line up with the sidebar card's top and bottom.
async function checkTilingFills(page, label) {
  const m = await page.evaluate(() => {
    const main = document.querySelector(".lab-main");
    const rect = (s) => document.querySelector(s)?.getBoundingClientRect();
    const nav = rect(".lab-nav-wrap");
    const bar = rect(".lab-tl-toolbar");
    const status = rect(".lab-tl-status");
    const frame = rect(".lab-tl-frame");
    const wide = innerWidth > 900;
    return {
      y: main.scrollHeight - main.clientHeight,
      x: main.scrollWidth - main.clientWidth,
      wide,
      top: wide && nav && bar ? Math.abs(bar.top - nav.top) : 0,
      bottom: wide && nav && status ? Math.abs(status.bottom - nav.bottom) : 0,
      statusH: status ? status.height : 0,
      barH: bar ? bar.height : 0,
      width: innerWidth,
      // The strip sits right under the workspace.
      under: status && frame ? status.top - frame.bottom : 0,
      h1: document.querySelectorAll(".lab-page h1").length,
    };
  });
  check(Math.abs(m.statusH - 18) <= 0.5, `tiling status strip is 18px ${label}`, `${m.statusH}px`);
  check(m.under >= 0 && m.under <= 12, `tiling status strip sits under the workspace ${label}`, `${m.under}px`);
  // The filters, the engine link and Reset layout fit one line wherever the workspace is wide (a control is <= 28px).
  if (m.width >= 1400) check(m.barH <= 34, `tiling toolbar is a single line ${label}`, `${m.barH}px at ${m.width}`);
  check(m.y <= 1 && m.x <= 1, `tiling dashboard has no outer scroll ${label}`, JSON.stringify(m));
  check(m.h1 === 1, `tiling dashboard keeps its h1 ${label}`, String(m.h1));
  if (m.wide) {
    check(m.top <= 1, `tiling toolbar top lines up with the sidebar ${label}`, `${m.top.toFixed(2)}px`);
    check(m.bottom <= 1, `tiling status strip bottom lines up with the sidebar ${label}`, `${m.bottom.toFixed(2)}px`);
  }
}

// ---------- popover, modal, drawer, copying ----------

const EXIT = 260;
const focusId = (page) =>
  page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.tagName ?? null);
const shown = (page, id) => page.locator(`:not([data-state="closing"]) > ${testIdOf(id)}`).count();

/** Opens a specimen page at the top, with its knobs as given. */
async function openOverlays(page, part, knobs = {}) {
  await page.mouse.move(2, 2);
  await go(page, `/library/controls/${part}`);
  await page.evaluate(
    ([id, patch]) => {
      window.__LEDGER_LAB__.resetKnobs();
      window.__LEDGER_LAB__.setKnobs(id, patch);
      document.querySelector(".lab-main").scrollTop = 0;
    },
    [part, knobs],
  );
  await page.waitForTimeout(80);
}

/** An overlay's surface as painted: contrast of its text, its edge, its box and its place in the pile. */
function readSurface(page, selector) {
  return page.evaluate((s) => {
    const qa = window.__qa;
    const el = document.querySelector(s);
    if (!el) return null;
    const color = (node, property) => qa.parse(getComputedStyle(node).getPropertyValue(property));
    const bg = color(el, "background-color");
    const text = [...el.querySelectorAll("*")].filter(
      (node) =>
        !node.closest(":disabled, .lu-btn, .lu-chip, .lu-sel, .lu-date, .lab-ov-head") &&
        [...node.childNodes].some((child) => child.nodeType === 3 && child.data.trim()) &&
        getComputedStyle(node).visibility === "visible",
    );
    const r = el.getBoundingClientRect();
    const scrim = el.previousElementSibling?.classList.contains("lu-scrim") ? el.previousElementSibling : null;
    const veil = scrim ? color(scrim, "background-color") : null;
    const paper = color(document.body, "background-color");
    const over = veil ? [0, 1, 2].map((i) => veil[i] * veil[3] + paper[i] * (1 - veil[3])).concat(1) : null;
    return {
      text: text.length ? Math.min(...text.map((node) => qa.ratio(color(node, "color"), bg))) : 99,
      opaque: bg[3] === 1,
      state: el.dataset.state,
      opacity: Number(getComputedStyle(el).opacity),
      z: Number(getComputedStyle(el).zIndex),
      scrimZ: scrim ? Number(getComputedStyle(scrim).zIndex) : null,
      dims: over ? qa.lum(paper) - qa.lum(over) : 0,
      box: { l: r.left, t: r.top, r: innerWidth - r.right, b: innerHeight - r.bottom, w: r.width, h: r.height },
      topmost: el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 20))),
      cut: el.scrollWidth > el.clientWidth + 1,
      theme: el.closest("[data-ledger-scope]")?.getAttribute("data-theme") ?? null,
    };
  }, selector);
}

// Every state: the surfaces read, stand above the page, and nothing beside a trigger or in a copy button moves.
async function checkOverlayStates(page, label) {
  const boxes = "[data-specimen] .lu-btn, [data-specimen] [data-sibling], [data-specimen] .lu-lbl, .lab-top > *";
  for (const [part, open, surface, knobs] of [
    ["popover", "popover-main", ".lu-popover", {}],
    ["modal", "modal-main", ".lu-modal-panel", {}],
    ["drawer", "drawer-open-burst", ".lu-drawer-panel", { mode: "overlay" }],
    ["drawer", "drawer-page", ".lu-drawer-panel", {}],
  ]) {
    await openOverlays(page, part, knobs);
    const before = await page.evaluate((s) => window.__qa.rects(s), boxes);
    await page.locator(testIdOf(open)).click();
    await page.waitForTimeout(EXIT);
    const at = await readSurface(page, surface);
    const what = `${open} ${label}`;
    check(at?.state === "open" && at.opacity === 1 && at.opaque, `overlay opens ${what}`, JSON.stringify(at));
    check(at?.text >= 4.5, `overlay text at 4.5:1 ${what}`, at?.text.toFixed(2));
    check(at?.topmost && at.z > 200, `overlay stands above the page ${what}`, JSON.stringify(at));
    if (surface !== ".lu-popover") {
      check(at?.dims > 0.004 && at.scrimZ < at.z, `scrim dims the page under it ${what}`, JSON.stringify(at));
    }
    const inside = surface === ".lu-drawer-panel" ? -0.5 : 7.5;
    check(
      Math.min(at.box.l, at.box.t, at.box.r, at.box.b) >= inside && !at.cut,
      `overlay inside the window, nothing cut ${what}`,
      JSON.stringify(at),
    );
    // The drawer in the page is a sibling of what is measured: its own buttons came with it.
    if (open !== "drawer-open-burst") {
      const moved = await maxShift(page, before, boxes);
      check(moved <= SHIFT_LIMIT, `nothing moves beside an open overlay ${what}`, `${moved}px`);
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(EXIT);
    check((await page.locator(surface).count()) === 0, `Escape closes it ${what}`);
    check((await focusId(page)) === open, `focus back on its trigger ${what}`, String(await focusId(page)));
  }
  await checkFlash(page, label);
}

/** "✓ Copied" comes and goes without a box changing by any amount, and can be read. */
async function checkFlash(page, label) {
  const parts = '[data-specimen="copy-button"] :is(.lu-copy, .lu-flash, .lu-flash > *, .lu-copy-icon, [data-sibling])';
  for (const size of ["md", "sm"]) {
    await openOverlays(page, "copy-button", { size });
    const before = await page.evaluate((s) => window.__qa.rects(s), parts);
    const button = page.locator('[data-specimen="copy-button"] .lu-copy').first();
    await button.click();
    let worst = 0;
    for (const wait of [20, 60, 120]) {
      worst = Math.max(worst, await maxShift(page, before, parts));
      await page.waitForTimeout(wait);
    }
    const said = await button.evaluate((el) => {
      const qa = window.__qa;
      const on = el.querySelector(".lu-flash-copied");
      return {
        copied: el.hasAttribute("data-copied"),
        shown: Number(getComputedStyle(on).opacity),
        label: Number(getComputedStyle(el.querySelector(".lu-flash-label")).opacity),
        ratio: qa.ratio(qa.parse(getComputedStyle(on).color), qa.parse(getComputedStyle(el).backgroundColor)),
      };
    });
    check(
      said.copied && said.shown === 1 && said.label === 0 && said.ratio >= 4.5,
      `copy button says Copied ${size} ${label}`,
      JSON.stringify(said),
    );
    worst = Math.max(worst, await maxShift(page, before, parts));
    await page.waitForTimeout(1500);
    worst = Math.max(worst, await maxShift(page, before, parts));
    check(!(await button.evaluate((el) => el.hasAttribute("data-copied"))), `and stops after 1.5s ${size} ${label}`);
    check(worst === 0, `copy flash moves nothing at all ${size} ${label}`, `${worst}px`);
  }
}

async function checkPopovers(page, label) {
  await openOverlays(page, "popover");
  await page.locator(testIdOf("popover-main")).click();
  await page.waitForTimeout(EXIT);
  const inside = await page.evaluate(() => document.activeElement?.closest(".lu-popover") !== null);
  check(inside, `popover: focus moves in ${label}`);
  await page.locator(".lu-popover .lu-sel").click();
  await page.waitForTimeout(EXIT);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(EXIT);
  check(
    (await page.locator('[role="listbox"]').count()) === 0 && (await shown(page, "popover-main-popup")) === 1,
    `popover: Escape closes its list first ${label}`,
  );
  await page.locator(".lab-page-head h1").click();
  await page.waitForTimeout(EXIT);
  check((await shown(page, "popover-main-popup")) === 0, `popover: a press outside closes it ${label}`);
  check((await focusId(page)) !== "popover-main", `popover: a press outside keeps the focus it took ${label}`);

  // One popover for the chart: it goes to each day pressed, and never closes in between.
  const bar = (day) => page.locator(`.lab-ov-bar[data-day="${day}"]`);
  await bar(1).scrollIntoViewIfNeeded();
  await bar(1).click();
  await page.waitForTimeout(EXIT);
  await page.evaluate(() => {
    window.__same = document.querySelector(".lab-ov-day");
  });
  for (const day of [6, 12]) {
    await bar(day).click();
    await page.waitForTimeout(60);
    const at = await page.evaluate((d) => {
      const el = document.querySelector(".lab-ov-day");
      const a = document.querySelector(`.lab-ov-bar[data-day="${d}"]`).getBoundingClientRect();
      const r = el?.getBoundingClientRect();
      const free = r && r.left > 8.5 && innerWidth - r.right > 8.5;
      return {
        same: el === window.__same,
        off: free ? Math.abs(r.left + r.width / 2 - (a.left + a.width / 2)) : 0,
        text: el?.textContent,
        inside: el?.contains(document.activeElement),
      };
    }, day);
    check(
      at.same && at.off <= 1 && at.inside && at.text.includes(`Dec ${day + 8}`),
      `popover: moves to day ${day} without closing ${label}`,
      JSON.stringify(at),
    );
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(EXIT);
  const back = await page.evaluate(() => document.activeElement?.getAttribute("data-day"));
  check(back === "12", `popover: focus goes back to the day it was on ${label}`, String(back));

  // Its anchor scrolls out of a box: partly out it stays, all the way out it goes.
  await page.locator(testIdOf("popover-lost")).scrollIntoViewIfNeeded();
  await page.locator(testIdOf("popover-lost")).click();
  await page.waitForTimeout(EXIT);
  const scroller = page.locator(testIdOf("popover-scroller"));
  const partly = await scroller.evaluate((box) => {
    const button = box.querySelector("button");
    const cut = button.getBoundingClientRect().bottom - box.getBoundingClientRect().top - box.clientTop;
    box.scrollTop = Math.floor(cut - 8);
    return box.scrollTop;
  });
  await page.waitForTimeout(80);
  check(
    (await shown(page, "popover-lost-popup")) === 1,
    `popover: stays with a partly hidden anchor ${label}`,
    `${partly}`,
  );
  await scroller.evaluate((box) => box.scrollBy(0, 40));
  await page.waitForTimeout(EXIT);
  check((await shown(page, "popover-lost-popup")) === 0, `popover: goes with a hidden anchor ${label}`);

  await page.locator(testIdOf("popover-scoped")).scrollIntoViewIfNeeded();
  await page.locator(testIdOf("popover-scoped")).click();
  await page.waitForTimeout(EXIT);
  const [scoped, theme] = await page.evaluate(() => [
    document.querySelector(".lu-popover")?.closest("[data-ledger-scope]")?.getAttribute("data-theme"),
    window.__LEDGER_LAB__.getState().theme,
  ]);
  check(scoped === (theme === "dark" ? "light" : "dark"), `popover: wears its scope ${label}`, String(scoped));
  await page.keyboard.press("Escape");
}

async function checkModals(page, label) {
  await openOverlays(page, "modal");
  const main = page.locator(testIdOf("modal-main"));
  await main.click();
  await page.waitForTimeout(EXIT);

  // Tab goes round inside it, both ways, with real keys.
  for (const key of ["Tab", "Shift+Tab"]) {
    const seen = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press(key);
      seen.push(await page.evaluate(() => document.activeElement?.closest(".lu-modal-panel") !== null));
    }
    check(seen.every(Boolean), `modal: ${key} stays inside ${label}`, JSON.stringify(seen));
  }

  // Tooltip, list, popover, dialog: one Escape each.
  await page.locator(testIdOf("modal-popover")).click();
  await page.waitForTimeout(EXIT);
  await page.locator(testIdOf("modal-popover-tip")).focus();
  await pointAt(page, testIdOf("modal-popover-tip"));
  await page.waitForTimeout(600);
  const pile = await page.evaluate((tip) => {
    const z = (s) => Number(getComputedStyle(document.querySelector(s) ?? document.body).zIndex) || 0;
    return [z(".lu-scrim"), z(".lu-modal-panel"), z(".lu-popover"), z(tip)];
  }, TIP);
  check(
    pile.every((z, i) => i === 0 || z > pile[i - 1]),
    `modal: scrim, dialog, popover and tooltip in that order ${label}`,
    JSON.stringify(pile),
  );
  const layers = async () => [
    (await page.locator(`${TIP}:not([data-state="closing"])`).count()) > 0,
    (await page.locator('.lu-popover:not([data-state="closing"])').count()) > 0,
    (await page.locator('.lu-modal-panel:not([data-state="closing"])').count()) > 0,
  ];
  const peeled = [await layers()];
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(EXIT);
    peeled.push(await layers());
  }
  check(
    JSON.stringify(peeled) ===
      JSON.stringify([
        [true, true, true],
        [false, true, true],
        [false, false, true],
        [false, false, false],
      ]),
    `modal: one layer per Escape ${label}`,
    JSON.stringify(peeled),
  );
  check(
    (await focusId(page)) === "modal-main",
    `modal: focus back on its button ${label}`,
    String(await focusId(page)),
  );

  // The backdrop: an open popover goes first, a double click reaches nothing under it.
  await main.click();
  await page.waitForTimeout(EXIT);
  await page.locator(testIdOf("modal-popover")).click();
  await page.waitForTimeout(EXIT);
  await page.mouse.click(4, 4);
  await page.waitForTimeout(EXIT);
  check(
    JSON.stringify(await layers()) === "[false,false,true]",
    `modal: the backdrop closes only the popover on it ${label}`,
  );
  await page.evaluate(() => {
    window.__hits = [];
    const note = (event) => window.__hits.push(event.target.closest(".lu-overlay") ? "scrim" : "page");
    document.addEventListener("click", note, { capture: true, signal: AbortSignal.timeout(500) });
  });
  await page.mouse.dblclick(4, 4);
  await page.waitForTimeout(EXIT);
  check(JSON.stringify(await layers()) === "[false,false,false]", `modal: the backdrop closes it ${label}`);
  const hits = (await page.evaluate(() => window.__hits)).join(" ");
  check(hits === "scrim scrim", `modal: a double click reaches nothing under it ${label}`, hits);
  check((await focusId(page)) === "modal-main", `modal: focus back after the backdrop ${label}`);

  // Busy: held Escape and the backdrop wait, then the focus is on the button that took the old one's place.
  await page.locator(testIdOf("modal-run")).click();
  await page.waitForTimeout(EXIT);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(60);
  for (let i = 0; i < 6; i++) await page.keyboard.press("Escape");
  await page.mouse.click(4, 4);
  await page.waitForTimeout(120);
  const busy = await page.evaluate(() => ({
    step: document.querySelector('[data-testid="modal-run-body"]')?.dataset.step,
    busy: document.querySelector(".lu-modal-panel")?.getAttribute("aria-busy"),
    inside: document.activeElement?.closest(".lu-modal-panel") !== null,
  }));
  check(
    busy.step === "running" && busy.busy === "true" && busy.inside,
    `modal: busy keeps it open with the focus inside ${label}`,
    JSON.stringify(busy),
  );
  await page.waitForTimeout(1700);
  const done = await page.evaluate(() => document.activeElement?.textContent);
  check(done === "Done", `modal: the next step takes the focus ${label}`, String(done));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(EXIT);
  check((await focusId(page)) === "modal-run", `modal: and gives it back ${label}`, String(await focusId(page)));

  // Longer than the window: it scrolls to its end, 16px inside, and the page stays where it is.
  const long = page.locator(testIdOf("modal-long"));
  await long.scrollIntoViewIfNeeded();
  await long.click();
  await page.waitForTimeout(EXIT);
  const mainAt = await page.evaluate(() => document.querySelector(".lab-main").scrollTop);
  const panel = await readSurface(page, ".lu-modal-panel");
  await page.mouse.move(panel.box.l + panel.box.w / 2, panel.box.t + panel.box.h / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 900);
  await page.waitForTimeout(200);
  const end = await page.evaluate(() => {
    const el = document.querySelector(".lu-modal-panel");
    return {
      left: el.scrollHeight - el.clientHeight - el.scrollTop,
      page: document.querySelector(".lab-main").scrollTop,
      locked: document.body.style.overflow,
    };
  });
  check(
    end.left <= 1 && end.page === mainAt && end.locked === "hidden" && Math.min(panel.box.t, panel.box.b) >= 15.5,
    `modal: a long one scrolls inside, the page does not ${label}`,
    JSON.stringify({ ...end, mainAt, box: panel.box }),
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(EXIT);
  check((await page.evaluate(() => document.body.getAttribute("style") ?? "")) === "", `modal: lock undone ${label}`);

  await page.locator(testIdOf("modal-scoped")).scrollIntoViewIfNeeded();
  await page.locator(testIdOf("modal-scoped")).click();
  await page.waitForTimeout(EXIT);
  const theme = await page.evaluate(() => window.__LEDGER_LAB__.getState().theme);
  const scoped = await readSurface(page, ".lu-modal-panel");
  check(
    scoped.theme === (theme === "dark" ? "light" : "dark") && scoped.text >= 4.5,
    `modal: wears the scope it opened from ${label}`,
    JSON.stringify(scoped),
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(EXIT);

  for (const [size, width] of [
    ["sm", 360],
    ["md", 480],
    ["lg", 640],
    ["xl", 880],
    ["full", 99999],
  ]) {
    await openOverlays(page, "modal", { size });
    await main.click();
    await page.waitForTimeout(EXIT);
    const at = await readSurface(page, ".lu-modal-panel");
    const room = page.viewportSize().width - 32;
    check(
      Math.abs(at.box.w - Math.min(width, room)) <= 1 && Math.abs(at.box.l - at.box.r) <= 1 && !at.cut,
      `modal: ${size} is as wide as it says ${label}`,
      JSON.stringify(at.box),
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(EXIT);
  }
}

async function checkDrawers(page, label) {
  for (const side of ["right", "left"]) {
    const what = `${side} ${label}`;
    await openOverlays(page, "drawer", { side });
    const split = page.locator(testIdOf("drawer-split"));
    await split.scrollIntoViewIfNeeded();
    // Inline: it slides in by its own width, and the list gives way step by step.
    const widths = await split.evaluate(async (row) => {
      const out = [];
      const list = row.querySelector(".lab-ov-main");
      const read = () => {
        const drawer = row.querySelector(".lu-drawer-panel");
        const r = row.getBoundingClientRect();
        const d = drawer?.getBoundingClientRect();
        out.push([
          list.getBoundingClientRect().width,
          d ? Math.max(0, Math.min(d.right, r.right) - Math.max(d.left, r.left)) : 0,
          d?.width ?? 0,
        ]);
      };
      read();
      // As a pointer does it: the focus first, then the click.
      row.querySelector('[data-testid="drawer-open-burst"]').focus();
      row.querySelector('[data-testid="drawer-open-burst"]').click();
      const start = performance.now();
      while (performance.now() - start < 260) {
        await new Promise((next) => requestAnimationFrame(next));
        read();
      }
      return out;
    });
    const last = widths.at(-1);
    const between = widths.filter(([list]) => list < widths[0][0] - 2 && list > last[0] + 2).length;
    check(between >= 2, `drawer: inline slides in, no jump ${what}`, `${between} steps, ${JSON.stringify(last)}`);
    check(
      widths.slice(1).every(([list, seen]) => Math.abs(list + seen - widths[0][0]) <= 1.5),
      `drawer: the list and what shows of it fill the row at every step ${what}`,
    );
    check(
      widths.filter(([, , w]) => w > 0).every(([, , w]) => Math.abs(w - last[2]) <= 0.5),
      `drawer: its content never reflows on the way ${what}`,
    );
    check((await focusId(page)) === "drawer-open-burst", `drawer: inline leaves the focus alone ${what}`);

    // A note, a scroll position and the focus survive the change to an overlay and back.
    await page.locator(testIdOf("drawer-note")).fill("not saved yet");
    await page.locator(testIdOf("drawer-body")).evaluate((el) => {
      el.scrollTop = 60;
      window.__note = document.querySelector('[data-testid="drawer-note"]');
    });
    const keeps = () =>
      page.evaluate(() => {
        const note = document.querySelector('[data-testid="drawer-note"]');
        const panel = note?.closest(".lu-drawer-panel");
        return {
          same: note === window.__note && note.value === "not saved yet" && document.activeElement === note,
          scroll: document.querySelector('[data-testid="drawer-body"]').scrollTop,
          mounts: document.querySelector('[data-testid="drawer-mounts"]').textContent,
          role: panel.getAttribute("role"),
        };
      });
    const inline = await keeps();
    await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("drawer", { mode: "overlay" }));
    await page.waitForTimeout(EXIT);
    const over = await keeps();
    const at = await readSurface(page, ".lu-drawer-panel");
    const edge = side === "right" ? at.box.r : at.box.l;
    check(
      Math.abs(edge) <= 0.5 && Math.abs(at.box.t) <= 0.5 && Math.abs(at.box.b) <= 0.5 && at.topmost,
      `drawer: the overlay fills its edge, above the top bar ${what}`,
      JSON.stringify(at),
    );
    await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("drawer", { mode: "inline" }));
    await page.waitForTimeout(EXIT);
    const again = await keeps();
    check(
      [inline, over, again].every((k) => k.same && k.mounts === "1") &&
        over.role === "dialog" &&
        again.role === "complementary" &&
        inline.scroll > 0 &&
        again.scroll === inline.scroll,
      `drawer: note, focus and scroll survive a change of mode ${what}`,
      JSON.stringify([inline, over, again]),
    );
    // Inline and without a scrim, another row fills the same drawer.
    await page.locator(testIdOf("drawer-open-edge")).focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(60);
    const title = () => page.evaluate(() => document.getElementById("drawer-title")?.textContent);
    check((await title()) === "n-uf Edge", `drawer: another row fills it ${what}`, String(await title()));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(EXIT);
    check((await page.locator(".lu-drawer-panel").count()) === 0, `drawer: Escape closes the inline one ${what}`);
  }
  await openOverlays(page, "drawer", { mode: "overlay", modal: false });
  await page.locator(testIdOf("drawer-open-burst")).click();
  await page.waitForTimeout(EXIT);
  const free = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="drawer-open-edge"]');
    const r = row.getBoundingClientRect();
    return document.elementFromPoint(r.left + 4, r.top + r.height / 2) === row;
  });
  if (free) {
    await page.locator(testIdOf("drawer-open-edge")).click();
    await page.waitForTimeout(60);
    const title = await page.evaluate(() => document.getElementById("drawer-title")?.textContent);
    check(title === "n-uf Edge", `drawer: without a scrim the rows stay live ${label}`, String(title));
    await page.locator(".lab-page-head h1").click({ position: { x: 4, y: 4 } });
  } else {
    await page.keyboard.press("Escape");
  }
  await page.waitForTimeout(EXIT);
  check((await page.locator(".lu-drawer-panel").count()) === 0, `drawer: closes from outside ${label}`);
}

// The clipboard itself: written by the async API, and by the fallback on a page that has none, inside a modal too.
async function checkClipboard(browser, base, errors) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const reader = await context.newPage();
  await reader.goto(`${base}/library`);
  const read = async () => {
    await reader.bringToFront();
    return reader.evaluate(() => navigator.clipboard.readText());
  };
  const rows = "pool          spend\nn-uf Burst  $148.20\nn-uf Fleet   $71.04";
  for (const kind of ["async clipboard", "fallback"]) {
    const page = await context.newPage();
    watch(page, errors);
    await page.addInitScript(PAGE_HELPERS);
    if (kind === "fallback") {
      await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "clipboard", { get: () => undefined }));
    }
    await page.goto(`${base}/library/controls/copy-button`);
    const button = page.locator('[data-specimen="copy-button"] .lu-copy').nth(1);
    await button.focus();
    await page.evaluate(() => {
      const text = document.querySelector(".lab-note").firstChild;
      getSelection().setBaseAndExtent(text, 3, text, 12);
      document.querySelector(".lab-main").scrollTop = 30;
      window.__said = [];
      new MutationObserver(() => {
        const region = document.querySelector("[data-lu-announcer]");
        if (region?.textContent) window.__said.push(region.textContent, region.getAttribute("style"));
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    const state = () =>
      page.evaluate(() => ({
        focus: document.activeElement?.className,
        text: getSelection().toString(),
        scroll: document.querySelector(".lab-main").scrollTop,
        fields: document.querySelectorAll("textarea").length,
      }));
    const before = await state();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(120);
    const after = await state();
    const said = await page.evaluate(() => window.__said);
    check(JSON.stringify(after) === JSON.stringify(before), `${kind}: page as it was`, JSON.stringify([before, after]));
    check(said[0] === "Copied to clipboard" && said[1] === null, `${kind}: announced`, JSON.stringify(said));
    const wrote = await read();
    check(wrote === rows, `${kind}: lines and spaces arrive as they are`, JSON.stringify(wrote));

    await page.bringToFront();
    await go(page, "/library/controls/modal");
    await page.locator(testIdOf("modal-run")).click();
    await page.waitForTimeout(EXIT);
    await page.locator(".lu-modal-panel .lu-copy").click();
    await page.waitForTimeout(120);
    const inModal = await page.evaluate(() => ({
      copied: document.querySelector(".lu-modal-panel .lu-copy").hasAttribute("data-copied"),
      focus: document.activeElement?.closest(".lu-copy") !== null,
    }));
    const command = await read();
    check(
      inModal.copied && inModal.focus && command === "nuf sweep pause",
      `${kind}: works inside a modal`,
      JSON.stringify({ ...inModal, command }),
    );
    // A write that fails shows nothing.
    await page.bringToFront();
    await go(page, "/library/controls/copy-button");
    await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("copy-button", { fails: true }));
    await page.locator('[data-specimen="copy-button"] .lu-copy').first().click();
    await page.waitForTimeout(80);
    const failed = await page.evaluate(() => [
      document.querySelector('[data-testid="copy-last"]').textContent,
      document.querySelectorAll("[data-copied]").length,
    ]);
    check(failed[0] === "failed" && failed[1] === 0, `${kind}: a failed write says nothing`, JSON.stringify(failed));
    await page.close();
  }
  await context.close();
}

// ---------- column widths ----------

// Measuring moves no scroll position and leaves no style or class behind, and a grip starts where the column is drawn.
async function checkColumnWidths(page, label) {
  await go(page, "/library/blocks/column-widths");
  await page.evaluate(() => window.__LEDGER_LAB__.resetKnobs());
  await page.locator(testIdOf("cw-grid")).scrollIntoViewIfNeeded();
  await page.waitForTimeout(120);
  const least = await page.locator(testIdOf("cw-grid-least")).textContent();
  check(/^\d+( \d+){4}$/.test(least), `widths: every column has a least ${label}`, least);

  const state = () =>
    page.evaluate(() => {
      const grid = document.querySelector('[data-testid="cw-grid"]');
      const wraps = [".lab-main", '[data-testid="cw-grid-wrap"]', '[data-testid="cw-fixed-wrap"]'];
      return {
        scroll: wraps.map((s) => [document.querySelector(s).scrollLeft, document.querySelector(s).scrollTop]),
        styles: [grid, ...grid.querySelectorAll("*")].map((el) => el.getAttribute("style")).filter(Boolean),
        classes: document.querySelectorAll('[class*="lu-tbl-measuring"]').length,
        rects: window.__qa.rects('[data-testid="cw-grid"] [role="columnheader"], .lab-cw-fixed th'),
      };
    });
  // As far as each box goes: a table that is narrower for a moment would clamp exactly this.
  await page.evaluate(() => {
    for (const s of ['[data-testid="cw-grid-wrap"]', ".lab-main"]) {
      const box = document.querySelector(s);
      box.scrollTo(box.scrollWidth, box.scrollHeight);
    }
  });
  await page.waitForTimeout(80);
  const { look } = await page.evaluate(() => window.__LEDGER_LAB__.getState());
  const causes = {
    "the event": () => page.evaluate(() => window.dispatchEvent(new Event("ledger-lab:remeasure"))),
    "new content": () => page.evaluate(() => window.__LEDGER_LAB__.setKnobs("column-widths", { long: true })),
    "old content": () => page.evaluate(() => window.__LEDGER_LAB__.setKnobs("column-widths", { long: false })),
  };
  const before = await state();
  for (const [cause, act] of Object.entries(causes)) {
    await act();
    await page.waitForTimeout(120);
    const after = await state();
    check(
      JSON.stringify(after.scroll) === JSON.stringify(before.scroll) && before.scroll[1][1] > 0,
      `widths: ${cause} moves no scroll ${label}`,
      JSON.stringify([before.scroll, after.scroll]),
    );
    check(
      after.classes === 0 && after.styles.length === 1 && !/transition/.test(after.styles[0]),
      `widths: ${cause} leaves no style behind ${label}`,
      JSON.stringify([after.classes, after.styles]),
    );
    check(JSON.stringify(after.rects) === JSON.stringify(before.rects), `widths: ${cause} moves no column ${label}`);
  }
  // Another look is another font: measured again, back to the same numbers with the look.
  await setState(page, { look: look === "s2-ink" ? "s2-paper" : "s2-ink" });
  await page.waitForTimeout(120);
  check((await state()).classes === 0, `widths: another look leaves nothing behind ${label}`);
  await setState(page, { look });
  await page.waitForTimeout(120);
  const again = await page.locator(testIdOf("cw-grid-least")).textContent();
  check(again === least, `widths: the same look, the same least ${label}`, `${least} / ${again}`);

  // A press without a move, then a real drag: nothing jumps in either table.
  for (const [table, col] of [
    [".lab-cw-fixed", "job"],
    [testIdOf("cw-grid"), "branch"],
  ]) {
    const head = page.locator(`${table} [data-lu-col="${col}"]`);
    await head.scrollIntoViewIfNeeded();
    const width = async () => (await head.boundingBox()).width;
    const grip = await head.locator(".lu-grip").boundingBox();
    const start = await width();
    const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(40);
    const pressed = await width();
    await page.mouse.move(x + 1, y);
    await page.waitForTimeout(40);
    const moved = await width();
    await page.mouse.move(x + 24, y, { steps: 4 });
    await page.waitForTimeout(40);
    const dragged = await width();
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.waitForTimeout(60);
    check(
      pressed === start && Math.abs(moved - start - 1) <= 1 && Math.abs(dragged - start - 24) <= 1,
      `widths: a grip starts from the drawn width ${col} ${label}`,
      JSON.stringify({ start, pressed, moved, dragged }),
    );
    check(Math.abs((await width()) - start) <= 0.5, `widths: Escape puts it back ${col} ${label}`);
  }
}

// ---------- patterns ----------

const PATTERN_PAGES = ["stacked-bar", "zoned-meter", "spark-bars", "series-legend", "kpi-grid"];
/** Everything the patterns draw. What an app puts in a slot is its own, but the showcase puts no style there either. */
const PATTERN_ROOTS = ".lu-bar, .lu-meter, .lu-meters, .lu-spark, .lu-legend, .lu-swatch, .lu-kpis";
/** Past every transition of a pattern (--lu-dur-med is 150ms). */
const SETTLED = 220;
const announced = (page) => page.evaluate(() => document.querySelector("[data-lu-announcer]")?.textContent ?? "");

/** Opens a pattern's page at the top and at rest, with its knobs as given and the pointer out of the way. */
async function openPattern(page, part, knobs = {}) {
  await page.mouse.move(2, 2);
  await go(page, `/library/patterns/${part}`);
  await page.evaluate(
    ([id, patch]) => {
      window.__LEDGER_LAB__.resetKnobs();
      window.__LEDGER_LAB__.setKnobs(id, patch);
      document.querySelector(".lab-main").scrollTop = 0;
    },
    [part, knobs],
  );
  await page.waitForTimeout(SETTLED);
}

// The markup in the browser: no inline style, so a strict content security policy lets all of it through; ids that
// url() can name, each once; and nothing to press inside an image.
async function checkPatternMarkup(page, label) {
  for (const part of PATTERN_PAGES) {
    await openPattern(page, part);
    const at = await page.evaluate((roots) => {
      const drawn = new Set([...document.querySelectorAll(roots)].flatMap((el) => [el, ...el.querySelectorAll("*")]));
      const all = [...drawn];
      const idsOf = (name) => all.filter((el) => el.localName === name).map((el) => el.id);
      const lost = (attribute, own) =>
        all
          .map((el) => el.getAttribute(attribute))
          .filter((value) => value?.startsWith("url(") && !own.includes(value.slice(5, -1)));
      const [hatches, clips] = [idsOf("pattern"), idsOf("clipPath")];
      const ids = [...hatches, ...clips];
      return {
        drawn: all.length,
        styled: all.filter((el) => el.hasAttribute("style") || el.localName === "style").map((el) => el.outerHTML),
        ids: ids.every((id) => /^[A-Za-z0-9_-]+$/.test(id)) && new Set(ids).size === ids.length,
        lost: [...lost("fill", hatches), ...lost("clip-path", clips)],
        nested: all.filter((el) => el.matches(".lu-chart svg:not(.lu-mark)")).length,
        pressed: document.querySelectorAll('[role="img"] :is(a, button, input, [tabindex])').length,
      };
    }, PATTERN_ROOTS);
    check(at.drawn > 20, `patterns: ${part} draws ${label}`, String(at.drawn));
    check(at.styled.length === 0, `patterns: no inline style in ${part} ${label}`, at.styled[0]?.slice(0, 160));
    check(
      at.ids && at.lost.length === 0,
      `patterns: hatches and clips of ${part} have their id ${label}`,
      at.lost.join(),
    );
    check(at.nested === 0, `patterns: no nested <svg> to size in ${part} ${label}`, String(at.nested));
    check(at.pressed === 0, `patterns: nothing to press inside an image of ${part} ${label}`, String(at.pressed));
  }
}

/** The lowest contrast of the patterns over every state, printed at the end. */
const patternRatios = [];

// Every state: fills on zones and tracks at 3:1, fresh and stale, muted bars and marks at 3:1, a legend's text at 4.5:1,
// and hiding a series moves nothing.
async function checkPatternStates(page, label) {
  const low = {};
  for (const stale of [false, true]) {
    await openPattern(page, "zoned-meter", { stale });
    const at = await page.evaluate(() => {
      const qa = window.__qa;
      const paint = (el, name) => qa.parse(getComputedStyle(el).getPropertyValue(name));
      // What the filter of a stale meter makes of a color (the matrix of saturate() in Filter Effects).
      const seen = (c, group) => {
        const s = Number(/saturate\(([\d.]+)\)/.exec(getComputedStyle(group).filter)?.[1] ?? 1);
        const by = (r, g, b) => Math.min(255, Math.max(0, r * c[0] + g * c[1] + b * c[2]));
        return [
          by(0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s),
          by(0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s),
          by(0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s),
          1,
        ];
      };
      const meters = [...document.querySelectorAll('[data-testid="zm-tones"] .lu-meter')];
      const panel = paint(document.querySelector(".lab-specimen"), "background-color");
      return {
        meters: meters.length,
        quiet: meters.every((el) => getComputedStyle(el.querySelector(".lu-meter-fills")).filter !== "none"),
        fills: meters.map((el) => {
          const group = el.querySelector(".lu-meter-fills");
          const fill = seen(paint(group.querySelector(".lu-fill"), "fill"), group);
          const grounds = [...el.querySelectorAll(".lu-track, .lu-zone")].map((zone) => paint(zone, "fill"));
          return {
            name: el.getAttribute("aria-label"),
            grounds: grounds.length,
            least: Math.min(...grounds.map((c) => qa.ratio(fill, c))),
          };
        }),
        marks: Math.min(
          ...[...document.querySelectorAll('[data-testid="zm-pools"] .lu-mark')].map((mark) => {
            const ink = paint(mark.querySelector(".lu-mark-ink"), "stroke");
            const halo = paint(mark.querySelector(".lu-mark-halo"), "stroke");
            return Math.min(qa.ratio(ink, halo), qa.ratio(ink, panel));
          }),
        ),
      };
    });
    const what = stale ? "stale fill" : "fill";
    const least = at.fills.reduce((a, b) => (b.least < a.least ? b : a));
    low[what] = least.least;
    check(
      at.meters === 7 && at.fills.every((fill) => fill.grounds === 5) && at.quiet === stale,
      `patterns: seven tones on a track and four zones, ${what} ${label}`,
      JSON.stringify(at),
    );
    check(least.least >= 3, `patterns: every ${what} at 3:1 on every zone ${label}`, JSON.stringify(least));
    low.mark = Math.min(low.mark ?? 99, at.marks);
    check(at.marks >= 3, `patterns: marks at 3:1 on their cut-out ${label}`, at.marks.toFixed(2));
  }

  await openPattern(page, "spark-bars");
  const bars = await page.evaluate(() => {
    const qa = window.__qa;
    const panel = qa.parse(getComputedStyle(document.querySelector(".lab-specimen")).backgroundColor);
    const least = (groups) =>
      Math.min(
        ...groups.flatMap((group) => {
          const bar = group.querySelector(".lu-spark-bar");
          const opacity = Number(getComputedStyle(bar).opacity);
          return [...bar.querySelectorAll(".lu-fill")].map((rect) =>
            qa.ratio([...qa.parse(getComputedStyle(rect).fill).slice(0, 3), opacity], panel),
          );
        }),
      );
    const groups = [...document.querySelectorAll('[data-testid="sp-daily"] .lu-spark g:has(> .lu-spark-bar)')];
    const muted = groups.filter((group) => group.hasAttribute("data-muted"));
    return {
      muted: muted.length,
      lighter: Number(getComputedStyle(muted[0].querySelector(".lu-spark-bar")).opacity) < 1,
      full: least(groups.filter((group) => !muted.includes(group))),
      quiet: least(muted),
    };
  });
  low["muted bar"] = bars.quiet;
  check(bars.full >= 3, `patterns: bars at 3:1 ${label}`, bars.full.toFixed(2));
  check(
    bars.muted === 2 && bars.lighter && bars.quiet >= 3,
    `patterns: muted bars are lighter and at 3:1 ${label}`,
    JSON.stringify(bars),
  );

  await openPattern(page, "series-legend");
  const root = testIdOf("sl-pools");
  const boxes = `${root} :is(.lu-legend, .lu-legend-item, .lu-legend-item > *, .lu-spark, [data-sibling])`;
  const before = await page.evaluate((s) => window.__qa.rects(s), boxes);
  const items = page.locator(`${root} button.lu-legend-item`);
  const read = () =>
    items.evaluateAll((els) => {
      const qa = window.__qa;
      const panel = qa.parse(getComputedStyle(document.querySelector(".lab-specimen")).backgroundColor);
      return {
        shown: els.map((el) => (el.getAttribute("aria-pressed") === "true" ? 1 : 0)).join(""),
        text: Math.min(...els.map((el) => qa.ratio(qa.parse(getComputedStyle(el).color), panel))),
        rim: Math.min(
          ...els.map((el) => qa.ratio(qa.parse(getComputedStyle(el.querySelector(".lu-swatch > path")).fill), panel)),
        ),
      };
    });
  let worst = 0;
  for (const [what, index, modifiers, shown] of [
    ["a click hides one", 0, [], "011"],
    ["Alt shows one alone", 1, ["Alt"], "010"],
    ["Alt again shows all", 1, ["Alt"], "111"],
  ]) {
    await items.nth(index).click({ modifiers });
    worst = Math.max(worst, await maxShift(page, before, boxes));
    await page.mouse.move(2, 2);
    await page.waitForTimeout(SETTLED);
    worst = Math.max(worst, await maxShift(page, before, boxes));
    const at = await read();
    low["legend text"] = Math.min(low["legend text"] ?? 99, at.text);
    check(at.shown === shown, `patterns: legend, ${what} ${label}`, at.shown);
    check(at.text >= 4.5, `patterns: legend text at 4.5:1, ${what} ${label}`, at.text.toFixed(2));
    check(at.rim >= 3, `patterns: legend swatches at 3:1, ${what} ${label}`, at.rim.toFixed(2));
  }
  check(worst <= SHIFT_LIMIT, `patterns: hiding and showing a series moves nothing ${label}`, `${worst.toFixed(2)}px`);
  patternRatios.push({ label, low });
}

// Fills cut by clips: both glide to a new place, touch without a seam, and stand still for reduced motion.
async function checkMeterFills(page, label) {
  const root = testIdOf("zm-seams");
  /**
   * Sets a reading and says which properties run as transitions right after, of the fills and of the clips that cut them,
   * and whether the same elements do it.
   */
  const change = (reading) =>
    page.evaluate(
      async ([s, to]) => {
        const find = () => [...document.querySelectorAll(`${s} .lu-meter-fills .lu-seg-vp`)];
        const cut = (els) => els.map((el) => window.__qa.clipOf(el)).filter(Boolean);
        const runs = (els) =>
          [...new Set(els.flatMap((el) => el.getAnimations().map((a) => a.transitionProperty)))].sort();
        const fills = find();
        const clips = cut(fills);
        window.__LEDGER_LAB__.setKnobs("zoned-meter", { reading: to });
        for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
        const now = find();
        const clipsNow = cut(now);
        return {
          same:
            fills.length === 3 &&
            now.length === 3 &&
            fills.every((el, i) => el === now[i]) &&
            clips.length === 3 &&
            clips.every((el, i) => el === clipsNow[i]),
          running: runs(fills),
          cutting: runs(clips),
        };
      },
      [root, reading],
    );
  await openPattern(page, "zoned-meter", { reading: "calm" });
  const moved = await change("over");
  check(
    moved.same && ["width", "x"].every((name) => moved.running.includes(name) && moved.cutting.includes(name)),
    `patterns: fills and their clips glide to a new reading ${label}`,
    JSON.stringify(moved),
  );
  await page.waitForTimeout(SETTLED);
  for (const reading of ["over", "near", "calm"]) {
    await change(reading);
    await page.waitForTimeout(SETTLED);
    const at = await page.evaluate((s) => {
      const fills = [...document.querySelectorAll(`${s} .lu-meter-fills .lu-seg-vp`)];
      const spans = fills.map((el) => window.__qa.span(el));
      const gaps = spans.slice(1).map((span, i) => span.from - spans[i].to);
      return { gaps, edges: fills.map((el) => el.dataset.edge).join(), last: spans.at(-1).to };
    }, root);
    check(
      at.gaps.every((gap) => gap <= 0.01 && gap >= -1) && at.edges === "start,mid,end",
      `patterns: touching fills show no seam, ${reading} ${label}`,
      JSON.stringify(at),
    );
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  const still = await change("over");
  check(
    still.same && still.running.length === 0 && still.cutting.length === 0,
    `patterns: no fill moves for reduced motion ${label}`,
    JSON.stringify(still),
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // A meter without heightPx is 8px high, and a figure in a font of its own keeps its row and inline whitespace.
  const heights = await page.evaluate((s) => {
    const row = document.querySelector(`${s} .lu-meter-row`);
    const high = () => row.getBoundingClientRect().height;
    // The button is higher than a line of text, and would hide the difference.
    const button = row.querySelector(".lu-btn");
    button.style.display = "none";
    const plain = high();
    const figure = row.querySelector(".lu-meter-figure");
    const existingCount = figure.childNodes.length;
    const space = document.createTextNode(" ");
    const mono = document.createElement("span");
    mono.style.fontFamily = "monospace";
    mono.textContent = "$1,204";
    figure.append(space, mono);
    const mixed = high();
    const range = document.createRange();
    range.setStart(figure, 0);
    range.setEnd(figure, existingCount);
    const gap = mono.getBoundingClientRect().left - range.getBoundingClientRect().right;
    space.remove();
    mono.remove();
    button.style.display = "";
    return { meter: row.querySelector(".lu-meter").getBoundingClientRect().height, plain, mixed, gap };
  }, testIdOf("zm-pools"));
  check(
    heights.meter === 8 && heights.mixed === heights.plain && heights.gap > 0,
    `patterns: a meter is 8px high and a second font keeps its row and whitespace ${label}`,
    JSON.stringify(heights),
  );

  // Old figures change paint alone, and what can be pressed stands beside the image.
  const boxes = '[data-specimen="zoned-meter"] :is(.lu-meter, .lu-meter-row, .lu-meter-row > *, .lu-btn)';
  await page.waitForTimeout(SETTLED);
  const before = await page.evaluate((s) => window.__qa.rects(s), boxes);
  await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("zoned-meter", { stale: true }));
  await page.waitForTimeout(SETTLED);
  const shift = await maxShift(page, before, boxes);
  check(shift <= SHIFT_LIMIT, `patterns: a stale meter moves nothing ${label}`, `${shift}px`);
  await page.getByRole("button", { name: "Raise the cap of n-uf Fleet" }).click();
  check(
    (await page.locator(testIdOf("zm-raised")).textContent()) === "1",
    `patterns: a meter row's action works ${label}`,
  );
}

// A bar's parts fill it, the least is 3px, and each has its tooltip.
async function checkStackedBar(page, label) {
  await openPattern(page, "stacked-bar");
  const spans = (id) =>
    page.evaluate((s) => {
      const bar = document.querySelector(`${s} .lu-bar`);
      const all = [...bar.querySelectorAll(".lu-seg-vp")].map((el) => window.__qa.span(el));
      return { width: bar.getBoundingClientRect().width, spans: all };
    }, testIdOf(id));
  const pools = await spans("sb-pools");
  check(
    pools.spans.length === 3 &&
      Math.abs(pools.spans[0].from) < 0.01 &&
      Math.abs(pools.spans[2].to - pools.width) <= 0.5,
    `patterns: parts fill the bar ${label}`,
    JSON.stringify(pools),
  );
  const { spans: least } = await spans("sb-least");
  check(
    least.filter((span) => span.width > 0).length === 3 && least.every((span) => span.width === 0 || span.width >= 2.9),
    `patterns: a tiny part is at least 3px, an empty one nothing ${label}`,
    JSON.stringify(least),
  );
  // Sized to its content, a chart asks for nothing; with chrome.css's footer class it has that class's size.
  const own = await page.evaluate((s) => {
    const bar = document.querySelector(`${s} .lu-bar`);
    const box = document.querySelector(".lab-stage").appendChild(document.createElement("div"));
    box.style.cssText = "position:absolute;visibility:hidden;width:max-content";
    const clone = box.appendChild(bar.cloneNode(true));
    const asked = box.getBoundingClientRect().width;
    clone.classList.add("lu-basis-bar");
    clone.dataset.size = "xs";
    const { width, height } = clone.getBoundingClientRect();
    box.remove();
    return { asked, width, height };
  }, testIdOf("sb-pools"));
  check(
    own.asked === 0 && own.width === 56 && own.height === 5,
    `patterns: a bar widens nothing around it, and is 56 × 5 as a footer's share bar ${label}`,
    JSON.stringify(own),
  );
  const bar = page.locator(`${testIdOf("sb-pools")} .lu-bar`);
  await bar.scrollIntoViewIfNeeded();
  const box = await bar.boundingBox();
  for (const [i, name] of ["n-uf Burst", "n-uf Fleet", "n-uf Edge"].entries()) {
    const { from, width } = pools.spans[i];
    await page.mouse.move(box.x + from + width / 2, box.y + box.height / 2, { steps: 3 });
    await page.waitForTimeout(SETTLED);
    const tips = await readTips(page);
    check(
      tips.length === 1 && tips[0].text.startsWith(name),
      `patterns: tooltip of ${name} ${label}`,
      JSON.stringify(tips),
    );
  }
}

// Bars by pointer and by key: every column answers over its whole height, the tooltip stays level, a step is announced,
// and neither Tab nor the page's scroll is taken away.
async function checkSparkBars(page, label) {
  await openPattern(page, "spark-bars");
  const chart = page.locator(`${testIdOf("sp-daily")} .lu-spark`);
  await chart.scrollIntoViewIfNeeded();
  const active = async () => {
    await page.waitForTimeout(60);
    return page.locator(testIdOf("sp-active")).getAttribute("data-index");
  };
  const box = await chart.boundingBox();
  const top = () => page.evaluate((s) => document.querySelector(s)?.getBoundingClientRect().top, TIP);
  for (const [what, x, index] of [
    ["the first pixel", 1, "0"],
    ["the last pixel", box.width - 1, "29"],
  ]) {
    await page.mouse.move(box.x + x, box.y + 4);
    const at = await active();
    check(at === index, `patterns: bars answer at ${what} ${label}`, String(at));
  }
  // Day 11 is empty, day 13 is not: the same height for the tooltip, high above either bar.
  const levels = [];
  for (const [day, text] of [
    [11, "$0.00"],
    [13, "$"],
  ]) {
    const x = await page.evaluate(
      ([s, i]) => window.__qa.span(document.querySelectorAll(`${s} .lu-spark-bar`)[i].querySelector(".lu-fill")),
      [testIdOf("sp-daily"), day],
    );
    await page.mouse.move(box.x + x.from + x.width / 2, box.y + 4, { steps: 3 });
    const at = await active();
    await page.waitForTimeout(SETTLED);
    const tips = await readTips(page);
    levels.push(await top());
    check(
      at === String(day) && tips.length === 1 && tips[0].text.includes(text),
      `patterns: day ${day} has its tooltip ${label}`,
      JSON.stringify({ at, tips }),
    );
  }
  check(
    Math.abs(levels[0] - levels[1]) <= SHIFT_LIMIT,
    `patterns: the tooltip stays level ${label}`,
    levels.join(" / "),
  );
  await page.mouse.move(2, 2);
  check((await active()) === null, `patterns: bars let go when the pointer leaves ${label}`);

  const scrolled = () => page.evaluate(() => document.querySelector(".lab-main").scrollTop);
  await chart.focus();
  const at = await scrolled();
  for (const [key, index] of [
    ["ArrowRight", "0"],
    ["ArrowRight", "1"],
    ["PageDown", "8"],
    ["End", "29"],
    ["PageDown", "29"],
    ["ArrowRight", "29"],
    ["ArrowLeft", "28"],
    ["Home", "0"],
    ["ArrowLeft", "0"],
  ]) {
    await page.keyboard.press(key);
    const got = await active();
    check(got === index, `patterns: ${key} goes to day ${index} ${label}`, String(got));
  }
  check((await scrolled()) === at, `patterns: a key held at an end does not scroll the page ${label}`);
  const said = await announced(page);
  check(/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d+: \$/.test(said), `patterns: a step by key is announced ${label}`, said);
  await page.waitForTimeout(SETTLED);
  check((await readTips(page)).length === 1, `patterns: and has its tooltip ${label}`);
  await page.keyboard.press("Escape");
  check((await active()) === null, `patterns: Escape lets go ${label}`);
  await page.waitForTimeout(SETTLED);
  check((await readTips(page)).length === 0, `patterns: and closes the tooltip ${label}`);
  check(await chart.evaluate((el) => el === document.activeElement), `patterns: Escape keeps the focus ${label}`);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  check(
    (await active()) === null && !(await chart.evaluate((el) => el === document.activeElement)),
    `patterns: Tab goes on from the bars ${label}`,
  );
  check(
    await page
      .locator(`${testIdOf("sp-plain")} .lu-spark`)
      .evaluate((el) => el.getAttribute("role") === "img" && !el.hasAttribute("tabindex")),
    `patterns: bars with nothing to say are one image ${label}`,
  );

  // The same hook under a chart the page draws itself, with the kit's tooltip on its anchorRect.
  const own = page.locator(`${testIdOf("sp-own")} .lab-pt-own`);
  await own.focus();
  await page.keyboard.press("End");
  await page.waitForTimeout(SETTLED);
  const tip = await readTips(page);
  check(
    tip.length === 1 && /%$/.test(tip[0].text),
    `patterns: an own chart scrubs by key ${label}`,
    JSON.stringify(tip),
  );
  check((await announced(page)).endsWith("of the cap"), `patterns: and says its step ${label}`, await announced(page));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(SETTLED);
  check((await readTips(page)).length === 0, `patterns: and lets go ${label}`);
}

// Hiding a series keeps the scale of the others, Command works as Alt does, and a legend to read has no buttons.
async function checkSeriesLegend(page, label) {
  await openPattern(page, "series-legend");
  const root = testIdOf("sl-pools");
  const heights = () =>
    page.evaluate((s) => {
      // Of each day from the top part down: the third pool's is the first shape.
      const shapes = [...document.querySelectorAll(`${s} .lu-spark-bar`)].map((bar) => bar.children[0]);
      return shapes.map((rect) => Number(rect.getAttribute("height")));
    }, root);
  const before = await heights();
  const items = page.locator(`${root} button.lu-legend-item`);
  await items.nth(0).click();
  await page.waitForTimeout(SETTLED);
  const after = await heights();
  const off = Math.max(...before.map((h, i) => Math.abs(h - after[i])));
  check(
    before.length === 30 && Math.max(...before) > 6 && off <= 0.5,
    `patterns: hiding a series rescales no other ${label}`,
    `${off}px`,
  );
  const pressed = () => items.evaluateAll((els) => els.map((el) => el.getAttribute("aria-pressed")).join());
  await items.nth(2).click({ modifiers: ["Meta"] });
  check((await pressed()) === "false,false,true", `patterns: Command shows one alone ${label}`, await pressed());
  await items.nth(2).click({ modifiers: ["Meta"] });
  check((await pressed()) === "true,true,true", `patterns: and all of them again ${label}`, await pressed());
  await page.waitForTimeout(SETTLED);
  // The parts that stay slide down into the room of the one that goes.
  const sliding = await page.evaluate(async (s) => {
    const item = document.querySelector(`${s} button.lu-legend-item`);
    item.click();
    for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
    const parts = [...document.querySelectorAll(`${s} .lu-spark-bar > .lu-fill`)];
    const running = [...new Set(parts.flatMap((el) => el.getAnimations().map((a) => a.transitionProperty)))].sort();
    item.click();
    return running;
  }, root);
  check(
    ["height", "y"].every((name) => sliding.includes(name)),
    `patterns: bars glide when a series is hidden ${label}`,
    sliding.join(),
  );
  check(
    (await page.locator(`${testIdOf("sl-kinds")} button`).count()) === 0 &&
      (await page.locator(`${testIdOf("sl-kinds")} .lu-swatch`).count()) === 5,
    `patterns: a legend to read has five swatches and no button ${label}`,
  );
}

// A card's fixed rows never move, and its details fade and take the focus only while there is something to scroll to.
async function checkKpiCards(page, label) {
  const read = () =>
    page.evaluate(() => ({
      details: [...document.querySelectorAll(".lu-kpi-detail")].map((el) => ({
        over: el.scrollHeight - el.clientHeight,
        more: el.hasAttribute("data-scroll-more"),
        tab: el.getAttribute("tabindex"),
        role: el.getAttribute("role"),
        named: Boolean(el.getAttribute("aria-label") || document.getElementById(el.getAttribute("aria-labelledby"))),
        fade: getComputedStyle(el).maskImage.includes("gradient"),
      })),
      // Within each card, so a line of cards above it may grow.
      rows: [...document.querySelectorAll(".lu-kpi")].flatMap((card) => {
        const { top } = card.getBoundingClientRect();
        return [...card.querySelectorAll(".lu-kpi-head, .lu-kpi-value, .lu-kpi-visual")].map((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y - top, w: r.width, h: r.height };
        });
      }),
      lines: [...document.querySelectorAll(".lu-kpi")].map((card) => [
        Math.round(card.getBoundingClientRect().top),
        card.querySelector(".lu-kpi-value").getBoundingClientRect().top,
      ]),
    }));
  await openPattern(page, "kpi-grid", { height: "short" });
  const short = await read();
  check(
    short.details.length === 3 &&
      short.details.some((d) => d.over > 1.5) &&
      short.details.every((d) => d.fade && d.more === d.over > 1.5),
    `patterns: KPI details fade while there is more ${label}`,
    JSON.stringify(short.details),
  );
  check(
    short.details.every((d) =>
      d.over > 1.5 ? d.tab === "0" && d.role === "group" && d.named : d.tab === null && !d.role,
    ),
    `patterns: KPI details take the focus only while they scroll ${label}`,
    JSON.stringify(short.details),
  );
  const uneven = short.lines.filter(([card, value]) =>
    short.lines.some((o) => o[0] === card && Math.abs(o[1] - value) > 0.5),
  );
  check(uneven.length === 0, `patterns: KPI values stand on one line ${label}`, JSON.stringify(short.lines));

  const first = page.locator(".lu-kpi-detail[tabindex]").first();
  await first.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.waitForTimeout(SETTLED);
  const end = await first.evaluate((el) => ({
    more: el.hasAttribute("data-scroll-more"),
    tab: el.getAttribute("tabindex"),
  }));
  check(
    !end.more && end.tab === "0",
    `patterns: KPI details at their end lose the fade, not the focus ${label}`,
    JSON.stringify(end),
  );

  await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("kpi-grid", { height: "tall" }));
  await page.waitForTimeout(SETTLED * 2);
  const tall = await read();
  check(
    tall.details.every((d) => d.over <= 1.5 && !d.more && d.tab === null && d.role === null),
    `patterns: KPI details with room are plain ${label}`,
    JSON.stringify(tall.details),
  );
  const shift = worstDelta(short.rows, tall.rows);
  check(shift <= SHIFT_LIMIT, `patterns: a KPI card's fixed rows stay put ${label}`, `${shift}px`);
}

async function checkPatterns(page, label) {
  await checkPatternMarkup(page, label);
  await checkStackedBar(page, label);
  await checkMeterFills(page, label);
  await checkSparkBars(page, label);
  await checkSeriesLegend(page, label);
  await checkKpiCards(page, label);
}

// ---------- forced colors ----------

// With system colors only: what a fill or a shadow said is said by an edge, in every component stylesheet.
async function checkForcedColors(browser, base, errors) {
  const shots = [];
  for (const colorScheme of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme, forcedColors: "active" });
    watch(page, errors);
    await page.addInitScript(PAGE_HELPERS);
    await page.goto(`${base}/library/foundations/surfaces-shell`);
    const label = `forced ${colorScheme}`;
    const active = await page.evaluate(() => matchMedia("(forced-colors: active)").matches);
    check(active, `forced colors are on ${colorScheme}`);
    await setState(page, { look: "s2-paper", theme: colorScheme, profile: "expressive" });

    /** One property of an element as painted, and which system colors it is. */
    const read = (selector, property, pseudo = null) =>
      page.evaluate(
        ([s, name, part]) => {
          const el = document.querySelector(s);
          if (!el) return null;
          const probe = document.body.appendChild(document.createElement("i"));
          probe.style.forcedColorAdjust = "none";
          const system = {};
          const names = "Canvas CanvasText Highlight HighlightText ButtonText ButtonBorder GrayText Mark";
          for (const key of names.split(" ")) {
            probe.style.color = key;
            system[key] = getComputedStyle(probe).color;
          }
          probe.remove();
          const value = getComputedStyle(el, part).getPropertyValue(name);
          return { value, is: Object.keys(system).filter((key) => system[key] === value) };
        },
        [selector, property, pseudo],
      );
    const isColor = async (what, selector, property, names, pseudo) => {
      const at = await read(selector, property, pseudo);
      const ok = at?.is.some((name) => names.includes(name));
      check(ok, `${label}: ${what}`, JSON.stringify({ at, names }));
    };
    const isWidth = async (what, selector, property, px, pseudo) => {
      const at = await read(selector, property, pseudo);
      check(at?.value === `${px}px`, `${label}: ${what}`, JSON.stringify(at));
    };
    const shoot = async (name) => {
      const file = join(OUT, `forced-${name}-${colorScheme}.png`);
      mkdirSync(OUT, { recursive: true });
      await page.screenshot({ path: file });
      shots.push(file);
    };

    // surfaces.css: this look's panels have no border of their own.
    await isWidth("a panel has an edge", ".lab-specimen", "border-top-width", 1);
    await isColor("in the text color", ".lab-specimen", "border-top-color", ["CanvasText"]);
    await shoot("surfaces");

    // controls.css
    await go(page, "/library/controls/segmented");
    const on = '[data-specimen="segmented"] .lu-seg-opt[data-state="on"]';
    await isColor("the chosen segment is filled", on, "background-color", ["Highlight"]);
    await isColor("and its label reads on it", on, "color", ["HighlightText"]);
    await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("segmented", { invalid: true }));
    await page.waitForTimeout(60);
    const invalid = '[data-specimen="segmented"] .lu-seg[data-invalid]';
    check((await read(invalid, "outline-style"))?.value === "dashed", `${label}: invalid is a dashed edge`);
    const edge = await page.evaluate((s) => {
      const qa = window.__qa;
      const color = (el, name) => qa.parse(getComputedStyle(el).getPropertyValue(name));
      return qa.ratio(color(document.querySelector(s), "outline-color"), color(document.body, "background-color"));
    }, invalid);
    check(edge >= 3, `${label}: and that edge reads at 3:1`, edge.toFixed(2));
    await shoot("segmented");
    await go(page, "/library/controls/select");
    const selectTrigger = page.locator('[data-specimen="select"] .lu-sel').first();
    await selectTrigger.click();
    await page.waitForTimeout(60);
    // Pick the first option (which carries a note), then reopen so it is both selected and active.
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(EXIT);
    await selectTrigger.click();
    await page.waitForTimeout(60);
    const activeOpt = ".lu-sel-opt[data-active]";
    await isColor("the active select option is filled", activeOpt, "background-color", ["Highlight"]);
    await isColor("and its label reads on it", activeOpt, "color", ["HighlightText"]);
    await isColor("and its check reads on it", `${activeOpt} .lu-sel-check`, "color", ["HighlightText"]);
    await isColor("and its note reads on it", `${activeOpt} .lu-sel-note`, "color", ["HighlightText"]);
    const optContrast = await page.evaluate((s) => {
      const qa = window.__qa;
      const opt = document.querySelector(s);
      const checkEl = opt?.querySelector(".lu-sel-check");
      const noteEl = opt?.querySelector(".lu-sel-note");
      if (!opt || !checkEl || !noteEl) return null;
      const bg = qa.parse(getComputedStyle(opt).backgroundColor);
      const text = getComputedStyle(opt).color;
      const checkColor = getComputedStyle(checkEl).color;
      const noteColor = getComputedStyle(noteEl).color;
      return {
        matches: checkColor === text && noteColor === text,
        textRatio: qa.ratio(qa.parse(text), bg),
        checkRatio: qa.ratio(qa.parse(checkColor), bg),
        noteRatio: qa.ratio(qa.parse(noteColor), bg),
      };
    }, activeOpt);
    check(
      optContrast?.matches &&
        optContrast.textRatio >= 4.5 &&
        optContrast.checkRatio >= 3 &&
        optContrast.noteRatio >= 4.5,
      `${label}: active select option text, check and note match HighlightText and read on Highlight`,
      JSON.stringify(optContrast),
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(EXIT);
    await go(page, "/library/controls/checkbox");
    const box = '[data-specimen="checkbox"] .lu-cb[data-state="checked"] .lu-cb-box';
    await isColor("a checked box is filled", box, "background-color", ["Highlight"]);
    await isColor("and its tick reads on it", `${box} path`, "stroke", ["HighlightText"]);
    await page.evaluate(() => window.__LEDGER_LAB__.setKnobs("checkbox", { disabled: true }));
    await page.waitForTimeout(160);
    await isColor("a disabled one is gray", box, "background-color", ["GrayText"]);
    await openOverlays(page, "copy-button", { disabled: true });
    const copy = '[data-specimen="copy-button"] .lu-copy';
    await isColor("a disabled button too", copy, "color", ["GrayText"]);

    for (const [part, open, surface, edge, px] of [
      ["popover", "popover-main", ".lu-popover", "border-top-width", 1],
      ["modal", "modal-main", ".lu-modal-panel", "border-top-width", 2],
      ["drawer", "drawer-page", ".lu-drawer-panel", "border-left-width", 2],
    ]) {
      await openOverlays(page, part);
      await page.locator(testIdOf(open)).click();
      await page.waitForTimeout(EXIT);
      await isWidth(`${part} has a ${px}px edge`, surface, edge, px);
      await isColor(`${part}'s edge is drawn`, surface, edge.replace("width", "color"), ["CanvasText"]);
      if (part === "modal") {
        const solid = '.lu-modal-panel .lu-btn[data-variant="solid"]';
        await isWidth("the main button has a thicker edge", solid, "border-top-width", 2);
        await page.keyboard.press("Tab");
        const ring = await page.evaluate(() => {
          const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(document.activeElement);
          return { outlineStyle, outlineWidth, outlineColor };
        });
        const highlight = await read(".lu-modal-panel :focus", "outline-color");
        check(
          ring.outlineStyle === "solid" && ring.outlineWidth === "2px" && highlight?.is.includes("Highlight"),
          `${label}: focus is a 2px highlight`,
          JSON.stringify({ ring, highlight }),
        );
      }
      await shoot(part);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(EXIT);
    }
    // The popover page's own small bars: their fill is gone, so they have an edge.
    await openOverlays(page, "popover");
    await page.locator(".lab-ov-bars").scrollIntoViewIfNeeded();
    await isWidth("the popover page's bars have an edge", ".lab-ov-bar > span", "border-top-width", 1);
    await isColor("in the text color", ".lab-ov-bar > span", "border-top-color", ["CanvasText"]);
    await shoot("popover-bars");
    await openTooltips(page);
    await pointAt(page, testIdOf("tip-breakdown"));
    await page.waitForTimeout(600);
    await isColor("a tooltip has an edge", TIP, "border-top-color", ["CanvasText"]);
    const swatch = await page.evaluate(
      (s) => getComputedStyle(document.querySelector(`${s} .lu-tip-swatch`)).forcedColorAdjust,
      TIP,
    );
    check(swatch === "none", `${label}: a swatch keeps its color`, swatch);
    await shoot("tooltip");

    // chrome.css, with a footer strip as an app writes one.
    await go(page, "/library/chrome/env-badge");
    await isWidth("a badge has an edge", ".lu-env-badge", "border-top-width", 1);
    await page.evaluate(() => {
      const foot = document.createElement("div");
      foot.className = "lu-foot";
      foot.innerHTML = '<span>Foot</span><span class="lu-foot-sep"></span><span class="lu-foot-end">End</span>';
      document.querySelector(".lab-stage").append(foot);
    });
    await isColor("a footer strip has an edge", ".lu-foot", "border-top-color", ["CanvasText"]);
    await isColor("and its separator shows", ".lu-foot-sep", "background-color", ["CanvasText"]);
    await shoot("chrome");

    // tiling.css
    await openTilingChrome(page);
    await isColor("a pane has an edge", `${BOARD} .lu-t-pane`, "border-top-color", ["CanvasText"], "::after");
    await isColor("a pane's grip shows", `${BOARD} .lu-t-grip`, "color", ["ButtonText"]);
    await shoot("tiling");

    // blocks.css
    await openTable(page);
    await page.locator(`${TABLE} th[data-lu-col="spend"] .lab-dt-label`).click();
    await page.waitForTimeout(160);
    await isColor("a resize grip shows at rest", `${TABLE} .lu-grip`, "background-color", ["ButtonBorder"], "::after");
    await isColor("the sorted column's glyph stands out", `${TABLE} .lu-sg[data-dir]`, "color", ["Highlight"]);
    await shoot("table");

    // patterns.css: the fills are the data and keep their colors; what frames them takes system ones.
    const hatched = (id) =>
      page.evaluate((s) => {
        const { fill } = getComputedStyle(document.querySelector(`${s} [fill^="url("]`));
        return fill.startsWith("url(");
      }, testIdOf(id));
    await openPattern(page, "stacked-bar");
    await isColor("a bar has an edge", `${testIdOf("sb-pools")} .lu-bar`, "outline-color", ["CanvasText"]);
    check(await hatched("sb-fills"), `${label}: a hatch stays a hatch`);
    await shoot("stacked-bar");
    await openPattern(page, "zoned-meter");
    await isColor("a meter has an edge", `${testIdOf("zm-pools")} .lu-meter`, "outline-color", ["CanvasText"]);
    await isColor("its zones are the ground", `${testIdOf("zm-pools")} .lu-zone`, "fill", ["Canvas"]);
    await isColor("its marks are drawn", `${testIdOf("zm-pools")} .lu-mark-ink`, "stroke", ["CanvasText"]);
    await isColor("on a cut-out of the ground", `${testIdOf("zm-pools")} .lu-mark-halo`, "stroke", ["Canvas"]);
    await isColor("the end of the cap has an edge", `${testIdOf("zm-pools")} .lu-meter-cap-edge`, "fill", [
      "CanvasText",
    ]);
    const fills = await page.evaluate((s) => {
      const qa = window.__qa;
      const ground = qa.parse(getComputedStyle(document.querySelector(`${s} .lu-zone`)).fill);
      const shapes = [...document.querySelectorAll(`${s} .lu-meter-fills .lu-fill`)];
      const paints = shapes.map((el) => getComputedStyle(el).fill);
      return { colors: new Set(paints).size, least: Math.min(...paints.map((c) => qa.ratio(qa.parse(c), ground))) };
    }, testIdOf("zm-tones"));
    check(
      fills.colors === 7 && fills.least >= 3,
      `${label}: seven tones keep their colors at 3:1`,
      JSON.stringify(fills),
    );
    await shoot("zoned-meter");
    await openPattern(page, "series-legend");
    const key = `${testIdOf("sl-pools")} button.lu-legend-item`;
    await isWidth("a legend's button has an edge", key, "border-top-width", 1);
    await isColor("in the button color", key, "border-top-color", ["ButtonBorder"]);
    await page.locator(key).first().click();
    await page.mouse.move(2, 2);
    await page.waitForTimeout(SETTLED);
    await isColor("a hidden series is gray", key, "color", ["GrayText"]);
    const lines = await page.locator(key).evaluateAll((els) =>
      els.map((el) => ({
        hidden: el.hasAttribute("data-hidden"),
        line: getComputedStyle(el.querySelector(".lu-legend-label")).textDecorationLine,
      })),
    );
    check(
      lines.filter((item) => item.hidden).length === 1 &&
        lines.length > 1 &&
        lines.every((item) => item.line === (item.hidden ? "line-through" : "none")),
      `${label}: only a hidden series has a line through its name`,
      JSON.stringify(lines),
    );
    check(await hatched("sl-kinds"), `${label}: a hatched swatch stays hatched`);
    await shoot("series-legend");
    await openPattern(page, "kpi-grid");
    const mask = await read(".lu-kpi-detail[data-scroll-more]", "mask-image");
    check(mask?.value === "none", `${label}: KPI details are cut, not faded`, JSON.stringify(mask));
    await shoot("kpi-grid");
    await openPattern(page, "spark-bars");
    await pointAt(page, `${testIdOf("sp-daily")} .lu-spark`);
    await page.waitForTimeout(SETTLED);
    await isColor("the day pointed at is marked", ".lu-spark-cursor[data-active]", "fill", ["Highlight"]);
    await isColor("a divider is drawn", ".lu-spark-divider", "stroke", ["CanvasText"]);
    await shoot("spark-bars");
    await page.close();
  }
  return shots;
}

async function checkZeroScroll(page, label) {
  const s = await page.evaluate(() => {
    const el = document.scrollingElement;
    const shell = document.querySelector(".lu-shell.lab").getBoundingClientRect();
    return {
      y: el.scrollHeight - el.clientHeight,
      x: el.scrollWidth - el.clientWidth,
      shellH: Math.abs(shell.height - innerHeight),
      mainX: (() => {
        const m = document.querySelector(".lab-main");
        return m.scrollWidth - m.clientWidth;
      })(),
    };
  });
  check(s.y <= 0 && s.x <= 0 && s.shellH < 1, `S42 zero page scroll ${label}`, JSON.stringify(s));
  check(s.mainX <= 1, `no horizontal overflow ${label}`, JSON.stringify(s));
}

const DARK_SHOTS = [
  "home",
  "tokens-matrix",
  "select-open",
  "date-open",
  "date-draft",
  "look-menu-open",
  "look-menu-icon",
  "segmented",
  "tooltip-breakdown",
  "tooltip-chart",
  "tooltip-rows",
  "tooltip-scopes",
  "popover",
  "popover-day",
  "modal",
  "modal-busy",
  "modal-long",
  "drawer-inline",
  "drawer-overlay",
  "drawer-page",
  "copy-button",
  "column-widths",
  ...PATTERN_PAGES,
  "search-open",
  "env-badge",
  "tiling-chrome",
  "tiling-chrome-states",
  "data-table",
  "charts",
  "tiling-dashboard",
  "tiling-rollups",
  "tiling-fleet",
  "skill",
];

/** The look × theme × profile states checked in full or smoke mode. */
function buildStates() {
  const states = [];
  for (const profile of PROFILES)
    for (const look of LOOKS)
      for (const theme of THEMES)
        if (MODE === "full" || (look === "s2-paper" && theme === "light") || (look === "s2-air" && theme === "dark"))
          states.push({ look, theme, profile });
  return states;
}

/** Pattern contrast and legend-stability checks across every look × theme × profile state (used when sharding shots). */
async function checkPatternMatrix(browser, base, errors) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  watch(page, errors);
  await page.addInitScript(PAGE_HELPERS);
  await page.goto(`${base}/library/patterns/zoned-meter`);
  for (const state of buildStates()) {
    await setState(page, state);
    await page.waitForTimeout(60);
    await checkPatternStates(page, `${state.look}/${state.theme}/${state.profile}`);
  }
  await page.close();
}

/** Tooltips, the look menu trigger, segmented option names, overlays, column widths and patterns at every viewport; then copying. */
async function checkWidgets(browser, base, errors) {
  const viewports = MODE === "smoke" ? SMOKE_VIEWPORTS : VIEWPORTS;
  for (const [i, vp] of viewports.entries()) {
    const at = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    watch(at, errors);
    await at.addInitScript(PAGE_HELPERS);
    await at.goto(`${base}${TIP_PAGE}`);
    const state = [
      { look: "s2-paper", theme: "light", profile: "compact" },
      { look: "s2-air", theme: "dark", profile: "expressive" },
    ][i % 2];
    await setState(at, state);
    const label = `${vp.name} ${state.look}/${state.theme}/${state.profile}`;
    await checkTooltips(at, label);
    await checkLookTrigger(at, label);
    await checkSegmentedOptions(at, label);
    await checkPopovers(at, label);
    await checkModals(at, label);
    await checkDrawers(at, label);
    await checkColumnWidths(at, label);
    await checkPatterns(at, label);
    await at.close();
  }
  await checkClipboard(browser, base, errors);
}

/** The shots with a `<shot>.json` beside them: boxes, styles, columns and overflow, for scripts/render-diff.mjs. */
const SNAPSHOT_SHOTS = [
  "tiling-dashboard",
  "tiling-rollups",
  "tiling-fleet",
  "tiling-chrome",
  "tiling-chrome-states",
  "env-badge",
  "data-table",
  "look-menu-icon",
  "segmented",
  "tooltip-breakdown",
  "tooltip-chart",
  "tooltip-rows",
  "tooltip-scopes",
];

async function screenshots(browser, base, errors) {
  mkdirSync(OUT, { recursive: true });
  const shots = [];
  const pages = [
    { name: "home", path: "/" },
    { name: "tokens-matrix", path: "/library/foundations/tokens-matrix" },
    { name: "look-profiles", path: "/library/foundations/look-profiles", state: { look: "s2-air" } },
    { name: "select-open", path: "/library/controls/select", open: '[data-specimen="select"] .lu-sel' },
    { name: "date-open", path: "/library/controls/date-input", open: '[data-specimen="date-input"] .lu-date-btn' },
    // A digit too many: a draft that could not be committed.
    {
      name: "date-draft",
      path: "/library/controls/date-input",
      open: '[data-specimen="date-input"] .lu-date-input',
      type: "9",
    },
    { name: "env-badge", path: "/library/chrome/env-badge" },
    { name: "tiling-chrome", path: "/library/chrome/tiling-chrome", ready: `${BOARD} .lu-t-root` },
    {
      name: "tiling-chrome-states",
      path: "/library/chrome/tiling-chrome",
      ready: `${BOARD} .lu-t-root`,
      scroll: "[data-demo-grip]",
    },
    {
      name: "data-table",
      path: "/library/blocks/data-table",
      ready: `${TABLE} table`,
      click: `${TABLE} th[data-lu-col="spend"] .lab-dt-label`,
    },
    { name: "look-menu-open", path: "/library/controls/look-menu", open: '[data-specimen="look-menu"] .lu-look-btn' },
    { name: "look-menu-icon", path: "/library/controls/look-menu", open: '.lu-look-btn[data-trigger="icon"]' },
    { name: "segmented", path: "/library/controls/segmented" },
    { name: "tooltip-breakdown", path: TIP_PAGE, hover: testIdOf("tip-breakdown") },
    { name: "tooltip-chart", path: TIP_PAGE, hover: testIdOf("tip-chart") },
    { name: "tooltip-rows", path: TIP_PAGE, hover: testIdOf("tip-part-1-pool") },
    { name: "tooltip-scopes", path: TIP_PAGE, hover: testIdOf("tip-scope-s2-air-dark") },
    { name: "popover", path: "/library/controls/popover", open: testIdOf("popover-main") },
    { name: "popover-day", path: "/library/controls/popover", open: '.lab-ov-bar[data-day="6"]' },
    {
      name: "modal",
      path: "/library/controls/modal",
      open: testIdOf("modal-main"),
      next: testIdOf("modal-popover"),
    },
    {
      name: "modal-busy",
      path: "/library/controls/modal",
      open: testIdOf("modal-run"),
      next: ".lu-modal-panel :focus",
    },
    { name: "modal-long", path: "/library/controls/modal", open: testIdOf("modal-long") },
    { name: "drawer-inline", path: "/library/controls/drawer", open: testIdOf("drawer-open-burst") },
    {
      name: "drawer-overlay",
      path: "/library/controls/drawer",
      knobs: ["drawer", { mode: "overlay" }],
      open: testIdOf("drawer-open-burst"),
    },
    { name: "drawer-page", path: "/library/controls/drawer", open: testIdOf("drawer-page") },
    { name: "copy-button", path: "/library/controls/copy-button", open: '[data-specimen="copy-button"] .lu-copy' },
    { name: "column-widths", path: "/library/blocks/column-widths" },
    ...PATTERN_PAGES.map((part) => ({
      name: part,
      path: `/library/patterns/${part}`,
      hover: part === "spark-bars" ? `${testIdOf("sp-daily")} .lu-spark` : undefined,
    })),
    { name: "search-open", path: "/library/controls/select", open: ".lab-top .lab-search-btn", type: "se" },
    { name: "toolbar", path: "/library/explorations/toolbar-stability" },
    { name: "charts", path: "/library/explorations/charts" },
    { name: "tiling-dashboard", path: "/library/explorations/tiling-dashboard", ready: ".lab-tl-root" },
    {
      name: "tiling-rollups",
      path: "/library/explorations/tiling-dashboard",
      ready: ".lab-tl-root",
      click: '[data-lab-ws-tab="rollups"]',
    },
    {
      name: "tiling-fleet",
      path: "/library/explorations/tiling-dashboard",
      ready: ".lab-tl-root",
      click: '[data-lab-ws-tab="fleet"]',
    },
    { name: "skill", path: "/library/skill", ready: ".lab-skill-stage" },
  ];
  const viewports = MODE === "smoke" ? SMOKE_VIEWPORTS : VIEWPORTS;
  for (const vp of viewports) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    watch(page, errors);
    await page.addInitScript(PAGE_HELPERS);
    for (const theme of ["light", "dark"]) {
      for (const spec of pages) {
        if (theme === "dark" && !DARK_SHOTS.includes(spec.name)) continue;
        await page.goto(`${base}${spec.path}`);
        await page.evaluate((knobs) => {
          window.__LEDGER_LAB__.resetKnobs();
          if (knobs) window.__LEDGER_LAB__.setKnobs(...knobs);
        }, spec.knobs);
        await setState(page, { look: "s2-paper", profile: "compact", ...spec.state, theme });
        if (spec.ready) await page.locator(spec.ready).waitFor({ timeout: 5000 });
        if (spec.click) {
          await page.waitForTimeout(300);
          await page.locator(spec.click).click();
          await page.waitForTimeout(700);
        }
        if (spec.scroll) await page.locator(spec.scroll).scrollIntoViewIfNeeded();
        await page.waitForTimeout(spec.ready ? 320 : 120);
        await checkZeroScroll(page, `${vp.name} ${spec.name} ${theme}`);
        if (spec.name === "tiling-dashboard") await checkTilingFills(page, `${vp.name} ${theme}`);
        if (spec.name === "tiling-dashboard" && vp.width < 640) {
          const spines = await page.locator(".lab-tl-spine").count();
          check(spines > 0, `tiling folds into spines on a phone ${vp.name} ${theme}`, String(spines));
        }
        if (spec.open) {
          await page.locator(spec.open).first().click();
          await page.waitForTimeout(260);
          if (spec.next) {
            await page.locator(spec.next).click();
            await page.waitForTimeout(260);
          }
          if (spec.type) {
            await page.keyboard.type(spec.type);
            await page.waitForTimeout(120);
          }
        }
        if (spec.hover) {
          await pointAt(page, spec.hover);
          await page.waitForTimeout(600);
          check((await readTips(page)).length === 1, `tooltip shows for its shot ${vp.name} ${spec.name} ${theme}`);
        }
        const shot = `${vp.name}-${spec.name}-${theme}`;
        const file = join(OUT, `${shot}.png`);
        if (SNAPSHOT_SHOTS.includes(spec.name)) {
          const snapshot = await settledSnapshot(page);
          check(snapshot !== null, `page is at rest for its snapshot ${shot}`);
          const { look, profile } = await page.evaluate(() => window.__LEDGER_LAB__.getState());
          const about = { shot, viewport: vp, look, theme, profile };
          const beside = join(OUT, `${shot}.json`);
          // Never an older run's snapshot beside this run's picture.
          rmSync(beside, { force: true });
          if (snapshot) writeFileSync(beside, `${JSON.stringify({ ...about, ...snapshot }, null, 1)}\n`);
        }
        await page.screenshot({ path: file });
        shots.push(file);
        if (spec.open) await page.keyboard.press("Escape");
        if (spec.hover) await page.mouse.move(2, 2);
      }
    }
    if (vp.width < 900) {
      await page.goto(`${base}/library/controls/select`);
      // Back to the base look: the look the last page set (Ice, dark) must not bleed into the drawer shot.
      await setState(page, { look: "s2-paper", theme: "light", profile: "compact" });
      await page.getByRole("button", { name: "Open navigation" }).click();
      await page.waitForTimeout(260);
      const file = join(OUT, `${vp.name}-nav-open.png`);
      await page.screenshot({ path: file });
      shots.push(file);
    }
    await page.close();
  }
  return shots;
}

function watch(page, errors) {
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") errors.push(`${msg.type()}: ${msg.text()}`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
}

// ---------- main ----------

const pw = await loadPlaywright();
const { server, base } = await startPreview();
const errors = [];
let browser;
try {
  browser = await launch(pw);
  let shots = [];
  if (MODE !== "shots" && runPart("core")) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    watch(page, errors);
    await page.addInitScript(PAGE_HELPERS);
    await page.goto(`${base}/library/foundations/tokens-matrix`);
    const lab = await page.evaluate(() => ({
      paths: window.__LEDGER_LAB__.paths,
      layers: window.__LEDGER_LAB__.layers,
    }));
    check(lab.layers.map((l) => l.id).join() === "foundations,controls,chrome,blocks,patterns", "catalogue layers");

    const states = buildStates();
    for (const state of states) {
      await go(page, "/library/foundations/tokens-matrix");
      await setState(page, state);
      await page.waitForTimeout(60);
      await checkContrastAndScopes(page, state);
      await checkEnvBadges(page, `${state.look}/${state.theme}/${state.profile}`);
      await checkPaneButtons(page, `${state.look}/${state.theme}/${state.profile}`);
      await checkTableStability(page, `${state.look}/${state.theme}/${state.profile}`);
      await checkTooltipCards(page, `${state.look}/${state.theme}/${state.profile}`);
      await checkLookTrigger(page, `${state.look}/${state.theme}/${state.profile}`);
      await checkOverlayStates(page, `${state.look}/${state.theme}/${state.profile}`);
      if (runPart("shots")) await checkPatternStates(page, `${state.look}/${state.theme}/${state.profile}`);
    }
    const stabilityStates =
      MODE === "full"
        ? states.filter((s) => ["s2-paper", "s2-ink", "s2-air"].includes(s.look))
        : [states[0], states[states.length - 1]];
    for (const state of stabilityStates) {
      await setState(page, state);
      await checkStability(page, `${state.look}/${state.theme}/${state.profile}`);
    }
    await setState(page, { look: "s2-paper", theme: "light", profile: "compact" });
    await checkTopBarStability(page, "1440x900");
    await checkNavGeometry(page, "1440x900", false);
    for (const viewport of [
      { width: 1024, height: 768 },
      { width: 390, height: 844 },
    ]) {
      const narrow = await browser.newPage({ viewport });
      watch(narrow, errors);
      await narrow.addInitScript(PAGE_HELPERS);
      await narrow.goto(`${base}/library/controls/segmented`);
      await checkTopBarStability(narrow, `${viewport.width}x${viewport.height}`);
      await checkNavGeometry(narrow, `${viewport.width}x${viewport.height}`, viewport.width < 900);
      if (viewport.width < 640) {
        for (const state of [
          { look: "s2-paper", theme: "light", profile: "compact" },
          { look: "s2-air", theme: "dark", profile: "expressive" },
        ]) {
          await setState(narrow, state);
          await checkPhoneProps(narrow, `${viewport.width}x${viewport.height} ${state.look}/${state.profile}`);
        }
      }
      await narrow.close();
    }
    await setState(page, { look: "s2-paper", theme: "light", profile: "compact" });
    await checkFirstOpenFocus(page, "light");
    await setState(page, { look: "s2-air", theme: "dark", profile: "expressive" });
    await checkFirstOpenFocus(page, "dark");
    await checkDarkCheckbox(page);
    const componentStates = [
      { look: "s2-paper", theme: "light", profile: "compact" },
      { look: "s2-air", theme: "dark", profile: "expressive" },
      { look: "s2-ink", theme: "light", profile: "expressive" },
    ];
    for (const state of MODE === "smoke" ? componentStates.slice(0, 2) : componentStates) {
      const label = `${state.look}/${state.theme}/${state.profile}`;
      // A fresh page: the pickers' readouts count from their first render.
      await page.goto(`${base}/library/controls/select`);
      await setState(page, state);
      await checkDrafts(page, label);
      await checkDataTable(page, label);
      await checkHostileHost(page, label);
      await checkTilingChrome(page, label);
    }
    await setState(page, { look: "s2-paper", theme: "light", profile: "compact" });
    await checkSearch(page, "light");
    await setState(page, { look: "s2-ice", theme: "dark", profile: "expressive" });
    await checkSearch(page, "dark");
    await setState(page, { look: "s2-paper", theme: "light", profile: "compact" });
    await checkSkill(page, base, "light");
    await setState(page, { look: "s2-paper", theme: "light", profile: "compact" });
    await checkCharts(page, "light");
    await checkTiling(page, "light");
    await setState(page, { look: "s2-ink", theme: "dark", profile: "expressive" });
    await checkCharts(page, "dark");
    await checkTiling(page, "dark");
    await setState(page, { look: "s2-paper", theme: "light", profile: "compact" });
    await checkPopups(page, browser, base);
    if (runPart("shots")) await checkTooltipHosts(browser, base, errors);
    if (runPart("widgets")) await checkWidgets(browser, base, errors);

    for (const path of lab.paths) {
      await go(page, path);
      await page.waitForTimeout(40);
      check(
        (await page.locator(".lab-page h1").count()) === 1 && (await page.locator(".lab-specimen").count()) >= 1,
        `page renders ${path}`,
      );
    }
    await page.close();
  }
  // The widgets and shots shards on their own; in the full suite the same checks run within core, above.
  if (MODE !== "shots" && PART === "widgets") await checkWidgets(browser, base, errors);
  if (MODE !== "shots" && PART === "shots") {
    await checkTooltipHosts(browser, base, errors);
    await checkPatternMatrix(browser, base, errors);
  }
  if (MODE === "shots" || runPart("shots")) {
    shots = [...(await checkForcedColors(browser, base, errors)), ...(await screenshots(browser, base, errors))];
  }
  check(errors.length === 0, "no console or page errors", errors.slice(0, 5).join(" | "));
  console.log(`qa: ${passes.length} passed, ${failures.length} failed (${MODE}${PART === "all" ? "" : `/${PART}`})`);
  for (const f of failures) console.log(`  FAIL ${f}`);
  for (const g of gripRatios.filter((r) => r.profile === "compact")) {
    console.log(`  --lu-grip ${g.look} ${g.theme}: ${g.tint.toFixed(2)} on --tint, ${g.panel.toFixed(2)} on --panel`);
  }
  if (tipRatios.length > 0) {
    const lowest = (key) => {
      const at = tipRatios.reduce((low, r) => (r[key] < low[key] ? r : low));
      return `${at[key].toFixed(2)} (${at.look} ${at.theme})`;
    };
    console.log(
      `  tooltip, lowest of ${tipRatios.length} states: edge ${lowest("panel")} on --panel, ${lowest("paper")} on --paper; ` +
        `text ${["ink", "mute", "accent", "warn", "danger"].map((key) => `${key} ${lowest(key)}`).join(", ")}`,
    );
  }
  if (patternRatios.length > 0) {
    const lowest = (key) => {
      const at = patternRatios.reduce((a, b) => (b.low[key] < a.low[key] ? b : a));
      return `${key} ${at.low[key].toFixed(2)} (${at.label})`;
    };
    console.log(
      `  patterns, lowest of ${patternRatios.length} states: ${Object.keys(patternRatios[0].low).map(lowest).join(", ")}`,
    );
  }
  if (MODE === "shots" || runPart("shots")) console.log(`qa: ${shots.length} screenshots in ${OUT}`);
} finally {
  await browser?.close();
  server.kill();
}
process.exit(failures.length === 0 ? 0 : 1);
