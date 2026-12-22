#!/usr/bin/env node
// Compares two folders of showcase screenshots, before and after a change: every pixel of each `<shot>.png`, and, where
// scripts/qa.mjs wrote a `<shot>.json` beside it, the settled boxes, computed styles, table columns and overflow flags.
//
// Usage:
//   node scripts/render-diff.mjs <before-dir> <after-dir> [options]
//
//   --out <dir>             write summary.md and summary.json there, and for each shot with changed pixels
//                           diff/<shot>.png (changes in magenta) and side-by-side/<shot>.png (before | diff | after);
//                           none of these three folders may be a compared one
//   --glob <pattern>        only the shots whose name matches; `*` and `?`, e.g. "*tiling*"
//   --px-tolerance <n>      a pixel counts as changed when one of its channels moved by more than n of 255 (default 0)
//   --rect-tolerance <px>   a box counts as changed when x, y, w or h moved by more than this (default 0.5)
//   --allow <file.json>     the ledger of changes that are meant, see below
//   --fail-on-diff          exit 1 when anything differs that the ledger does not allow
//
// What has no counterpart on the other side (a shot, a snapshot, an element) counts as a difference: it was not compared.
// Exit codes: 0 compared, 1 differences with --fail-on-diff, 2 it could not compare.
//
// The ledger is an array of entries. Each names a shot and a key (both may use `*` and `?`) and says why:
//   { "shot": "*fleet*", "kind": "rect", "key": "pane[caps]", "field": "h", "delta": -4, "reason": "…" }
//       a signed delta, after minus before, met within --rect-tolerance: -4 never allows +4, and none allows a box
//       that is no number on one side
//   { "shot": "…", "kind": "style", "key": "…", "field": "color", "before": "…", "after": "…", "reason": "…" }
//   { "shot": "…", "kind": "columns" | "overflow", "key": "…", "before": …, "after": …, "reason": "…" }
//   { "shot": "…", "kind": "pixels", "maxChangedPct": 1.5, "reason": "…" }
//   { "shot": "…", "kind": "unpaired", "key": "image" | "snapshot" | <element>, "reason": "…" }
//
// No dependencies: the PNG code below reads what a browser writes (8 bits a channel, not interlaced).

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { crc32, deflateSync, inflateSync } from "node:zlib";

// ---------- PNG ----------

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Channels per pixel of each color type: gray, RGB, palette, gray + alpha, RGBA. */
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** What filter `type` predicts for a byte from its left (a), upper (b) and upper-left (c) neighbours. */
function predict(type, a, b, c) {
  switch (type) {
    case 0:
      return 0;
    case 1:
      return a;
    case 2:
      return b;
    case 3:
      return (a + b) >> 1;
    case 4:
      return paeth(a, b, c);
    default:
      throw new Error(`PNG: unknown filter type ${type}`);
  }
}

