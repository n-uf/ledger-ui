// node --test scripts/render-diff.test.mjs

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { compareRenders, decodePng, diffImages, encodePng, globToRegExp, readLedger } from "./render-diff.mjs";

const SCRIPT = join(import.meta.dirname, "render-diff.mjs");

/** A picture with no two rows or columns alike, so a wrong filter or offset shows. */
function picture(width = 23, height = 17) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const [x, y] = [i % width, Math.floor(i / width)];
    data.set([(x * 37 + y * 11) % 256, (x * y * 7) % 256, (255 - x * 5 + y * 3) % 256, 255 - ((x + y) % 3)], i * 4);
  }
  return { width, height, data };
}

function pixelOf(image, x, y) {
  return [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];
}

/** A copy with one pixel's channel moved. */
function mutated(image, x, y, by = 40) {
  const data = image.data.slice();
  const at = (y * image.width + x) * 4;
  data[at] = data[at] > 127 ? data[at] - by : data[at] + by;
  return { ...image, data };
}

const snapshot = (change = {}) => ({
  elements: {
    "pane[pools]": {
      rect: { x: 10, y: 20, w: 300, h: 200, ...change.rect },
      style: { color: "rgb(20, 30, 40)", "font-size": "12px", ...change.style },
    },
    ...change.elements,
  },
  tables: { "pane[ledger]": change.columns ?? { shown: ["date", "item"], hidden: ["note"] } },
  overflow: { page: change.overflow ?? { x: false, y: false } },
});

