// Type-checks the apps that use @n-uf/ledger-ui against this checkout, before a breaking change lands.
//
// Each app is exported from its repository with `git archive` into a temporary folder, so its live checkout, branches
// and worktree list are never written to. There it is installed from its own lockfile, given this checkout's packed
// tarball in place of the published package, and type-checked.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const HELP = `consumers-check: type-check the apps that use @n-uf/ledger-ui against this checkout

  node scripts/consumers-check.mjs [--dry-run] [--only NAME,...] [--ref NAME=REF ...] [--keep]

  --dry-run      print what would be checked, and at which commit; create nothing
  --only NAMES   only these apps (comma-separated)
  --ref N=REF    check app N at REF instead of HEAD; repeatable
  --keep         keep the temporary folder
  --help         this text

Uncommitted changes in an app's checkout are not checked. An app with no checkout on this machine is skipped.
Exit: 0 every checked app is green, 1 any is red, 2 bad call, 3 nothing could be checked.`;

/** `dir`: the workspace folder that imports the library. */
const CONSUMERS = [
  { name: "spendboard", repo: "/opt/projects/spendboard", dir: "apps/web", types: ["pnpm", "types"] },
  { name: "nuf-ui", repo: "/opt/projects/nuf-ui", dir: ".", types: ["pnpm", "types"] },
];
const PACKAGE = "@n-uf/ledger-ui";
const root = resolve(import.meta.dirname, "..");

process.exitCode = main();

function main() {
  let args;
  try {
    args = parseArgs({
      options: {
        "dry-run": { type: "boolean", default: false },
        only: { type: "string" },
        ref: { type: "string", multiple: true, default: [] },
        keep: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
    }).values;
  } catch (error) {
    return badCall(error.message);
  }
  if (args.help) {
    console.log(HELP);
    return 0;
  }

  const known = CONSUMERS.map((c) => c.name);
  const only = args.only?.split(",") ?? known;
  const refs = args.ref.map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]);
  const unknown = [...only, ...refs.map(([name]) => name)].filter((name) => !known.includes(name));
  if (unknown.length > 0) return badCall(`unknown app: ${unknown.join(", ")} (known: ${known.join(", ")})`);

  const plan = CONSUMERS.filter((c) => only.includes(c.name)).map((c) => {
    const ref = Object.fromEntries(refs)[c.name] ?? "HEAD";
    if (!existsSync(c.repo)) return { ...c, ref, skip: `no checkout at ${c.repo}` };
    try {
      return { ...c, ref, sha: git(c.repo, "rev-parse", "--verify", `${ref}^{commit}`) };
    } catch {
      return { ...c, ref, skip: `no commit ${ref}` };
    }
  });

  if (args["dry-run"]) {
    for (const c of plan) {
      const what = c.skip
        ? `skip: ${c.skip}`
        : `${c.ref} = ${c.sha.slice(0, 8)}, ${adoption(c)}, runs "${c.types.join(" ")}"`;
      console.log(`${c.name}: ${what}`);
    }
    console.log("consumers-check: dry run, nothing created");
    return 0;
  }

  const tmp = mkdtempSync(join(tmpdir(), "ledger-ui-consumers-"));
  try {
    let tarball;
    const results = plan.map((c) => {
      if (c.skip) return report(c, "skipped", c.skip);
      tarball ??= pack(tmp);
      try {
        check(c, tmp, tarball);
        return report(c, "green", `${c.sha.slice(0, 8)}, ${adoption(c)}`);
      } catch (error) {
        return report(c, "red", `${error.stdout ?? ""}${error.stderr ?? ""}`.trim() || error.message);
      }
    });
    if (results.includes("red")) return 1;
    return results.includes("green") ? 0 : 3;
  } finally {
    if (args.keep) console.log(`consumers-check: kept ${tmp}`);
    else rmSync(tmp, { recursive: true, force: true });
  }
}

function pack(tmp) {
  run("pnpm", ["--dir", "packages/ledger-ui", "pack", "--pack-destination", tmp], root);
  return join(
    tmp,
    readdirSync(tmp).find((file) => file.endsWith(".tgz")),
  );
}

function check(consumer, tmp, tarball) {
  const app = join(tmp, consumer.name);
  mkdirSync(app);
  const archive = `${app}.tar`;
  git(consumer.repo, "archive", "--format=tar", `--output=${archive}`, consumer.sha);
  run("tar", ["-xf", archive, "-C", app], tmp);
  run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline", "--ignore-scripts"], app);
  const installed = join(app, consumer.dir, "node_modules", PACKAGE);
  rmSync(installed, { recursive: true, force: true });
  mkdirSync(installed, { recursive: true });
  run("tar", ["-xzf", tarball, "-C", installed, "--strip-components=1"], tmp);
  run(consumer.types[0], consumer.types.slice(1), app);
}

/** Whether the app's manifest names the library yet. Until it does, a green result only says the app itself is fine. */
function adoption(consumer) {
  const file = consumer.dir === "." ? "package.json" : `${consumer.dir}/package.json`;
  const manifest = JSON.parse(git(consumer.repo, "show", `${consumer.sha}:${file}`));
  return manifest.dependencies?.[PACKAGE] ? `uses ${PACKAGE}` : `does not use ${PACKAGE} yet`;
}

function report(consumer, state, detail) {
  console.log(`${state.padEnd(7)} ${consumer.name}: ${detail}`);
  return state;
}

function badCall(message) {
  console.error(`consumers-check: ${message}\n\n${HELP}`);
  return 2;
}

function git(repo, ...args) {
  return run("git", ["-C", repo, ...args], root).trim();
}

function run(command, args, cwd) {
  return execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
}