/** Reads a PNG into `{ width, height, data }`, with `data` as RGBA bytes. */
export function decodePng(bytes) {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error("PNG: not a PNG file");
  let header;
  let palette;
  let transparency;
  let ended = false;
  const idat = [];
  for (let at = 8; at < file.length && !ended; ) {
    if (at + 12 > file.length) throw new Error("PNG: truncated");
    const length = file.readUInt32BE(at);
    const end = at + 8 + length;
    if (end + 4 > file.length) throw new Error("PNG: truncated");
    const type = file.toString("latin1", at + 4, at + 8);
    if (crc32(file.subarray(at + 4, end)) !== file.readUInt32BE(end)) throw new Error(`PNG: bad checksum in ${type}`);
    const body = file.subarray(at + 8, end);
    if (type === "IHDR") header = body;
    else if (type === "PLTE") palette = body;
    else if (type === "tRNS") transparency = body;
    else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") ended = true;
    at = end + 4;
  }
  if (!header || !ended) throw new Error("PNG: truncated");
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const [depth, color, , , interlace] = header.subarray(8);
  const channels = CHANNELS[color];
  if (depth !== 8 || !channels || interlace !== 0) {
    throw new Error(`PNG: only 8-bit, non-interlaced images (depth ${depth}, color ${color}, interlace ${interlace})`);
  }
  if (color === 3 && !palette) throw new Error("PNG: palette missing");

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== (stride + 1) * height) throw new Error("PNG: wrong amount of image data");
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const from = y * (stride + 1) + 1;
    const to = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? rows[to + x - channels] : 0;
      const b = y > 0 ? rows[to + x - stride] : 0;
      const c = x >= channels && y > 0 ? rows[to + x - stride - channels] : 0;
      rows[to + x] = raw[from + x] + predict(filter, a, b, c);
    }
  }

  const data = new Uint8Array(width * height * 4);
  // A single color can be marked transparent in gray and RGB images; two bytes a channel, whatever the depth.
  const clear = transparency && (color === 0 || color === 2) ? [1, 3, 5].map((i) => transparency[i]) : null;
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    const [r, g, b, a] =
      color === 6
        ? [rows[s], rows[s + 1], rows[s + 2], rows[s + 3]]
        : color === 2
          ? [rows[s], rows[s + 1], rows[s + 2], clear?.every((v, k) => v === rows[s + k]) ? 0 : 255]
          : color === 3
            ? [...palette.subarray(rows[s] * 3, rows[s] * 3 + 3), transparency?.[rows[s]] ?? 255]
            : [rows[s], rows[s], rows[s], color === 4 ? rows[s + 1] : clear?.[0] === rows[s] ? 0 : 255];
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = a;
  }
  return { width, height, data };
}

function chunk(type, body) {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, "latin1");
  out.set(body, 8);
  out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8);
  return out;
}

/** Writes `{ width, height, data }` (RGBA) as a PNG, every row with the same filter type, 0 to 4. */
export function encodePng({ width, height, data }, filter = 2) {
  const stride = width * 4;
  if (data.length !== stride * height) throw new Error("PNG: data does not match the size");
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const to = y * (stride + 1);
    raw[to] = filter;
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x;
      const a = x >= 4 ? data[at - 4] : 0;
      const b = y > 0 ? data[at - stride] : 0;
      const c = x >= 4 && y > 0 ? data[at - stride - 4] : 0;
      raw[to + 1 + x] = data[at] - predict(filter, a, b, c);
    }
  }
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- pixels ----------

const MAGENTA = [255, 0, 255, 255];
const GAP = 8;

/**
 * Compares two images pixel by pixel. A pixel only one of them has counts as changed; a corner neither covers, when one is
 * wider and the other taller, is no pixel at all, in `changedPct` too. `heatmap` is null when nothing changed, else the
 * later image faded to gray with the changed pixels in magenta.
 */
export function diffImages(before, after, tolerance = 0) {
  const width = Math.max(before.width, after.width);
  const height = Math.max(before.height, after.height);
  const changed = new Uint8Array(width * height);
  let total = 0;
  let changedPixels = 0;
  let maxChannelDelta = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inBefore = x < before.width && y < before.height;
      const inAfter = x < after.width && y < after.height;
      if (!inBefore && !inAfter) continue;
      total++;
      let delta = 255;
      if (inBefore && inAfter) {
        const p = (y * before.width + x) * 4;
        const q = (y * after.width + x) * 4;
        delta = 0;
        for (let i = 0; i < 4; i++) delta = Math.max(delta, Math.abs(before.data[p + i] - after.data[q + i]));
      }
      if (delta > maxChannelDelta) maxChannelDelta = delta;
      if (delta > tolerance) {
        changed[y * width + x] = 1;
        changedPixels++;
      }
    }
  }
  return {
    width,
    height,
    changedPixels,
    changedPct: total === 0 ? 0 : (changedPixels / total) * 100,
    maxChannelDelta,
    heatmap: changedPixels === 0 ? null : heatmapOf(after, changed, width, height),
  };
}