/** A PNG file of any color type, written by hand: what the encoder here never makes. */
function rawPng({ width, height, color, depth = 8, extra = [], rows }) {
  const chunk = (type, body) => {
    const named = Buffer.concat([Buffer.from(type, "latin1"), Buffer.from(body)]);
    const out = Buffer.alloc(named.length + 8);
    out.writeUInt32BE(named.length - 4, 0);
    out.set(named, 4);
    out.writeUInt32BE(crc32(named), named.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([depth, color], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    ...extra.map(([type, body]) => chunk(type, body)),
    chunk("IDAT", deflateSync(Buffer.from(rows.flatMap((row) => [0, ...row])))),
    chunk("IEND", []),
  ]);
}

describe("PNG", () => {
  it("comes back byte for byte through every filter type", () => {
    const image = picture();
    for (const filter of [0, 1, 2, 3, 4]) {
      const back = decodePng(encodePng(image, filter));
      assert.deepEqual([back.width, back.height], [23, 17]);
      assert.deepEqual(back.data, image.data, `filter ${filter}`);
    }
  });

  it("reads gray, RGB, palette and gray with alpha", () => {
    const read = (file) => {
      const image = decodePng(rawPng({ width: 2, height: 1, ...file }));
      return [pixelOf(image, 0, 0), pixelOf(image, 1, 0)];
    };
    assert.deepEqual(read({ color: 0, rows: [[7, 9]] }), [
      [7, 7, 7, 255],
      [9, 9, 9, 255],
    ]);
    assert.deepEqual(read({ color: 2, rows: [[1, 2, 3, 4, 5, 6]], extra: [["tRNS", [0, 4, 0, 5, 0, 6]]] }), [
      [1, 2, 3, 255],
      [4, 5, 6, 0],
    ]);
    const extra = [
      ["PLTE", [10, 11, 12, 20, 21, 22]],
      ["tRNS", [99]],
    ];
    assert.deepEqual(read({ color: 3, rows: [[1, 0]], extra }), [
      [20, 21, 22, 255],
      [10, 11, 12, 99],
    ]);
    assert.deepEqual(read({ color: 4, rows: [[7, 100, 9, 200]] }), [
      [7, 7, 7, 100],
      [9, 9, 9, 200],
    ]);
  });

  it("refuses what it cannot read rather than guess", () => {
    const good = encodePng(picture());
    assert.throws(() => decodePng(Buffer.from("not a png")), /not a PNG/);
    assert.throws(() => decodePng(good.subarray(0, good.length - 20)), /truncated/);
    const broken = Buffer.from(good);
    broken[60] ^= 1;
    assert.throws(() => decodePng(broken), /checksum/);
    assert.throws(() => decodePng(rawPng({ width: 1, height: 1, color: 0, depth: 16, rows: [[1, 2]] })), /8-bit/);
  });
});

describe("diffImages", () => {
  it("finds nothing in two equal images", () => {
    assert.deepEqual(diffImages(picture(), picture()), {
      width: 23,
      height: 17,
      changedPixels: 0,
      changedPct: 0,
      maxChannelDelta: 0,
      heatmap: null,
    });
  });

  it("finds one changed pixel, says by how much, and marks it alone in magenta", () => {
    const got = diffImages(picture(), mutated(picture(), 5, 3));
    assert.equal(got.changedPixels, 1);
    assert.equal(got.maxChannelDelta, 40);
    assert.equal(got.changedPct, 100 / (23 * 17));
    for (let y = 0; y < 17; y++) {
      for (let x = 0; x < 23; x++) {
        const magenta = pixelOf(got.heatmap, x, y).join() === "255,0,255,255";
        assert.equal(magenta, x === 5 && y === 3, `${x},${y}`);
      }
    }
  });

  it("holds a change up to the tolerance, and still reports it", () => {
    const at = (tolerance) => diffImages(picture(), mutated(picture(), 5, 3, 4), tolerance);
    assert.deepEqual([at(4).changedPixels, at(4).maxChannelDelta], [0, 4]);
    assert.equal(at(3).changedPixels, 1);
  });

  it("counts what only one of two sizes has", () => {
    const got = diffImages(picture(4, 4), { ...picture(4, 4), height: 3, data: picture(4, 4).data.slice(0, 48) });
    assert.deepEqual([got.height, got.changedPixels, got.maxChannelDelta], [4, 4, 255]);
  });

  it("leaves out the corner that neither of a wider and a taller image covers", () => {
    const same = [9, 9, 9, 255];
    const wide = { width: 2, height: 1, data: Uint8Array.from([...same, ...same]) };
    const tall = { width: 1, height: 2, data: Uint8Array.from([...same, ...same]) };
    for (const [a, b] of [
      [wide, tall],
      [tall, wide],
    ]) {
      const got = diffImages(a, b);
      assert.deepEqual([got.width, got.height, got.changedPixels], [2, 2, 2]);
      // Two of the three pixels there are.
      assert.equal(got.changedPct, (2 / 3) * 100);
      assert.deepEqual(pixelOf(got.heatmap, 1, 0), [255, 0, 255, 255]);
      assert.deepEqual(pixelOf(got.heatmap, 0, 1), [255, 0, 255, 255]);
      assert.deepEqual(pixelOf(got.heatmap, 1, 1), [255, 255, 255, 255]);
    }
  });
});

describe("two folders of shots", () => {
  let root;
  const at = (...parts) => join(root, ...parts);
  before(() => {
    root = mkdtempSync(join(tmpdir(), "render-diff-"));
  });
  after(() => rmSync(root, { recursive: true, force: true }));
  beforeEach(() => {
    rmSync(root, { recursive: true, force: true });
    for (const side of ["before", "after"]) mkdirSync(at(side), { recursive: true });
  });
  function shot(name, sides) {
    for (const [side, { image, json }] of Object.entries(sides)) {
      if (image) writeFileSync(at(side, `${name}.png`), encodePng(image));
      if (json) writeFileSync(at(side, `${name}.json`), JSON.stringify(json));
    }
  }
  const compare = (options = {}) => compareRenders({ before: at("before"), after: at("after"), ...options });
  const run = (...args) =>
    spawnSync(process.execPath, [SCRIPT, at("before"), at("after"), ...args], { encoding: "utf8" });

  it("the same shots: no difference, no pictures, exit 0", () => {
    const side = { image: picture(), json: snapshot() };
    shot("a", { before: side, after: side });
    const { status, stdout } = run("--out", at("out"), "--fail-on-diff");
    assert.equal(status, 0);
    assert.match(stdout, /\| a \| 0 \| 0\.000% \| 0 \| 0 \| 0 \| 0 \| 0 \| same \|/);
    assert.equal(existsSync(at("out", "diff")), false);
    assert.equal(JSON.parse(readFileSync(at("out", "summary.json"), "utf8")).totals.same, 1);
  });

  it("one pixel: a heatmap, a strip of three, and exit 1 only when asked", () => {
    const was = picture();
    const is = mutated(was, 5, 3);
    shot("a", { before: { image: was }, after: { image: is } });
    const out = at("out");
    assert.equal(run("--out", out).status, 0);
    assert.equal(run("--out", out, "--fail-on-diff").status, 1);
    assert.equal(run("--px-tolerance", "40", "--fail-on-diff").status, 0);
    const heat = decodePng(readFileSync(join(out, "diff", "a.png")));
    assert.deepEqual(pixelOf(heat, 5, 3), [255, 0, 255, 255]);
    const strip = decodePng(readFileSync(join(out, "side-by-side", "a.png")));
    assert.deepEqual([strip.width, strip.height], [23 * 3 + 16, 17]);
    assert.deepEqual(pixelOf(strip, 5, 3), pixelOf(was, 5, 3));
    assert.deepEqual(pixelOf(strip, 23 + 8 + 5, 3), [255, 0, 255, 255]);
    assert.deepEqual(pixelOf(strip, 2 * (23 + 8) + 5, 3), pixelOf(is, 5, 3));
    assert.match(readFileSync(join(out, "summary.md"), "utf8"), /pixels: 1 changed, by at most 40 of 255/);
    // Fixed: the old pictures go.
    shot("a", { after: { image: was } });
    assert.equal(run("--out", out, "--fail-on-diff").status, 0);
    assert.equal(existsSync(join(out, "diff", "a.png")), false);
    assert.equal(existsSync(join(out, "side-by-side", "a.png")), false);
  });

  it("a box past half a pixel and a color one step off fail, though no pixel changed", () => {
    const image = picture();
    const cases = [
      [{ rect: { h: 200.5 } }, 0, null],
      [{ rect: { h: 200.51 } }, 1, { kind: "rect", field: "h", delta: 0.51 }],
      [{ rect: { x: 9 } }, 1, { kind: "rect", field: "x", delta: -1 }],
      [{ style: { color: "rgb(20, 30, 41)" } }, 1, { kind: "style", field: "color", after: "rgb(20, 30, 41)" }],
      [{ columns: { shown: ["date"], hidden: ["item", "note"] } }, 1, { kind: "columns", key: "pane[ledger]" }],
      [{ overflow: { x: true, y: false } }, 1, { kind: "overflow", key: "page" }],
      [{ elements: { "pane[new]": snapshot().elements["pane[pools]"] } }, 1, { kind: "unpaired", key: "pane[new]" }],
    ];
    for (const [change, status, finding] of cases) {
      shot("a", { before: { image, json: snapshot() }, after: { image, json: snapshot(change) } });
      assert.equal(run("--fail-on-diff").status, status, JSON.stringify(change));
      const { findings, pixels } = compare().shots[0];
      assert.equal(pixels.changedPixels, 0);
      assert.equal(findings.length, finding ? 1 : 0);
      if (finding) assert.partialDeepStrictEqual(findings[0], finding);
    }
    assert.equal(compare({ rectTolerance: 0.5 }).totals.unpaired, 1);
  });

  it("the ledger allows exactly the change it names, by its sign", () => {
    const image = picture();
    const change = { rect: { h: 196 }, style: { color: "red" } };
    shot("1440-fleet", {
      before: { image, json: snapshot() },
      after: { image: mutated(image, 1, 1), json: snapshot(change) },
    });
    const rect = { shot: "*fleet", kind: "rect", key: "pane[pools]", field: "h", delta: -4, reason: "shorter head" };
    const style = {
      shot: "*",
      kind: "style",
      key: "pane[*",
      field: "color",
      before: "rgb(20, 30, 40)",
      after: "red",
      reason: "new ink",
    };
    const pixels = { shot: "*", kind: "pixels", maxChangedPct: 1, reason: "both" };
    const result = (...entries) => compare({ ledger: readLedger(entries) });
    assert.equal(result(rect, style, pixels).totals.allowed, 1);
    assert.equal(result({ ...rect, delta: 4 }, style, pixels).totals.changed, 1);
    assert.equal(result(rect, { ...style, after: "blue" }, pixels).totals.changed, 1);
    assert.equal(result(rect, style, { ...pixels, maxChangedPct: 0.1 }).totals.changed, 1);
    assert.equal(result({ ...rect, shot: "*rollups" }, style, pixels).unusedLedger.length, 1);
    writeFileSync(at("allow.json"), JSON.stringify([rect, style, pixels]));
    assert.equal(run("--allow", at("allow.json"), "--fail-on-diff").status, 0);
    for (const entry of [
      { ...rect, reason: "" },
      { ...rect, delta: "-4" },
      { ...rect, kind: "size" },
      { kind: "rect" },
    ]) {
      assert.throws(() => readLedger([entry]), /ledger entry 1/);
    }
  });

  it("a box that is no number on one side is a difference no delta allows", () => {
    const entry = { shot: "*", kind: "rect", key: "*", field: "x", delta: 0, reason: "nothing moved" };
    const cases = [
      [0, null],
      [null, 0],
      [0, undefined],
      [null, null],
      [0, "0"],
    ];
    for (const [was, is] of cases) {
      shot("a", { before: { json: snapshot({ rect: { x: was } }) }, after: { json: snapshot({ rect: { x: is } }) } });
      const { shots, totals, unusedLedger } = compare({ ledger: readLedger([entry]), out: at("out") });
      assert.deepEqual(shots[0].findings, [
        { kind: "rect", key: "pane[pools]", field: "x", before: was, after: is ?? null, delta: null, allowed: null },
      ]);
      assert.deepEqual([totals.changed, unusedLedger.length], [1, 1]);
      const report = readFileSync(at("out", "summary.md"), "utf8");
      assert.match(report, /\| 1 \(no number\) \|/);
      assert.doesNotMatch(report, /nullpx/);
    }
    // No box at all on one side.
    const boxless = snapshot();
    delete boxless.elements["pane[pools]"].rect;
    shot("a", { before: { json: snapshot() }, after: { json: boxless } });
    assert.deepEqual(
      compare().shots[0].findings.map((f) => [f.field, f.after, f.delta]),
      ["x", "y", "w", "h"].map((field) => [field, null, null]),
    );
  });

  it("the ledger takes no name that is null, empty or not text", () => {
    const unpaired = { kind: "unpaired", shot: "*", key: "image", reason: "a new shot" };
    const rect = { kind: "rect", shot: "*", key: "pane[pools]", field: "h", delta: 1, reason: "taller" };
    const style = { kind: "style", shot: "*", key: "*", field: "color", before: "a", after: "b", reason: "ink" };
    const pixels = { kind: "pixels", shot: "*", maxChangedPct: 1, reason: "ink" };
    const columns = { kind: "columns", shot: "*", key: "*", before: [], after: [], reason: "fewer" };
    assert.equal(readLedger([unpaired, rect, style, pixels, columns]).length, 5);
    for (const wrong of [null, "", 7, ["*"], undefined]) {
      for (const [entry, field] of [
        ...[unpaired, rect, style, pixels, columns].map((entry) => [entry, "shot"]),
        ...[unpaired, rect, style, columns].map((entry) => [entry, "key"]),
        ...[rect, style].map((entry) => [entry, "field"]),
      ]) {
        const said = new RegExp(`^ledger entry 2: ${field} is not a name or a pattern$`);
        const read = () => readLedger([pixels, { ...entry, [field]: wrong }]);
        assert.throws(read, { message: said }, `${entry.kind} ${field}`);
      }
    }
    for (const entry of [null, "rect", 7]) assert.throws(() => readLedger([entry]), /entry 1: it is not an object/);
  });

  it("never writes into a folder it compares, by whatever name it is given", () => {
    const out = at("out");
    const folder = (path, image) => {
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, "a.png"), encodePng(image));
      return path;
    };
    const was = folder(at("before"), picture());
    const is = folder(at("after"), mutated(picture(), 5, 3));
    const diff = folder(join(out, "diff"), mutated(picture(), 1, 1));
    const strips = folder(join(out, "side-by-side"), mutated(picture(), 2, 2));
    symlinkSync(diff, at("link-to-diff"));
    symlinkSync(out, at("link-to-out"));
    // An output folder that is itself a link to an input, and one whose pictures folder is.
    symlinkSync(was, at("link-to-before"));
    mkdirSync(at("linked"));
    symlinkSync(was, at("linked", "diff"));
    const files = () =>
      readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((file) => file.isFile())
        .map((file) => join(file.parentPath, file.name))
        .sort()
        .map((path) => [path, readFileSync(path, "hex")]);
    const all = files();
    for (const options of [
      { before: diff, after: is, out },
      { before: was, after: strips, out },
      { before: at("link-to-diff"), after: is, out },
      { before: was, after: at("link-to-diff"), out },
      { before: diff, after: is, out: at("link-to-out") },
      { before: was, after: is, out: at("link-to-before") },
      { before: was, after: is, out: at("linked") },
      { before: was, after: is, out: is },
    ]) {
      assert.throws(() => compareRenders(options), /--out writes to .+, which is the compared folder/);
      assert.deepEqual(files(), all, JSON.stringify(options));
    }
    // A folder that is not there yet, inside an input: its own name, so nothing is lost.
    assert.equal(compareRenders({ before: was, after: is, out: join(was, "new", "out") }).totals.changed, 1);
    assert.deepEqual(readFileSync(join(was, "a.png")), encodePng(picture()));
  });

  it("says what it could not compare", () => {
    const image = picture();
    shot("both", { before: { image }, after: { image, json: snapshot() } });
    shot("gone", { before: { image }, after: {} });
    shot("new", { before: {}, after: { image } });
    const { shots, totals } = compare();
    assert.deepEqual(totals, { shots: 3, same: 0, allowed: 0, changed: 0, unpaired: 3 });
    assert.deepEqual(
      shots.map(({ name, findings }) => [name, findings.map((f) => `${f.key} ${f.before} ${f.after}`)]),
      [
        ["both", ["snapshot missing present"]],
        ["gone", ["image present missing"]],
        ["new", ["image missing present"]],
      ],
    );
    assert.equal(run("--fail-on-diff").status, 1);
  });

  it("the glob chooses shots by name; none, a bad option or a bad file is an error, not a pass", () => {
    shot("390-tiling-dark", { before: { image: picture() }, after: { image: picture() } });
    shot("390-home", { before: { image: picture() }, after: {} });
    assert.deepEqual(
      compare({ glob: "*tiling*" }).shots.map((s) => s.name),
      ["390-tiling-dark"],
    );
    assert.equal(globToRegExp("a.b?").test("axbc"), false);
    assert.equal(run("--glob", "*nothing*").status, 2);
    assert.equal(run("--px-tolerance", "x").status, 2);
    assert.equal(run("--nope").status, 2);
    assert.equal(run("--out", at("after")).status, 2);
    writeFileSync(at("after", "390-tiling-dark.png"), "junk");
    const { status, stderr } = run("--glob", "*tiling*");
    assert.equal(status, 2);
    assert.match(stderr, /390-tiling-dark\.png: PNG: not a PNG file/);
  });
});
