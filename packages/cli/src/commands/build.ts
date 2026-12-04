import { execFileSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  existsSync,
  fchmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { packageChainLabel } from "@aomi-labs/client";
import { buildDescription } from "@aomi-labs/internal/release-format";
import { parse as parseToml } from "smol-toml";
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
  packages: { path: string; package?: string; error?: string }[];
  agents: { name: string; voice: string | null }[];
};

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

/** Where `[onchain]` token entries are checked: `--tokens <folder or
 * bundle>`, else the registry the Build API serves (`--build-url`). */
export type TokenFlags = { tokens?: string; buildUrl?: string; keyFile?: string };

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

type Packed = { digest: string; coverage?: string };

/** The Build edge: `--build-url`, else `AOMI_BUILD_URL`, else aomi.build. */
export const buildOrigin = (flags: { buildUrl?: string }) =>
  (
    flags.buildUrl ??
    process.env.AOMI_BUILD_URL ??
    "https://aomi.build"
  ).replace(/\/+$/, "");

/** The Build API route serving the live `aomi/tokens` release as a
 * bundle (a tar), the form `aomi-build-core --tokens` reads. A builder read:
 * it takes the builder key. */
const TOKENS_ROUTE = "/api/build/tokens";

/** Why the route gave no bundle, in the CLI's words. */
async function noBundle(response: Response): Promise<string> {
  const status = `HTTP ${response.status}`;
  if (response.status === 401 || response.status === 403)
    return `${status}; set AOMI_BUILDER_KEY or --key-file`;
  const body = (await response.json().catch(() => null)) as {
    code?: unknown;
  } | null;
  return body?.code === "no_token_registry"
    ? `${status}: no verified aomi/tokens release is live`
    : status;
}

/** The opening of the core's refusal of a package with token entries and
 * no registry (`token_registry` in build-core's `main.rs`). */
const NO_REGISTRY =
  "[onchain] token entries are checked against the aomi/tokens registry, and none was given";

/** That refusal, and only it: any other error naming `--tokens` (a fixture
 * case, a path) is the core's answer and fetches nothing. */
const needsTokens = (reply: object): reply is CoreRefusal =>
  "error" in reply &&
  (reply as CoreRefusal).error.code === "manifest_invalid" &&
  (reply as CoreRefusal).error.message.startsWith(NO_REGISTRY);

/**
 * The token registry for one CLI run: `--tokens` as given, else fetched from
 * the Build API the first time the core asks for it and kept for the run.
 * The CLI never reads a manifest to decide: the core does (token entries may
 * sit in a file `aomi.toml` includes, or inside a bundle).
 */
export class TokenRegistry {
  private fetched?: Promise<string>;
  private dir?: string;

  constructor(private readonly flags: TokenFlags) {}

  /** Run a core command, with `--tokens` when given or when it asks. */
  async reply<T extends object>(args: string[]): Promise<T | CoreRefusal> {
    if (this.flags.tokens)
      return coreReply<T>([...args, "--tokens", await this.path()]);
    const reply = coreReply<T>(args);
    if (!needsTokens(reply)) return reply;
    return coreReply<T>([...args, "--tokens", await this.path()]);
  }

  /** The registry bundle or folder, fetched at most once. */
  path(): Promise<string> {
    if (this.flags.tokens) return Promise.resolve(resolve(this.flags.tokens));
    return (this.fetched ??= this.download());
  }

  private async download(): Promise<string> {
    const url = `${buildOrigin(this.flags)}${TOKENS_ROUTE}`;
    const failed = (why: string) =>
      new CliError(
        `Could not fetch the aomi/tokens registry from ${url} (${why}); pass --tokens <aomi/tokens folder or bundle>`,
      );
    const key = builderKeyOf(this.flags);
    let response: Response;
    try {
      // Never follows a redirect: the key goes only where it was sent.
      response = await fetch(url, {
        redirect: "error",
        headers: {
          accept: "application/x-tar",
          ...(key && { authorization: `Bearer ${key}` }),
        },
      });
    } catch (error) {
      throw failed(messageOf(error));
    }
    if (!response.ok) throw failed(await noBundle(response));
    // A page or JSON at this path (an edge without the route) is no bundle.
    const type = response.headers.get("content-type")?.split(";")[0]?.trim();
    if (type !== "application/x-tar")
      throw failed(`expected a tar bundle, got ${type || "no content type"}`);
    this.dir = mkdtempSync(join(tmpdir(), "aomi-tokens-"));
    const file = join(this.dir, "tokens.tar");
    writeFileSync(file, new Uint8Array(await response.arrayBuffer()));
    return file;
  }