function heatmapOf(image, changed, width, height) {
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4;
      if (changed[y * width + x]) {
        data.set(MAGENTA, to);
      } else if (x < image.width && y < image.height) {
        const p = (y * image.width + x) * 4;
        const luma = 0.299 * image.data[p] + 0.587 * image.data[p + 1] + 0.114 * image.data[p + 2];
        data.fill(Math.round(255 - (255 - luma) * 0.3), to, to + 3);
      }
    }
  }
  return { width, height, data };
}

/** Images next to each other on one strip, a gray gap between them. */
export function besideEachOther(images) {
  const width = images.reduce((sum, image) => sum + image.width, 0) + GAP * (images.length - 1);
  const height = Math.max(...images.map((image) => image.height));
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([128, 128, 128, 255], i);
  let left = 0;
  for (const image of images) {
    for (let y = 0; y < image.height; y++) {
      const row = image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4);
      data.set(row, (y * width + left) * 4);
    }
    left += image.width + GAP;
  }
  return { width, height, data };
}

// ---------- snapshots ----------

const SIDES = ["x", "y", "w", "h"];
const round = (value) => Math.round(value * 100) / 100;

/** Every key of both records, with what each side holds; a key only one side has comes back as `unpaired`. */
function pairs(before = {}, after = {}) {
  const both = [];
  const unpaired = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!Object.hasOwn(after, key)) unpaired.push({ kind: "unpaired", key, before: "present", after: "missing" });
    else if (!Object.hasOwn(before, key)) unpaired.push({ kind: "unpaired", key, before: "missing", after: "present" });
    else both.push([key, before[key], after[key]]);
  }
  return { both, unpaired };
}

/** The differences between two snapshots: boxes past `rectTolerance`; styles, columns and overflow flags exactly. */
export function diffSnapshots(before, after, rectTolerance = 0.5) {
  const elements = pairs(before.elements, after.elements);
  const tables = pairs(before.tables, after.tables);
  const overflow = pairs(before.overflow, after.overflow);
  const found = [...elements.unpaired, ...tables.unpaired, ...overflow.unpaired];
  for (const [key, a, b] of elements.both) {
    for (const field of SIDES) {
      const [was, is] = [a.rect?.[field], b.rect?.[field]];
      // Checked before subtracting, which reads null as 0: a side that is no number must not pass as unchanged.
      const delta = Number.isFinite(was) && Number.isFinite(is) ? is - was : null;
      if (delta === null) {
        found.push({ kind: "rect", key, field, before: was ?? null, after: is ?? null, delta });
      } else if (Math.abs(delta) > rectTolerance) {
        found.push({ kind: "rect", key, field, before: was, after: is, delta: round(delta) });
      }
    }
    for (const field of new Set([...Object.keys(a.style), ...Object.keys(b.style)])) {
      const [was, is] = [a.style[field] ?? null, b.style[field] ?? null];
      if (was !== is) found.push({ kind: "style", key, field, before: was, after: is });
    }
  }
  for (const [kind, list] of [
    ["columns", tables.both],
    ["overflow", overflow.both],
  ]) {
    for (const [key, a, b] of list) if (!isDeepStrictEqual(a, b)) found.push({ kind, key, before: a, after: b });
  }
  return found;
}

// ---------- the ledger of meant changes ----------

/** `*` is any run of characters and `?` any one; everything else stands for itself. */
export function globToRegExp(glob) {
  const source = glob
    .replace(/[\\^$.|+()[\]{}]/g, "\\$&")
    .replaceAll("*", ".*")
    .replaceAll("?", ".");
  return new RegExp(`^${source}$`, "s");
}

const LEDGER_FIELDS = {
  rect: ["key", "field", "delta"],
  style: ["key", "field", "before", "after"],
  columns: ["key", "before", "after"],
  overflow: ["key", "before", "after"],
  pixels: ["maxChangedPct"],
  unpaired: ["key"],
};

