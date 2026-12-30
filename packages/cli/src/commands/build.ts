import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { Aomi, isAomiError, packageChainLabel } from "@aomi-labs/client";
import { buildDescription } from "@aomi-labs/internal/release-format";
import {
  core,
  coreReply,
  type CoreRefusal,
  type CoreRelease,
} from "../build-core";
import {
  CliError,
  baseUrlOf,
  headerSecret,
  json,
  libraryChain,
  messageOf,
  out,
  usage,
  type ConnectFlags,
} from "../context";

/** A project root as `aomi-build-core manifest` reads it. */
export type Project = {
  publisher: string;
  packages: {
    path: string;
    package?: string;
    error?: string;
  }[];
  agents: { name: string; voice: string | null }[];
};

export function readProject(root: string): Project {
  const manifest = core<Project | { package: string }>(["manifest", root]);
  if (!("packages" in manifest))
    throw usage(
      `Pass --root with a project folder. ${root}/aomi.yaml describes a single package.`,
    );
  return manifest;
}

/** List the root's package folders for dependency fetching, or the full project as JSON. */
export async function manifest(flags: { root?: string; json?: boolean }) {
  const project = readProject(resolve(flags.root ?? "."));
  if (flags.json) return json(project);
  for (const entry of project.packages) out(entry.path);
}

/** One listed package: its folder and name, or why it has none. */
type Listed = {
  path: string;
  dir: string;
  name?: string;
  failure?: string;
};

/** Where building a package stopped. */
export type Phase =
  | "manifest"
  | "build"
  | "pack"
  | "check"
  | "upload"
  | "promote"
  | "listing";

/** How packages are built: `--no-build` and `--wasm <name>=<path>`. */
export type BuildFlags = { build?: boolean; wasm?: string[] };

/** `--key-file`, else `AOMI_BUILDER_KEY`: a builder API key, never printed.
 * One header-safe token, or a fixed refusal: a bad header value would put
 * the key in the transport's error. */
export const builderKeyOf = (flags: { keyFile?: string }): string | undefined =>
  headerSecret(
    flags.keyFile
      ? readFileSync(flags.keyFile, "utf8")
      : process.env.AOMI_BUILDER_KEY,
    "The builder key",
  );

type Packed = { digest: string };

/** The Build edge: `--build-url`, else `AOMI_BUILD_URL`, else aomi.build. */
export const buildOrigin = (flags: { buildUrl?: string }) =>
  (
    flags.buildUrl ??
    process.env.AOMI_BUILD_URL ??
    "https://aomi.build"
  ).replace(/\/+$/, "");

/** The root's packages, each with its folder and name. */
export function packagesOf(root: string, project: Project): Listed[] {
  return project.packages.map(({ path, package: name, error }) => ({
    path,
    dir: join(root, path),
    name,
    failure: error,
  }));
}

/** `--package` names, each of which the root must list. */
export function selected(root: string, listed: Listed[], names: string[] = []) {
  for (const name of names)
    if (!listed.some((entry) => entry.name === name))
      throw usage(
        [
          `${name} is not a package of ${root}/aomi.yaml`,
          ...listed.flatMap(({ path, failure }) =>
            failure ? [`${path}: ${failure}`] : [],
          ),
        ].join("\n"),
      );
  return listed.filter(
    ({ name }) => name && (!names.length || names.includes(name)),
  );
}

type PackageEntry = { dir: string; name: string };

function buildArgs({ dir, name }: PackageEntry, flags: BuildFlags) {
  const args = ["build", "--dir", dir];
  if (flags.build === false) args.push("--no-build");
  let wasm: string | undefined;
  for (const entry of flags.wasm ?? []) {
    const sign = entry.indexOf("=");
    if (sign <= 0 || sign === entry.length - 1)
      throw usage(`--wasm takes <name>=<path>, not ${entry}`);
    if (entry.slice(0, sign) === name) wasm = resolve(entry.slice(sign + 1));
  }
  if (wasm) args.push("--wasm", wasm);
  return args;
}

function buildFailure({ code, message }: CoreRefusal["error"]) {
  return code === "usage"
    ? usage(message)
    : new CliError(`${code}: ${message}`);
}

