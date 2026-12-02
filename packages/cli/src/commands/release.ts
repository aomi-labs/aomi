import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, normalize, resolve } from "node:path";
import {
  ManagerClient,
  rejectionOf,
  type PromoteReleaseInput,
  type Published,
  type ReleaseKind,
} from "@aomi-labs/internal/manager";
import {
  buildDescription,
  packageVersion,
} from "@aomi-labs/internal/release-format";
import { parse as parseToml } from "smol-toml";
import { readSecret } from "./packages";
import { core } from "../build-core";
import { CliError, json, messageOf, out, table, usage } from "../context";
import {
  bundle,
  packagesOf,
  selected,
  type BuildFlags,
  type Phase,
  type Project,
} from "./build";

/** How a release command reaches Build, and as whom. */
type BuilderFlags = { keyFile?: string; buildUrl?: string; json?: boolean };

/** `AOMI_BUILDER_KEY` or `--key-file`: a builder API key, never printed. */
function builderKey(flags: BuilderFlags): string {
  const key = (
    flags.keyFile
      ? readFileSync(flags.keyFile, "utf8")
      : process.env.AOMI_BUILDER_KEY
  )?.trim();
  if (!key) throw usage("Set AOMI_BUILDER_KEY or pass --key-file");
  return key;
}

/**
 * The release API on the Build edge, which serves the manager's `/api/<path>`
 * at `/api/build/<path>` and swaps the key for a builder bearer.
 */
function builder(flags: BuilderFlags): ManagerClient {
  const origin = (
    flags.buildUrl ??
    process.env.AOMI_BUILD_URL ??
    "https://aomi.build"
  ).replace(/\/+$/, "");
  return new ManagerClient({
    url: origin,
    bearer: builderKey(flags),
    fetch: async (input, init) => {
      const url = new URL(String(input));
      url.pathname = url.pathname.replace(/^\/api\//, "/api/build/");
      // A redirect must never forward a builder secret to another origin.
      if (init?.method === "PUT")
        return fetch(url, { ...init, redirect: "error" });
      // A bundle goes only where it was sent, too.
      if (!(init?.body instanceof Uint8Array)) return fetch(url, init);
      const response = await fetch(url, { ...init, redirect: "manual" });
      if (
        response.type === "opaqueredirect" ||
        (response.status >= 300 && response.status < 400)
      )
        throw new CliError(
          `Not uploaded: ${url.origin} answered the upload with a redirect`,
        );
      return response;
    },
  });
}

/** A refusal prints as `code: message`. */
async function refused<T>(call: Promise<T>): Promise<T> {
  return call.catch((error: unknown) => {
    const rejection = rejectionOf(error);
    // The client wraps what its transport throws: a CLI error reads as itself.
    if (!rejection)
      throw error instanceof Error && error.cause instanceof CliError
        ? error.cause
        : error;
    throw new CliError(
      [rejection.code, rejection.message].filter(Boolean).join(": "),
    );
  });
}

function kindOf(value: string): ReleaseKind {
  if (value !== "package" && value !== "agent")
    throw usage(`Expected package or agent, not ${value}`);
  return value;
}

function releaseName(name: string, publisher?: string): string {
  return publisher && !name.includes("/") ? `${publisher}/${name}` : name;
}

function commandReleaseName(name: string): string {
  const manifest = resolve("aomi.toml");
  if (name.includes("/") || !existsSync(manifest)) return name;
  const { project } = parseToml(readFileSync(manifest, "utf8"));
  const publisher =
    project && typeof project === "object" && "publisher" in project
      ? project.publisher
      : undefined;
  return releaseName(
    name,
    typeof publisher === "string" ? publisher : undefined,
  );
}

function numberOf(value: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0)
    throw usage(`${value} is not a release number`);
  return number;
}

/** A path the manifest names, kept inside its folder. */
function inside(dir: string, path: string): string {
  const clean = normalize(path);
  if (isAbsolute(clean) || clean.startsWith(".."))
    throw usage(`${path} is outside ${dir}`);
  return clean;
}