/** Checks a ledger and returns it ready to match, or throws: an entry with a typo must not quietly allow nothing. */
export function readLedger(raw) {
  if (!Array.isArray(raw)) throw new Error("the ledger is not an array");
  return raw.map((entry, index) => {
    const bad = (why) => new Error(`ledger entry ${index + 1}: ${why}`);
    if (typeof entry !== "object" || entry === null) throw bad("it is not an object");
    const needs = Object.hasOwn(LEDGER_FIELDS, entry.kind ?? "") ? LEDGER_FIELDS[entry.kind] : null;
    if (!needs) throw bad(`kind must be one of ${Object.keys(LEDGER_FIELDS).join(", ")}`);
    for (const field of ["shot", ...needs]) if (!Object.hasOwn(entry, field)) throw bad(`${field} is missing`);
    if (typeof entry.reason !== "string" || entry.reason.trim() === "") throw bad("reason is missing");
    // Never read as text: a null key would allow every element, or one called "null".
    for (const field of ["shot", "key", "field"]) {
      if (field !== "shot" && !needs.includes(field)) continue;
      if (typeof entry[field] !== "string" || entry[field] === "") throw bad(`${field} is not a name or a pattern`);
    }
    for (const field of ["delta", "maxChangedPct"]) {
      if (needs.includes(field) && !Number.isFinite(entry[field])) throw bad(`${field} is not a number`);
    }
    // Only a `pixels` entry has no key: it is about the whole picture.
    const key = needs.includes("key") ? globToRegExp(entry.key) : null;
    return { entry, shot: globToRegExp(entry.shot), key, used: false };
  });
}

function allows({ entry, shot, key }, name, found, rectTolerance) {
  if (entry.kind !== found.kind || !shot.test(name)) return false;
  if (found.kind === "pixels") return found.changedPct <= entry.maxChangedPct;
  if (!key.test(found.key)) return false;
  if (found.kind === "unpaired") return true;
  if (Object.hasOwn(entry, "field") && entry.field !== found.field) return false;
  if (found.kind === "rect") {
    return Number.isFinite(found.delta) && Math.abs(found.delta - entry.delta) <= rectTolerance;
  }
  return isDeepStrictEqual(entry.before, found.before) && isDeepStrictEqual(entry.after, found.after);
}

// ---------- the comparison ----------

function shotsIn(dir, matches) {
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((file) => file.isFile() && /\.(png|json)$/.test(file.name))
    .map((file) => file.name.replace(/\.(png|json)$/, ""));
  return names.filter((name) => matches.test(name));
}

/** Both sides of one file: read when it is there, null when it is not. */
function readBoth(dirs, file, read) {
  return dirs.map((dir) => {
    const path = join(dir, file);
    if (!existsSync(path)) return null;
    try {
      return read(readFileSync(path));
    } catch (error) {
      throw new Error(`${path}: ${error.message}`);
    }
  });
}

function missing([before, after], key) {
  if ((before === null) === (after === null)) return [];
  const say = (side) => (side === null ? "missing" : "present");
  return [{ kind: "unpaired", key, before: say(before), after: say(after) }];
}

function parseSnapshot(bytes) {
  const snapshot = JSON.parse(bytes.toString("utf8"));
  for (const part of ["elements", "tables", "overflow"]) {
    if (typeof snapshot?.[part] !== "object" || snapshot[part] === null) throw new Error(`not a snapshot: no ${part}`);
  }
  return snapshot;
}

/** The one real path of `path`, whether or not its last folders exist yet: links resolved as far as there is a disk. */
function canonicalPath(path) {
  let there = resolve(path);
  const rest = [];
  while (!existsSync(there)) {
    rest.unshift(basename(there));
    there = dirname(there);
  }
  // The native one also gives the case on disk, where `Diff` and `diff` can be the same folder.
  return join(realpathSync.native(there), ...rest);
}

const PICTURES = ["diff", "side-by-side"];

/** Throws when a run would delete or overwrite the shots it compares. */
function keepInputsApart(dirs, out) {
  const written = [out, ...PICTURES.map((folder) => join(out, folder))];
  for (const dir of dirs) {
    const clash = written.find((folder) => canonicalPath(folder) === canonicalPath(dir));
    if (clash !== undefined) throw new Error(`--out writes to ${resolve(clash)}, which is the compared folder ${dir}`);
  }
}

