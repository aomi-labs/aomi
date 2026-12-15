import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { packageChainLabel } from "@aomi-labs/client";
import { buildDescription } from "@aomi-labs/internal/release-format";
import {
  core,
  coreReply,
  type CoreRefusal,
  type CoreRelease,
} from "../build-core";
import {
  CliError,
  connect,
  headerSecret,
  json,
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
    contracts?: boolean;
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
  contracts: boolean;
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
  return project.packages.map(({ path, package: name, contracts, error }) => ({
    path,
    dir: join(root, path),
    name,
    contracts: !!contracts,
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

/** `cargo build` the package's folder for wasm32-wasip2; its one `.wasm`. */
function cargoBuild(dir: string): string {
  const output = execFileSync(
    "cargo",
    [
      "build",
      "--release",
      "--target",
      "wasm32-wasip2",
      "--message-format=json-render-diagnostics",
    ],
    { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  const manifest = resolve(dir, "Cargo.toml");
  const wasm = output
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line))
    .filter(
      (message) =>
        message.reason === "compiler-artifact" &&
        message.manifest_path === manifest,
    )
    .flatMap((message) => message.filenames as string[])
    .find((file) => file.endsWith(".wasm"));
  if (!wasm) throw new CliError(`cargo built no .wasm in ${dir}`);
  return wasm;
}

type PackageEntry = { dir: string; name: string; contracts: boolean };

function component({ dir, name, contracts }: PackageEntry, flags: BuildFlags) {
  const wasm = new Map(
    (flags.wasm ?? []).map((entry) => {
      const sign = entry.indexOf("=");
      if (sign <= 0) throw usage(`--wasm takes <name>=<path>, not ${entry}`);
      return [entry.slice(0, sign), resolve(entry.slice(sign + 1))];
    }),
  );
  const source = existsSync(join(dir, "src"));
  if (source && flags.build === false && !wasm.has(name))
    throw usage(`--no-build needs --wasm ${name}=<path>`);
  // `package!` compiles `generated/descriptor.json`: refresh it from
  // `aomi.yaml` first, so the build never targets old contracts.
  if (
    contracts ||
    (source &&
      !wasm.has(name) &&
      existsSync(join(dir, "generated/descriptor.json")))
  )
    core(["gen", dir]);
  return wasm.get(name) ?? (source ? cargoBuild(dir) : undefined);
}

/**
 * Builds a package with cargo unless it is text-only (no `src/`), then
 * packs and checks it to `out` with `aomi-build-core`, as the Manager does
 * at publish.
 */
export function bundle(
  entry: PackageEntry,
  flags: BuildFlags,
  out: string,
  at: (phase: Phase) => void = () => {},
): Packed {
  at("build");
  const built = component(entry, flags);
  // Pack and check in a fresh directory beside `out`, then rename: a failed
  // run never replaces the last bundle that passed.
  const stage = mkdtempSync(join(dirname(out), ".aomi-pack-"));
  const partial = join(stage, "bundle.tar");
  try {
    at("pack");
    const packed = core<Packed>([
      "pack",
      entry.dir,
      ...(built ? ["--wasm", built] : []),
      "--out",
      partial,
    ]);
    at("check");
    core(["check", partial]);
    renameSync(partial, out);
    return packed;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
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
      step({ dir: entry.dir, name, contracts: entry.contracts });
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
    const { digest } = bundle(entry, flags, path);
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
    const built = component(entry, flags);
    const reply = coreReply<FixtureReport>([
      "test",
      entry.dir,
      ...(built ? ["--wasm", built] : []),
      ...(flags.case ?? []).flatMap((stem) => ["--case", stem]),
    ]);
    if (flags.json) json(reply);
    else if ("cases" in reply) printFixtures(reply);
    if (reply.error)
      throw new CliError(`${reply.error.code}: ${reply.error.message}`);
  });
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
  show(flags, core(["gen", packageFolder(flags)]));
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
  const aomi = await connect({
    ...flags,
    chain: typeof chain === "number" ? chain : undefined,
  });
  const { result } = await aomi.raw.pipeline.agent().invoke<{
    result: unknown;
  }>(
    evm ? "evm_get_contract" : "svm_get_program",
    // Both schemas want every key: the EVM one takes "" for "any", the
    // Solana one null.
    evm
      ? {
          address,
          chain_id: chain,
          mode: "abi",
          auto_resolve_proxy: true,
          function: "",
          symbol: "",
          name: "",
          protocol: "",
          contract_type: "",
          version: "",
        }
      : {
          program_id: address,
          mode: "idl",
          name: null,
          framework: null,
          instruction: null,
        },
  );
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