/** Publish only the artifact that passed the core's complete fixture suite. */
export function bundle(
  entry: PackageEntry,
  flags: BuildFlags,
  out: string,
  mode: "pack" | "publish",
  at: (phase: Phase) => void = () => {},
): Packed {
  at("build");
  const args = buildArgs(entry, flags);
  if (mode === "pack") args.push("--pack-only");
  const reply = coreReply<Packed>([...args, "--out", out]);
  if ("error" in reply) {
    if (reply.error.phase) at(reply.error.phase);
    throw buildFailure(reply.error);
  }
  return reply;
}

type Each = BuildFlags & { root?: string; package?: string[]; json?: boolean };

/**
 * Runs `step` on each selected package of the root, reports each as it
 * finishes, and fails after the rest with every failure.
 */
function each(flags: Each, step: (entry: PackageEntry) => void) {
  const root = resolve(flags.root ?? ".");
  const listed = packagesOf(root, readProject(root));
  const failed = flags.package?.length
    ? []
    : listed.flatMap(({ path, failure }) =>
        failure ? [`${path}: ${failure}`] : [],
      );
  for (const entry of selected(root, listed, flags.package)) {
    const name = entry.name!;
    try {
      step({ dir: entry.dir, name });
    } catch (error) {
      failed.push(`${name}: ${messageOf(error)}`);
    }
  }
  if (failed.length) throw new CliError(failed.join("\n"));
}

/** `aomi build pack`: each package's bundle in `--out`, checked. */
export async function pack(flags: Each & { out?: string }): Promise<void> {
  const dir = resolve(flags.out ?? ".");
  mkdirSync(dir, { recursive: true });
  each(flags, (entry) => {
    const path = join(dir, `${entry.name}.tar`);
    const { digest } = bundle(entry, flags, path, "pack");
    if (flags.json) json({ package: entry.name, out: path, digest });
    else out([entry.name, path, digest].join("  "));
  });
}

function printVersion(release: CoreRelease) {
  if (release.version)
    out(
      `${release.version} · ${buildDescription({ built_with: release.provenance, engine: release.engine })}`,
    );
}

/** Validate a package folder or bundle and show the checked release. */
export async function check(
  flags: { json?: boolean; wasm?: string },
  path = ".",
) {
  const target = resolve(path);
  const args = [
    "check",
    target,
    ...(flags.wasm ? ["--wasm", resolve(flags.wasm)] : []),
  ];
  const reply = coreReply<{ release: CoreRelease }>(args);
  if (flags.json) json(reply);
  if ("error" in reply)
    throw new CliError(`${reply.error.code}: ${reply.error.message}`);
  if (!flags.json) {
    out(reply.release.package);
    printVersion(reply.release);
    const chains =
      reply.release.manifest?.package?.chains ??
      reply.release.envelope?.contracts?.chains;
    if (chains?.length)
      out(`Chains  ${chains.map(packageChainLabel).join(", ")}`);
  }
}

type FixtureReport = CoreRelease & {
  digest: string;
  passed: number;
  failed: number;
  cases: {
    case: string;
    result: "pass" | "fail";
    message?: string;
    legs?: {
      tx: number;
      stage: string;
      result: "pass" | "fail" | "host";
      rule?: string;
      notes?: string[];
    }[];
  }[];
  host_checks: { publish: string[]; stage: string[] };
  error?: CoreRefusal["error"];
};

function printFixtures(report: FixtureReport) {
  out(`${report.package}  ${report.passed} passed, ${report.failed} failed`);
  printVersion(report);
  const counts = { pass: 0, fail: 0, host: 0 };
  for (const fixture of report.cases) {
    out(
      [fixture.result, fixture.case, fixture.message]
        .filter(Boolean)
        .join("  "),
    );
    for (const leg of fixture.legs ?? []) {
      counts[leg.result]++;
      out(
        [
          `  tx ${leg.tx}`,
          leg.stage,
          leg.result,
          leg.rule,
          ...(leg.notes ?? []),
        ]
          .filter(Boolean)
          .join("  "),
      );
    }
  }
  out(`legs  ${counts.pass} pass, ${counts.fail} fail, ${counts.host} host`);
  out("checked only at publish");
  for (const check of report.host_checks.publish) out(`  ${check}`);
  out("checked only when staged");
  for (const check of report.host_checks.stage) out(`  ${check}`);
}

/**
 * Run the selected packages' fixture cases on their compiled components.
 */
