#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
const tag = process.env.GITHUB_REF_NAME;
if (!/^packages-v/.test(tag ?? ""))
  throw new Error(
    "Package publication requires the tested packages-v* tag workflow",
  );
const repository = process.env.GITHUB_REPOSITORY;
const ciRun = execFileSync(
  "gh",
  [
    "api",
    `repos/${repository}/actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=${process.env.GITHUB_SHA}&status=success&per_page=100`,
    "--jq",
    ".workflow_runs[0].id // empty",
  ],
  { encoding: "utf8" },
).trim();
if (!ciRun) throw new Error("Publication requires successful same-SHA main CI");
const contractsJob = execFileSync(
  "gh",
  [
    "api",
    "--paginate",
    `repos/${repository}/actions/runs/${ciRun}/jobs?filter=latest&per_page=100`,
    "--jq",
    '.jobs[] | select((.name | endswith("Widget package contracts · API, fresh installs, docs / contracts")) and .conclusion == "success") | .id',
  ],
  { encoding: "utf8" },
).trim();
if (!contractsJob)
  throw new Error(
    "Publication requires successful same-SHA widget package contracts",
  );
const head = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const tagged = execFileSync("git", ["rev-parse", `${tag}^{commit}`], {
  encoding: "utf8",
}).trim();
if (head !== tagged || head !== process.env.GITHUB_SHA)
  throw new Error("Checkout must equal the immutable tag SHA");
if (
  execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
    encoding: "utf8",
  }).trim()
)
  throw new Error("Refuse to publish a modified tracked checkout");
const directories = [
  "packages/client",
  "packages/react",
  "packages/service-identity",
  "packages/account",
  "packages/deploy",
  // The CLI's optional binaries go first, so its install can resolve them.
  "packages/build-core-linux-x64",
  "packages/build-core-darwin-arm64",
  "packages/cli",
  "packages/widget",
];
// Every package is checked before the first registry write, so a missing
// file publishes nothing rather than half a release.
const publishable = directories.filter((directory) => {
  const path = resolve(directory, "package.json");
  if (!existsSync(path))
    throw new Error(`Missing publishable manifest: ${directory}`);
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  if (manifest.private) return false;
  // npm rejects a provenance publish whose repository differs from the
  // GitHub repository that built it.
  if (manifest.repository?.url !== "git+https://github.com/aomi-labs/aomi.git")
    throw new Error(`${manifest.name} must name the aomi-labs/aomi repository`);
  // npm leaves a missing listed file out silently: a binary package would
  // publish empty.
  for (const file of manifest.files ?? [])
    if (!/[*?]/.test(file) && !existsSync(resolve(directory, file)))
      throw new Error(`${manifest.name} is missing ${file}`);
  return true;
});
for (const directory of publishable)
  execFileSync(
    process.execPath,
    ["scripts/publish-package-if-needed.mjs", directory],
    { stdio: "inherit", env: { ...process.env, NPM_DIST_TAG: "next" } },
  );
execFileSync(process.execPath, ["scripts/check-published-cli.mjs"], {
  stdio: "inherit",
});
