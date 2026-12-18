#!/usr/bin/env node
// Moves npm `latest` to the versions a packages-v* tag published to `next`.
// npm authorizes `dist-tag add` through this workflow's trusted publisher
// (OIDC), so no npm token is stored anywhere.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NPM_PACKAGE_DIRECTORIES } from "./npm-package-directories.mjs";

const REPOSITORY = "https://github.com/aomi-labs/aomi";
const WORKFLOW = ".github/workflows/publish-npm-tag.yml";
const REGISTRY = "https://registry.npmjs.org";

const tag = process.env.PACKAGES_TAG;
if (!/^packages-v/.test(tag ?? ""))
  throw new Error("PACKAGES_TAG must name a packages-v* tag");
const apply = process.env.NPM_LATEST_APPLY === "true";
// The tag's checkout, which may be older than this script.
const root = process.env.PACKAGES_ROOT ?? ".";

// Every package is checked before the first registry write.
const moves = [];
for (const directory of NPM_PACKAGE_DIRECTORIES) {
  const manifest = JSON.parse(
    readFileSync(resolve(root, directory, "package.json"), "utf8"),
  );
  if (manifest.private) continue;
  const { name, version } = manifest;
  const latest = (await registryJson(`/${encode(name)}`))["dist-tags"]?.latest;
  if (latest === version) {
    console.log(`${name}: latest is already ${version}`);
    continue;
  }
  // latest is what an untagged install gets, so a prerelease never takes it.
  if (!/^\d+\.\d+\.\d+$/.test(version))
    throw new Error(`${name}: ${version} is not a stable release`);
  // A stable version sorts above any prerelease of its own core, so only a
  // higher core can make the current latest newer.
  if (latest && compareCores(latest, version) > 0)
    throw new Error(
      `${name}: refuse to move latest back from ${latest} to ${version}`,
    );
  await requireProvenance(name, version);
  console.log(`${name}: latest ${latest ?? "(none)"} -> ${version}`);
  moves.push({ name, version });
}

if (!apply) {
  console.log("Dry run: set NPM_LATEST_APPLY=true to move latest.");
  process.exit(0);
}

for (const { name, version } of moves)
  execFileSync("npm", ["dist-tag", "add", `${name}@${version}`, "latest"], {
    stdio: "inherit",
  });

// An untagged install reads the packument, which can lag the write.
for (const { name, version } of moves) {
  for (let attempt = 1; ; attempt++) {
    const latest = (await registryJson(`/${encode(name)}`))["dist-tags"]
      ?.latest;
    if (latest === version) break;
    if (attempt === 10)
      throw new Error(
        `${name}: registry still serves latest ${latest}, not ${version}`,
      );
    await new Promise((done) => setTimeout(done, 6_000));
  }
  console.log(`${name}: untagged installs resolve ${version}`);
}

// Only a version this workflow built from a packages-v* tag may become
// latest. An unchanged package keeps the version an earlier tag published.
async function requireProvenance(name, version) {
  const { attestations = [] } = await registryJsonOnceAvailable(
    `/-/npm/v1/attestations/${encode(name)}@${version}`,
  );
  const built = attestations.some(({ predicateType, bundle }) => {
    if (!predicateType?.startsWith("https://slsa.dev/provenance/"))
      return false;
    const statement = JSON.parse(
      Buffer.from(bundle.dsseEnvelope.payload, "base64").toString("utf8"),
    );
    const workflow =
      statement.predicate?.buildDefinition?.externalParameters?.workflow;
    return (
      workflow?.repository === REPOSITORY &&
      workflow?.path === WORKFLOW &&
      workflow?.ref?.startsWith("refs/tags/packages-v")
    );
  });
  if (!built)
    throw new Error(
      `${name}@${version} has no provenance from ${WORKFLOW} at a packages-v* tag`,
    );
}

async function registryJson(path) {
  const response = await fetch(`${REGISTRY}${path}`, {
    headers: { "cache-control": "no-cache" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
  return response.json();
}

// npm answers 404 for a version it is still processing, which can take
// minutes after publish for a large package.
async function registryJsonOnceAvailable(path) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${REGISTRY}${path}`, {
      headers: { "cache-control": "no-cache" },
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok) return response.json();
    if (response.status !== 404 || attempt === 20)
      throw new Error(`GET ${path} answered ${response.status}`);
    await new Promise((done) => setTimeout(done, 30_000));
  }
}

function encode(name) {
  return name.replace("/", "%2f");
}

function compareCores(left, right) {
  const core = (version) => version.split(/[-+]/)[0].split(".").map(Number);
  const [a, b] = [core(left), core(right)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