function print(kind: ReleaseKind, result: Published): void {
  const { release } = result;
  if (kind === "package" && "size" in release) {
    out(
      `published ${result.id} ${packageVersion(release, release.number)} (release ${release.number}, ${release.digest}) · live ${result.live ?? "-"}`,
    );
    out(buildDescription(release));
  } else {
    out(
      `${kind} ${result.id}  release ${release.number}  ${release.digest}  live ${result.live ?? "-"}`,
    );
  }
  if (result.listing) out(`listing: ${result.listing}`);
  for (const warning of result.warnings ?? []) out(`warning: ${warning}`);
}

type PublishFlags = BuilderFlags &
  BuildFlags & {
    root?: string;
    package?: string[];
    agent?: string[];
    promote?: boolean;
    list?: boolean;
  };

type Failure = {
  kind: ReleaseKind;
  name: string;
  phase: Phase;
  message: string;
};
const line = ({ name, message }: Failure) => `${name}: ${message}`;

/**
 * `aomi build publish`: build each package of the root `aomi.toml`, pack and check
 * it with `aomi-build-core`, upload it, then publish the root's agents;
 * `--promote` makes each new release live. Without `--package` or `--agent`
 * it publishes everything the root lists. Each upload prints as it lands,
 * even when its promotion is refused; one that fails is reported after the
 * rest publish, with `--json` as `{failed: [{kind, name, phase, message}]}`.
 * Each promote moves one pointer, so a failure names the pointers that
 * already moved.
 */
export async function publish(flags: PublishFlags): Promise<void> {
  const root = resolve(flags.root ?? ".");
  const rootText = readFileSync(join(root, "aomi.toml"), "utf8");
  const project = core<Project>(["manifest", root]);
  const everything = !flags.package?.length && !flags.agent?.length;
  const listed =
    everything || flags.package?.length ? packagesOf(root, project) : [];
  const packages = selected(root, listed, flags.package);
  const { agents } = project;
  const unnamed: Failure[] = listed.flatMap(({ path, failure }) =>
    failure
      ? [{ kind: "package", name: path, phase: "manifest", message: failure }]
      : [],
  );
  for (const name of flags.agent ?? [])
    if (!agents.some((agent) => agent.name === name))
      throw usage(`${name} is not an agent of ${root}/aomi.toml`);

  const client = builder(flags);
  const failed = everything ? unnamed : [];
  const moved: string[] = [];
  /** Run `upload` and promote its release; the upload reports either way. */
  const release = async (
    kind: ReleaseKind,
    name: string,
    upload: (id: string, at: (phase: Phase) => void) => Promise<Published>,
  ) => {
    let phase: Phase = "upload";
    try {
      const id = releaseName(name, project.publisher);
      const result = await upload(id, (next) => (phase = next));
      phase = "promote";
      try {
        if (flags.promote && result.live !== result.release.number) {
          const { live } = await refused(
            client.promoteRelease({
              kind,
              name: id,
              number: result.release.number,
              expectedLive: result.live,
            }),
          );
          moved.push(
            `${kind} ${result.id}  live ${live} (was ${result.live ?? "-"})${result.live === null ? "" : `  undo: aomi build promote ${kind} ${id} ${result.live}`}`,
          );
          result.live = live;
        }
        if (kind === "package" && flags.list) {
          phase = "listing";
          const state = await refused(
            client.setListing({ name: id, listed: true }),
          );
          result.listing = state.listing;
        }
      } finally {
        if (flags.json) json(result);
        else print(kind, result);
      }
    } catch (error) {
      failed.push({ kind, name, phase, message: messageOf(error) });
    }
  };
  const bundles = mkdtempSync(join(tmpdir(), "aomi-bundles-"));
  try {
    for (const { name, dir } of packages) {
      await release("package", name!, async (id, at) => {
        const file = join(bundles, `${name}.tar`);
        bundle({ dir, name: name! }, flags, file, at);
        at("upload");
        return refused(
          client.publishPackage({
            name: id,
            bundle: readFileSync(file),
            sourceRepo: process.env.GITHUB_REPOSITORY,
            sourceCommit: process.env.GITHUB_SHA,
          }),
        );
      });
    }

    for (const agent of agents) {
      if (!everything && !flags.agent?.includes(agent.name)) continue;
      await release("agent", agent.name, async (id) => {
        const files = agent.voice
          ? {
              [agent.voice]: readFileSync(
                join(root, inside(root, agent.voice)),
                "utf8",
              ),
            }
          : {};
        return refused(
          client.publishAgent({ name: id, root: rootText, files }),
        );
      });
    }
    if (failed.length) {
      if (flags.json) json({ failed });
      throw new CliError(failed.map(line).join("\n"));
    }
  } catch (error) {
    if (!moved.length) throw error;
    throw new CliError(
      [
        messageOf(error),
        "These pointers moved before the failure:",
        ...moved.map((line) => `  ${line}`),
      ].join("\n"),
    );
  } finally {
    rmSync(bundles, { recursive: true, force: true });
  }
}