export async function test(flags: Each & { case?: string[] }): Promise<void> {
  each(flags, (entry) => {
    const reply = coreReply<FixtureReport>([
      ...buildArgs(entry, flags),
      "--test-only",
      ...(flags.case ?? []).flatMap((stem) => ["--case", stem]),
    ]);
    if (flags.json) json(reply);
    else if ("cases" in reply) printFixtures(reply);
    if (reply.error) throw buildFailure(reply.error);
  });
}

/**
 * `aomi build record <case> --tool <name>`: runs one tool call against live
 * HTTP and RPC, and writes the case `test` replays.
 */
export async function record(
  flags: PackageFlags & {
    tool: string;
    args?: string;
    rpc?: string[];
    secret?: string[];
    evmWallet?: string;
    svmWallet?: string;
  },
  name: string,
): Promise<void> {
  const answer = core<{
    file: string;
    exchanges: number;
    chain_reads: number;
  }>([
    "record",
    packageFolder(flags),
    name,
    "--tool",
    flags.tool,
    ...(flags.args ? ["--args", flags.args] : []),
    ...(flags.evmWallet ? ["--evm-wallet", flags.evmWallet] : []),
    ...(flags.svmWallet ? ["--svm-wallet", flags.svmWallet] : []),
    ...(flags.rpc ?? []).flatMap((value) => ["--rpc", value]),
    ...(flags.secret ?? []).flatMap((value) => ["--secret", value]),
  ]);
  if (flags.json) return json(answer);
  out(answer.file);
  out(
    `HTTP replies: ${answer.exchanges}, chain reads: ${answer.chain_reads}. Read the file before you commit it.`,
  );
}

type Finding = { level: string; subject: string; message: string };

/** Run project-wide checks, or check only the named package folders. */
export async function doctor(flags: Each): Promise<void> {
  const root = resolve(flags.root ?? ".");
  const dirs = flags.package?.length
    ? selected(root, packagesOf(root, readProject(root)), flags.package).map(
        (entry) => entry.dir,
      )
    : [root];
  let ok = true;
  for (const dir of dirs) {
    const report = core<{ ok: boolean; findings: Finding[] }>(["doctor", dir]);
    if (flags.json) json(report);
    else if (!report.findings.length && report.ok) out("ok");
    else
      for (const { level, subject, message } of report.findings)
        out([level, subject, message].join("  "));
    if (!report.ok) ok = false;
  }
  if (!ok) throw new CliError("doctor found errors");
}

type PackageFlags = { root?: string; package?: string; json?: boolean };

function packageFolder(flags: PackageFlags): string {
  const cwd = process.cwd();
  let dir = resolve(flags.root ?? cwd);
  while (true) {
    if (existsSync(join(dir, "aomi.yaml"))) {
      const manifest = core<Project | { package: string }>(["manifest", dir]);
      if ("packages" in manifest) {
        const listed = packagesOf(dir, manifest);
        if (flags.package)
          return selected(dir, listed, [flags.package])[0]!.dir;
        const current = listed
          .filter(
            (entry) => cwd === entry.dir || cwd.startsWith(entry.dir + sep),
          )
          .sort((left, right) => right.dir.length - left.dir.length)[0];
        if (!current)
          throw usage(
            "The current folder is outside the project's packages; pass --package",
          );
        return current.dir;
      }
      if (!flags.root && !flags.package) return dir;
    }
    if (flags.root || dirname(dir) === dir)
      throw usage("No project aomi.yaml; pass --root");
    dir = dirname(dir);
  }
}

/** Prints the core's answer: JSON, or each value on one line. */
function show(flags: { json?: boolean }, answer: Record<string, unknown>) {
  if (flags.json) return json(answer);
  const text = (value: unknown): string =>
    value && typeof value === "object"
      ? Object.values(value).map(text).join("  ")
      : String(value);
  out(text(answer));
}

/** `aomi build init [dir] --publisher <slug>`: a project and its first package. */
export async function init(
  flags: { publisher: string; name?: string; json?: boolean },
  dir = ".",
): Promise<void> {
  const name = flags.name ? ["--name", flags.name] : [];
  show(
    flags,
    core(["init", resolve(dir), "--publisher", flags.publisher, ...name]),
  );
}

/**
 * `aomi build guide`: the guide an AI agent follows to build a package, as it
 * shipped with this CLI, so its commands and fields always match.
 */