/**
 * Compares the shots of two folders and returns the summary. With `out`, also writes it and the pictures there.
 * Throws when there is nothing to compare, a file cannot be read, or `out` would write into a compared folder.
 */
export function compareRenders({ before, after, out, glob = "*", pxTolerance = 0, rectTolerance = 0.5, ledger = [] }) {
  const dirs = [before, after].map((dir) => resolve(dir));
  for (const dir of dirs) if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`no folder ${dir}`);
  if (out !== undefined) keepInputsApart(dirs, out);
  const matches = globToRegExp(glob);
  const names = [...new Set(dirs.flatMap((dir) => shotsIn(dir, matches)))].sort((a, b) =>
    a.localeCompare(b, "en", { numeric: true }),
  );
  if (names.length === 0) throw new Error(`no shot matches ${glob}`);

  const shots = names.map((name) => {
    const images = readBoth(dirs, `${name}.png`, decodePng);
    const snapshots = readBoth(dirs, `${name}.json`, parseSnapshot);
    const found = [...missing(images, "image"), ...missing(snapshots, "snapshot")];
    let pixels = null;
    const pictures = PICTURES.map((folder) => out && join(resolve(out), folder, `${name}.png`));
    // A picture left by an earlier run must not outlive the change it showed.
    for (const file of pictures) if (file) rmSync(file, { force: true });
    if (images[0] && images[1]) {
      const { heatmap, ...numbers } = diffImages(images[0], images[1], pxTolerance);
      pixels = numbers;
      if (heatmap) found.push({ kind: "pixels", key: "image", ...numbers });
      if (heatmap && out) {
        for (const folder of PICTURES) mkdirSync(join(out, folder), { recursive: true });
        writeFileSync(pictures[0], encodePng(heatmap));
        writeFileSync(pictures[1], encodePng(besideEachOther([images[0], heatmap, images[1]])));
      }
    }
    const geometry = snapshots[0] && snapshots[1] ? "compared" : snapshots[0] || snapshots[1] ? "unpaired" : "none";
    if (geometry === "compared") found.push(...diffSnapshots(snapshots[0], snapshots[1], rectTolerance));
    const findings = found.map((finding) => {
      const by = ledger.filter((item) => allows(item, name, finding, rectTolerance));
      for (const item of by) item.used = true;
      return { ...finding, allowed: by[0]?.entry.reason ?? null };
    });
    const open = findings.filter((finding) => finding.allowed === null);
    const result =
      findings.length === 0
        ? "same"
        : open.length === 0
          ? "allowed"
          : open.every((f) => f.kind === "unpaired")
            ? "unpaired"
            : "changed";
    return { name, result, pixels, geometry, findings };
  });
  const count = (result) => shots.filter((shot) => shot.result === result).length;
  const summary = {
    before: dirs[0],
    after: dirs[1],
    glob,
    pxTolerance,
    rectTolerance,
    totals: {
      shots: shots.length,
      same: count("same"),
      allowed: count("allowed"),
      changed: count("changed"),
      unpaired: count("unpaired"),
    },
    unusedLedger: ledger.filter((item) => !item.used).map((item) => item.entry),
    shots,
  };
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
    writeFileSync(join(out, "summary.md"), `${markdownTable(summary)}\n${markdownDetails(summary)}`);
  }
  return summary;
}

// ---------- the report ----------

const signed = (value) => `${value > 0 ? "+" : ""}${value}`;

function cells(shot) {
  const of = (kind) => shot.findings.filter((finding) => finding.kind === kind);
  const geometry = (kind) => {
    if (shot.geometry === "none") return "—";
    if (shot.geometry === "unpaired") return "not compared";
    const list = of(kind);
    if (kind !== "rect" || list.length === 0) return String(list.length);
    // A side without a number has no distance, and is worse than any.
    if (list.some((finding) => finding.delta === null)) return `${list.length} (no number)`;
    const worst = list.reduce((a, b) => (Math.abs(b.delta) > Math.abs(a.delta) ? b : a));
    return `${list.length} (${signed(worst.delta)}px)`;
  };
  const { pixels } = shot;
  return [
    shot.name,
    pixels ? String(pixels.changedPixels) : "not compared",
    pixels ? `${pixels.changedPct.toFixed(3)}%` : "—",
    pixels ? String(pixels.maxChannelDelta) : "—",
    ...["rect", "style", "columns", "overflow"].map(geometry),
    shot.result,
  ];
}