/** Promote a package by number or version, or an agent by config number. */
export async function promote(
  flags: BuilderFlags & { keepLive?: boolean },
  kindOrName: string,
  nameOrTarget: string,
  explicitTarget?: string,
): Promise<void> {
  const kind = explicitTarget === undefined ? "package" : kindOf(kindOrName);
  const name = commandReleaseName(
    explicitTarget === undefined ? kindOrName : nameOrTarget,
  );
  const target = explicitTarget ?? nameOrTarget;
  if (kind === "agent" && flags.keepLive)
    throw usage("--keep-live applies only to packages");
  const client = builder(flags);
  const { live, releases } = await refused(client.listReleases({ kind, name }));
  const selector =
    kind === "package" && !/^\d+$/.test(target)
      ? ({ kind, version: target } as const)
      : { kind, number: numberOf(target) };
  // Older hosts ignore keep_live on numeric requests. Sending only a
  // version makes those hosts reject the request without moving live.
  let input: PromoteReleaseInput = { ...selector, name, expectedLive: live };
  if (flags.keepLive) {
    const row = releases.find((release) => release.number === selector.number);
    const version =
      selector.version ?? (row && "version" in row ? row.version : undefined);
    if (!version)
      throw usage("--keep-live requires a versioned package release");
    input = {
      kind: "package",
      name,
      version,
      keepLive: true,
      expectedLive: live,
    };
  }
  const result = await refused(client.promoteRelease(input));
  const row = releases.find(
    (release) => release.number === (result.line ?? result.live),
  );
  const built = row && "size" in row ? row : undefined;
  if (flags.json)
    return json({
      ...result,
      built_with: built?.built_with,
      engine: built?.engine,
    });
  const label =
    result.line === undefined
      ? `live ${result.live} (was ${live ?? "-"})`
      : `promoted release ${result.line} · live ${result.live ?? "-"}`;
  out(
    `${kind} ${result.id}${result.version ? ` ${result.version}` : ""}  ${label}`,
  );
  if (built?.version) out(buildDescription(built));
}

export async function setListing(
  flags: BuilderFlags,
  name: string,
  listed: boolean,
): Promise<void> {
  const result = await refused(builder(flags).setListing({ name, listed }));
  if (flags.json) return json(result);
  out(`${result.package} is ${result.listing}`);
}

/** `aomi build releases <package|agent> <name>`: newest first. */
export async function releases(
  flags: BuilderFlags,
  kind: string,
  name: string,
): Promise<void> {
  const list = await refused(
    builder(flags).listReleases({
      kind: kindOf(kind),
      name: commandReleaseName(name),
    }),
  );
  if (flags.json) return json(list);
  for (const release of list.releases) {
    if ("size" in release)
      out(
        `${packageVersion(release, release.number)} · ${buildDescription(release)}`,
      );
    out(
      `${String(release.number).padStart(4)}  ${release.digest}  ${release.created_at}${release.number === list.live ? "  live" : ""}`,
    );
  }
}

/**
 * `aomi build codes create <package> [--agent <publisher/name>]`: a new activation
 * code for a private package. People add the package with it in the Library;
 * with `--agent`, that agent gets the package at once. The code is printed
 * once and never again.
 */
export async function createCode(
  flags: BuilderFlags & { agent?: string },
  name: string,
): Promise<void> {
  const issued = await refused(
    builder(flags).issueCode({ name, agent: flags.agent }),
  );
  if (flags.json) return json(issued);
  out(issued.code);
  out(
    `code ${issued.id}  ${issued.package}  for ${issued.agent ?? "people with the code"}  (not shown again)`,
  );
}