  /** Remove a fetched registry. */
  close() {
    if (this.dir) rmSync(this.dir, { recursive: true, force: true });
  }
}

/** Run `step` with a token registry for this run, then clean it up. */
async function withTokens<T>(
  flags: TokenFlags,
  step: (tokens: TokenRegistry) => Promise<T>,
): Promise<T> {
  const tokens = new TokenRegistry(flags);
  try {
    return await step(tokens);
  } finally {
    tokens.close();
  }
}

/** The core's one-line title coverage (`all titled` / `no title: …`). */
function printCoverage(reply: { coverage?: unknown }) {
  if (typeof reply.coverage === "string" && reply.coverage)
    out(`Titles  ${reply.coverage}`);
}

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
          `${name} is not a package of ${root}/aomi.toml`,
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

type PackageEntry = { dir: string; name: string };

function component({ dir, name }: PackageEntry, flags: BuildFlags) {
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
  // `onchain!()` compiles `generated/descriptor.json`: refresh it from
  // `aomi.toml` first, so the build never targets old contracts.
  const manifest = parseToml(readFileSync(join(dir, "aomi.toml"), "utf8"), {
    integersAsBigInt: true,
  });
  if (
    Object.keys(manifest.onchain ?? {}).length ||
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
export async function bundle(
  entry: PackageEntry,
  flags: BuildFlags,
  out: string,
  tokens: TokenRegistry,
  at: (phase: Phase) => void = () => {},
): Promise<Packed> {
  at("build");
  const built = component(entry, flags);
  // Pack and check in a fresh private directory beside `out`'s target, then
  // rename: a failed run never replaces the last bundle that passed, and
  // staging never touches an existing path. The replacement keeps an
  // existing tar's mode and a symlinked `out` keeps pointing at it.
  const target = destination(out);
  const stage = mkdtempSync(join(dirname(target), ".aomi-pack-"));
  const partial = join(stage, "bundle.tar");
  try {
    at("pack");
    const mode = staged(partial, target);
    const packed = core<Packed>([
      "pack",
      entry.dir,
      ...(built ? ["--wasm", built] : []),
      "--out",
      partial,
    ]);
    if (mode !== undefined) chmodSync(partial, mode);
    at("check");
    const { coverage } = refusedBy(
      await tokens.reply<{ coverage?: string }>(["check", partial]),
    );
    renameSync(partial, target);
    return { ...packed, coverage };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

/**
 * The file `out` names, through any symlink chain; a dangling or cyclic
 * chain is refused before anything is written.
 */
function destination(out: string): string {
  try {
    return realpathSync(out);
  } catch (error) {
    if (!lstatSync(out, { throwIfNoEntry: false })?.isSymbolicLink())
      return out;
    throw new CliError(
      `${out} is a dangling or cyclic symlink (${messageOf(error)}); point it at a file or remove it`,
    );
  }
}

/**
 * Creates `partial` owner-writable with `target`'s other permission bits when
 * `target` exists, so the core's in-place write never widens them, and
 * returns `target`'s mode to restore; a new tar gets the core's own (umask)
 * mode, as before.
 */
function staged(partial: string, target: string): number | undefined {
  let mode: number;
  try {
    mode = statSync(target).mode & 0o7777;
  } catch {
    return undefined;
  }
  const fd = openSync(partial, "wx", mode | 0o200);
  try {
    fchmodSync(fd, mode | 0o200);
  } finally {
    closeSync(fd);
  }
  return mode;
}

/** A core reply, its refusal as a CLI error. */
function refusedBy<T extends object>(reply: T | CoreRefusal): T {
  if ("error" in reply)
    throw new CliError(`${reply.error.code}: ${reply.error.message}`);
  return reply;
}

type Each = BuildFlags & { root?: string; package?: string[]; json?: boolean };

/**
 * Runs `step` on each selected package of the root, reports each as it
 * finishes, and fails after the rest with every failure.
 */
async function each(
  flags: Each,
  step: (entry: PackageEntry) => void | Promise<void>,
) {
  const root = resolve(flags.root ?? ".");
  const listed = packagesOf(root, core<Project>(["manifest", root]));
  const failed = flags.package?.length
    ? []
    : listed.flatMap(({ path, failure }) =>
        failure ? [`${path}: ${failure}`] : [],
      );
  for (const entry of selected(root, listed, flags.package)) {
    const name = entry.name!;
    try {
      await step({ dir: entry.dir, name });
    } catch (error) {
      failed.push(`${name}: ${messageOf(error)}`);
    }
  }
  if (failed.length) throw new CliError(failed.join("\n"));
}

/** `aomi build pack`: each package's bundle in `--out`, checked. */
export async function pack(
  flags: Each & TokenFlags & { out?: string },
): Promise<void> {
  const dir = resolve(flags.out ?? ".");
  mkdirSync(dir, { recursive: true });
  await withTokens(flags, (tokens) =>
    each(flags, async (entry) => {
      const path = join(dir, `${entry.name}.tar`);
      const { digest, coverage } = await bundle(entry, flags, path, tokens);
      if (flags.json)
        json({ package: entry.name, out: path, digest, coverage });
      else {
        out([entry.name, path, digest].join("  "));
        printCoverage({ coverage });
      }
    }),
  );
}

function printVersion(release: CoreRelease) {
  if (release.version)
    out(
      `${release.version} · ${buildDescription({ built_with: release.provenance, engine: release.engine })}`,
    );
}

type Checked = { release: CoreRelease; coverage?: string };

/**
 * `aomi build check`: a folder or bundle with `[onchain]` token entries is
 * checked against the registry (`--tokens`, else the Build API's, fetched
 * when the core asks for it).
 */
export async function check(
  flags: TokenFlags & { json?: boolean; wasm?: string },
  path = ".",
) {
  const target = resolve(path);
  const args = [
    "check",
    target,
    ...(flags.wasm ? ["--wasm", resolve(flags.wasm)] : []),
  ];
  await withTokens(flags, async (tokens) => {
    const reply = await tokens.reply<Checked>(args);
    if (flags.json) json(reply);
    if ("error" in reply)
      throw new CliError(`${reply.error.code}: ${reply.error.message}`);
    if (!flags.json) {
      out(reply.release.package);
      printVersion(reply.release);
      const chains =
        reply.release.manifest?.package?.chains ??
        reply.release.envelope?.onchain?.chains;
      if (chains?.length)
        out(`Chains  ${chains.map(packageChainLabel).join(", ")}`);
      printCoverage(reply);
    }
  });
}

type FixtureReport = CoreRelease & {
  digest: string;
  coverage?: string;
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
  printCoverage(report);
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
 * The core's `test` checks the release as `check` does, so a package with
 * token entries gets the run's registry too.
 */
export async function test(
  flags: Each & TokenFlags & { case?: string[] },
): Promise<void> {
  await withTokens(flags, (tokens) =>
    each(flags, async (entry) => {
      const built = component(entry, flags);
      const reply = await tokens.reply<FixtureReport>([
        "test",
        entry.dir,
        ...(built ? ["--wasm", built] : []),
        ...(flags.case ?? []).flatMap((stem) => ["--case", stem]),
      ]);
      if (flags.json) json(reply);
      else if ("cases" in reply) printFixtures(reply);
      if (reply.error)
        throw new CliError(`${reply.error.code}: ${reply.error.message}`);
    }),
  );
}

type Finding = { level: string; subject: string; message: string };

/** Run project-wide checks, or check only the named package folders. */
export async function doctor(flags: Each): Promise<void> {
  const root = resolve(flags.root ?? ".");
  const dirs = flags.package?.length
    ? selected(
        root,
        packagesOf(root, core<Project>(["manifest", root])),
        flags.package,
      ).map((entry) => entry.dir)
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
    if (existsSync(join(dir, "aomi.toml"))) {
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
      throw usage("No project aomi.toml; pass --root");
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

/** `aomi build gen`: `generated/` from the package's `[onchain]` sections. */
export async function gen(flags: PackageFlags): Promise<void> {
  show(flags, core(["gen", packageFolder(flags)]));
}

type OnchainFlags = ConnectFlags &
  PackageFlags & {
    file?: string;
    address?: string[];
  };

/**
 * `aomi build onchain add <label> [address]`: the ABI or IDL from
 * Aomi's registry (`--chain` for an EVM address, optional for a Solana
 * program), or `--file`, written into the package with an
 * `[onchain.<label>]` stub.
 */
export async function addOnchain(
  { chain, ...flags }: OnchainFlags,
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
    "onchain",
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
  const { result } = await aomi.pipeline.invoke<{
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
