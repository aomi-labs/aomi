import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { CliError, messageOf } from "./context";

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

/**
 * Runs one command of the Rust binary that knows what a package is, and
 * returns its JSON answer. A refusal throws as `code: message`.
 */
export function core<T>(args: string[]): T {
  const executable = binary();
  let stdout: string;
  try {
    stdout = execFileSync(executable, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    });
  } catch (error) {
    const answer = (error as { stdout?: string }).stdout;
    const refusal = answer?.startsWith("{")
      ? (JSON.parse(answer) as { error?: { code: string; message: string } })
          .error
      : undefined;
    if (refusal) throw new CliError(`${refusal.code}: ${refusal.message}`);
    throw new CliError(`aomi-build-core ${args[0]}: ${messageOf(error)}`);
  }
  return JSON.parse(stdout) as T;
}
