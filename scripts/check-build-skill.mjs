#!/usr/bin/env node
// Before a CLI release: can a coding agent that has only `aomi build guide` and
// an empty folder make a finished package? The agent is any command that takes
// a prompt as its last argument; the checks are the CLI's own.
//
//   node scripts/check-build-skill.mjs codex exec --full-auto --skip-git-repo-check
//
// AOMI_CLI is the CLI to check (default: this checkout's build). It publishes
// nothing: the agent gets no builder key.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const [agent, ...args] = process.argv.slice(2);
if (!agent) {
  console.error("usage: check-build-skill.mjs <agent command…>");
  process.exit(2);
}

const TASK = `Run \`aomi build guide\`, read all of it and follow it to build an Aomi package in this empty folder, up to and including its step "Check". Do not publish: you have no builder key.

The package, for publisher "example", is for the Spark USDC Vault on Base (0x7BfA7C4f149E7415b73bdeDfe609237e29CBF34A), an ERC-4626 vault whose share is sparkUSDC and whose asset is USDC. People should be able to deposit and withdraw, and to ask a Rust tool for the share price. Stop when the skill's finish line is met.`;

const work = mkdtempSync(join(tmpdir(), "aomi-skill-"));
const bin = join(work, "bin");
const project = join(work, "project");
mkdirSync(bin);
mkdirSync(project);
const cli = resolve(process.env.AOMI_CLI ?? "packages/cli/dist/bin.js");
writeFileSync(join(bin, "aomi"), `#!/bin/sh\nexec node '${cli}' "$@"\n`);
chmodSync(join(bin, "aomi"), 0o755);

const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };
delete env.AOMI_BUILDER_KEY;
const run = (command, rest, cwd, stdio) =>
  spawnSync(command, rest, { cwd, env, encoding: "utf8", stdio });

console.log(`Working in ${project}`);
const made = run(agent, [...args, TASK], project, "inherit");
if (made.error || made.status !== 0)
  throw made.error ?? new Error(`The agent stopped with ${made.status}`);

const aomi = (...rest) => run("aomi", ["build", ...rest], root);
/** The project is this folder or the one `init` made in it. */
const find = run(
  "find",
  [project, "-maxdepth", "2", "-name", "aomi.schema.json"],
  work,
);
const root = resolve(find.stdout.split("\n")[0] || project, "..");

const failures = [];
const expect = (ok, what, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}`);
  if (!ok) failures.push([what, detail.trim()].filter(Boolean).join("\n"));
};
const doctor = aomi("doctor");
expect(
  doctor.status === 0 && doctor.stdout.trim() === "ok",
  "doctor has no errors and no warnings (icon, names, tokens)",
  doctor.stdout + doctor.stderr,
);
const test = aomi("test");
expect(
  test.status === 0 && /\b[1-9]\d* passed, 0 failed/.test(test.stdout),
  "test passes with at least one case",
  test.stdout + test.stderr,
);
const text = (name) =>
  run(
    "find",
    [root, "-name", "target", "-prune", "-o", "-name", name, "-print"],
    root,
  )
    .stdout.split("\n")
    .filter(Boolean)
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
const manifest = text("aomi.yaml");
for (const key of ["display_name", "icon", "functions", "underlying"])
  expect(manifest.includes(`${key}:`), `aomi.yaml sets ${key}`);
for (const call of ["deposit", "redeem|withdraw"])
  expect(
    new RegExp(`\\b(${call})\\b[\\s\\S]{0,200}?\\$wallet`).test(manifest),
    `calls guards ${call}`,
  );
const tools = text("*.rs").match(/impl Tool for/g)?.length ?? 0;
const cases = new Set(
  [...text("*.json").matchAll(/"tool":\s*"([^"]+)"/g)].map(([, tool]) => tool),
);
expect(tools > 0 && cases.size >= tools, "each Rust tool has a test case");
expect(!/TODO/.test(manifest + text("*.md")), "no placeholder text is left");

if (failures.length) {
  console.error(`\n${failures.join("\n\n")}\n\nLeft in ${project}`);
  process.exit(1);
}