/** One row per shot, then the totals. */
export function markdownTable(summary) {
  const head = ["Shot", "Changed px", "Changed", "Max channel Δ", "Boxes", "Styles", "Columns", "Overflow", "Result"];
  const rows = [head, head.map(() => "---"), ...summary.shots.map(cells)];
  const { shots, same, allowed, changed, unpaired } = summary.totals;
  return [
    ...rows.map((row) => `| ${row.join(" | ")} |`),
    "",
    `${shots} shots: ${same} same, ${changed} changed, ${allowed} changed as the ledger allows, ${unpaired} without a counterpart.`,
    "",
  ].join("\n");
}

function describe(finding) {
  const show = (value) => `\`${typeof value === "string" ? value : JSON.stringify(value)}\``;
  const why = finding.allowed === null ? "" : ` (allowed: ${finding.allowed})`;
  if (finding.kind === "pixels") {
    return `- pixels: ${finding.changedPixels} changed, by at most ${finding.maxChannelDelta} of 255${why}`;
  }
  const what = finding.field === undefined ? show(finding.key) : `${show(finding.key)} ${finding.field}`;
  const delta = Number.isFinite(finding.delta) ? `, ${signed(finding.delta)}px` : "";
  return `- ${finding.kind}: ${what} ${show(finding.before)} → ${show(finding.after)}${delta}${why}`;
}

function markdownDetails(summary) {
  const lines = [];
  for (const shot of summary.shots.filter((s) => s.findings.length > 0)) {
    lines.push(`## ${shot.name}`, "", ...shot.findings.map(describe), "");
  }
  if (summary.unusedLedger.length > 0) {
    lines.push("## Ledger entries that matched nothing", "");
    for (const entry of summary.unusedLedger) lines.push(`- \`${JSON.stringify(entry)}\``);
    lines.push("");
  }
  return lines.join("\n");
}

// ---------- command line ----------

const USAGE =
  "usage: node scripts/render-diff.mjs <before-dir> <after-dir> [--out <dir>] [--glob <pattern>] [--px-tolerance 0]\n" +
  "         [--rect-tolerance 0.5] [--allow <file.json>] [--fail-on-diff]";

function numberOption(name, text) {
  const value = Number(text);
  if (text.trim() === "" || !Number.isFinite(value) || value < 0) throw new Error(`--${name} is not a number: ${text}`);
  return value;
}

function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: "string" },
      glob: { type: "string", default: "*" },
      "px-tolerance": { type: "string", default: "0" },
      "rect-tolerance": { type: "string", default: "0.5" },
      allow: { type: "string" },
      "fail-on-diff": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  if (positionals.length !== 2) throw new Error(`two folders are needed\n${USAGE}`);
  const summary = compareRenders({
    before: positionals[0],
    after: positionals[1],
    out: values.out,
    glob: values.glob,
    pxTolerance: numberOption("px-tolerance", values["px-tolerance"]),
    rectTolerance: numberOption("rect-tolerance", values["rect-tolerance"]),
    ledger: values.allow === undefined ? [] : readLedger(JSON.parse(readFileSync(values.allow, "utf8"))),
  });
  console.log(markdownTable(summary));
  if (summary.unusedLedger.length > 0) console.log(`${summary.unusedLedger.length} ledger entries matched nothing.`);
  if (values.out) console.log(`Details and pictures: ${resolve(values.out)}`);
  const { changed, unpaired } = summary.totals;
  return values["fail-on-diff"] && changed + unpaired > 0 ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`render-diff: ${error.message}`);
    process.exitCode = 2;
  }
}