export async function guide(): Promise<void> {
  // The package's `skills/`, from the bundled bin or from source.
  const file = ["../", "../../"]
    .map((up) => new URL(`${up}skills/aomi-build/SKILL.md`, import.meta.url))
    .find((url) => existsSync(url));
  if (!file)
    throw new CliError("This install has no build guide. Reinstall the CLI.");
  out(readFileSync(file, "utf8").trimEnd());
}

/** `aomi build new package|agent <name>`. */
export function create(kind: "package" | "agent") {
  return async (flags: { root?: string; json?: boolean }, name: string) =>
    show(
      flags,
      core(["new", kind, name, "--root", resolve(flags.root ?? ".")]),
    );
}

/** `aomi build tool add <name>`: a tool stub in the package's `src/lib.rs`. */
export async function addTool(
  flags: PackageFlags,
  name: string,
): Promise<void> {
  show(flags, core(["tool", "add", name, "--package", packageFolder(flags)]));
}

/** `aomi build gen`: `generated/` from the package's `contracts`. */
export async function gen(flags: PackageFlags): Promise<void> {
  const answer = core(["gen", packageFolder(flags)]);
  if (flags.json) return json(answer);
  const { files = [], untyped = [] } = answer as Record<string, string[]>;
  for (const file of files) out(file);
  for (const note of untyped) out(`note: ${note}`);
}

type ContractFlags = ConnectFlags &
  PackageFlags & {
    file?: string;
    address?: string[];
  };

/**
 * `aomi build contracts add <label> [address]`: the ABI or IDL from
 * Aomi's registry (`--chain` for an EVM address, optional for a Solana
 * program), or `--file`, written into the package with an
 * `contracts.<label>` stub.
 */
export async function addContract(
  { chain, ...flags }: ContractFlags,
  label: string,
  address?: string,
): Promise<void> {
  if (!flags.file === !address)
    throw usage("Pass an address to look up, or --file");
  const evm = address?.startsWith("0x");
  if (flags.file && chain !== undefined)
    throw usage(
      "--chain selects a registry lookup; use --address chain=address with --file",
    );
  if (evm && chain === "solana")
    throw usage("An EVM address needs an EVM chain word or numeric id");
  if (address && !evm && typeof chain === "number")
    throw usage("A Solana program id takes --chain solana or no --chain");
  if (evm && chain === undefined)
    throw usage(
      "--chain <chain> names the EVM chain to look the address up on",
    );
  const deployments = (flags.address ?? []).flatMap((a) => ["--address", a]);
  const args = [
    "contracts",
    "add",
    label,
    ...deployments,
    "--package",
    packageFolder(flags),
  ];
  if (flags.file)
    return show(flags, core([...args, "--file", resolve(flags.file)]));
  // Registry metadata is public. Do not initialize a signer for this read.
  const aomi = new Aomi({ baseUrl: baseUrlOf(flags) });
  const network = libraryChain(String(chain ?? "solana"));
  const fallback = `Use --file ${evm ? "abi" : "idl"}.json --address ${network}=${address} instead of the positional address and --chain.`;
  let result: unknown;
  try {
    const lookup = evm
      ? await aomi.call("evm_get_contract", {
          address,
          chain_id: chain,
          mode: "abi",
          auto_resolve_proxy: true,
        })
      : await aomi.call("svm_get_program", {
          program_id: address,
          mode: "idl",
        });
    result = lookup.value;
  } catch (error) {
    const reason = isAomiError(error, "network_error")
      ? "Could not reach the registry"
      : messageOf(error);
    throw new CliError(`Contract lookup failed. ${reason}. ${fallback}`);
  }
  if (
    !result ||
    (typeof result === "object" && "found" in result && result.found === false)
  )
    throw new CliError(`No matching contract in the registry. ${fallback}`);
  const dir = mkdtempSync(join(tmpdir(), "aomi-lookup-"));
  try {
    const lookup = join(dir, "lookup.json");
    writeFileSync(lookup, JSON.stringify(result));
    show(flags, core([...args, "--lookup", lookup]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** `aomi build migrate <dir> [--out <dir>]`: converts a 1.x package or
 * project (`aomi.toml`) to 2.0 (`aomi.yaml`) with `aomi-build-core migrate`. */
export async function migrate(
  flags: { out?: string; json?: boolean },
  dir = ".",
): Promise<void> {
  const out = flags.out ? ["--out", resolve(flags.out)] : [];
  show(flags, core(["migrate", resolve(dir), ...out]));
}
