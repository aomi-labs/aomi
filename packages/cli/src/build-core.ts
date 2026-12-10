import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import type { AomiBuiltWith } from "@aomi-labs/client";
import { CliError } from "./context";

/** The check command nests this under release. Fixture reports carry it at the top level. */
export type CoreRelease = {
  package: string;
  version?: string;
  engine?: string;
  manifest?: { package?: { chains?: string[] } };
  envelope?: { contracts?: { chains?: string[] } };
  provenance?: AomiBuiltWith;
};

/** The platforms an `aomi-build-core` package ships for. */
const TARGETS = ["linux-x64", "darwin-arm64"];

/**
 * `aomi-build-core`: `AOMI_BUILD_CORE`, else the binary that the platform's
 * optional dependency installed with the CLI (D13).
 */
function binary(): string {
  const path = process.env.AOMI_BUILD_CORE;
  if (path) return path;
  const target = `${process.platform}-${process.arch}`;
  if (!TARGETS.includes(target))
    throw new CliError(
      `aomi build runs on ${TARGETS.join(" and ")}, not ${target}: set AOMI_BUILD_CORE to an aomi-build-core built for this machine`,
    );
  const name = `@aomi-labs/build-core-${target}`;
  try {
    return createRequire(import.meta.url).resolve(
      `${name}/bin/aomi-build-core`,
    );
  } catch {
    throw new CliError(
      `aomi-build-core is missing: reinstall the CLI with optional dependencies (${name}), or set AOMI_BUILD_CORE`,
    );
  }
}

export type CoreRefusal = { error: { code: string; message: string } };

/** The first `aomi-build-core` (npm 2.0.1, before package versions) reads
 * `[package] world` and refuses a manifest with `version`/`engine` so. */
const BEFORE_VERSIONS = "missing field `world`";

/** Read the core's JSON even on exit 1, which can carry fixture results. */
export function coreReply<T extends object>(args: string[]): T | CoreRefusal {
  const { status, signal, stdout, error } = spawnSync(binary(), args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (stdout?.includes(BEFORE_VERSIONS))
    throw new CliError(
      `This manifest needs aomi-build-core 2.0.2 or later (package versions and engine): ${process.env.AOMI_BUILD_CORE ? "AOMI_BUILD_CORE points at an older one" : "update the CLI"}`,
    );
  if (!error && status === 0) return JSON.parse(stdout) as T;
  if (!error && status === 1 && stdout.startsWith("{")) {
    const reply = JSON.parse(stdout);
    if (reply.error) return reply as CoreRefusal;
  }
  throw new CliError(
    `aomi-build-core ${args[0]}: ${error?.message ?? signal ?? `exit ${status}`}`,
  );
}

/** Run a core command and surface refusals as CLI errors. */
export function core<T extends object>(args: string[]): T {
  const reply = coreReply<T>(args);
  if ("error" in reply)
    throw new CliError(`${reply.error.code}: ${reply.error.message}`);
  return reply;
}