/** `aomi build codes list <package>`: newest first, with how many hold each. */
export async function listCodes(
  flags: BuilderFlags,
  name: string,
): Promise<void> {
  const list = await refused(builder(flags).listCodes({ name }));
  if (flags.json) return json(list);
  for (const code of list.codes) {
    const holding = code.grants.filter((grant) => !grant.revoked_at).length;
    out(
      `${String(code.id).padStart(4)}  ${code.created_at}  ${code.agent ?? "people"}  ${holding} holding  ${code.revoked_at ? "revoked" : "active"}`,
    );
  }
}

/** `aomi build codes revoke <package> <id>`: nobody can redeem it again, and everyone who did loses the package. */
export async function revokeCode(
  flags: BuilderFlags,
  name: string,
  id: string,
): Promise<void> {
  const code = numberOf(id);
  const result = await refused(builder(flags).revokeCode({ name, code }));
  if (flags.json) return json(result);
  out(`code ${code} revoked`);
}

/** Secret writes return only slot and status. Resolve the display id before writing. */
async function secretPackageId(client: ManagerClient, name: string) {
  if (name.includes("/")) return name;
  const { publisher } = await refused(client.getPublisher());
  return `${publisher}/${name}`;
}

export async function setSecret(
  flags: BuilderFlags,
  name: string,
  slot: string,
) {
  const client = builder(flags);
  const value = await readSecret(`Value for ${slot}: `);
  const id = await secretPackageId(client, name);
  const { status } = await refused(
    client.setPackageSecret({ name, slot, value }),
  );
  if (flags.json) json({ package: id, slot, status });
  else out(`${id} ${slot}: set`);
}

export async function clearSecret(
  flags: BuilderFlags,
  name: string,
  slot: string,
) {
  const client = builder(flags);
  const id = await secretPackageId(client, name);
  const { status } = await refused(client.clearPackageSecret({ name, slot }));
  if (flags.json) json({ package: id, slot, status });
  else out(`${id} ${slot}: cleared`);
}

export async function listSecrets(flags: BuilderFlags, name: string) {
  const { slots } = await refused(builder(flags).getPackage({ name }));
  if (flags.json) return slots.forEach((slot) => json(slot));
  if (!slots.length) return out("No secret slots in the live release");
  for (const row of table([
    ["NAME", "OWNER", "REQUIRED", "STATUS"],
    ...slots.map((slot) => [
      slot.name,
      slot.owner,
      slot.required ? "yes" : "no",
      slot.owner === "person" ? "each person adds their own" : slot.status,
    ]),
  ]))
    out(row);
}

export async function whoami(flags: BuilderFlags) {
  const client = builder(flags);
  const { publisher, capabilities, packages, agents } = await refused(
    client.getPublisher(),
  );
  const rows = [];
  for (const {
    id,
    live_release,
    live_version,
    verified,
    listed,
    active,
  } of packages) {
    const row = { id, live_release, live_version, verified, listed, active };
    // Identity carries the version. Read provenance only for version-aware
    // hosts and only pair it with the release it actually describes.
    const live =
      live_version && live_release != null
        ? (
            await refused(
              client.getPackage({ name: id.slice(id.indexOf("/") + 1) }),
            )
          ).live
        : null;
    rows.push({
      ...row,
      ...(live && live.release === live_release && live.version === live_version
        ? { built_with: live.built_with, engine: live.engine }
        : {}),
    });
  }
  if (flags.json)
    return json({
      publisher,
      capabilities,
      packages: rows,
      agents: agents.map(({ id, live_release, status }) => ({
        id,
        live_release: live_release ?? null,
        status,
      })),
    });
  const describe = ({
    id,
    live_release,
    live_version,
  }: {
    id: string;
    live_release?: number | null;
    live_version?: string | null;
  }) => {
    if (live_release === undefined) return id + " (live release unavailable)";
    if (live_release === null) return id + " (no live release)";
    return `${id} (live ${live_release}${live_version ? `, ${live_version}` : ""})`;
  };
  out(`publisher  ${publisher}`);
  out(`key        ${capabilities.join(" ") || "-"}`);
  out(
    `packages   ${rows.map((row) => (row.built_with === undefined ? describe(row) : `${describe(row)} · ${buildDescription(row)}`)).join(", ") || "-"}`,
  );
  out(`agents     ${agents.map(describe).join(", ") || "-"}`);
}
