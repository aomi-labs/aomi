import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import type { CommandRunner, ResolvedBinaries } from "./types";
import { defaultRunner } from "./binaries";
import { projectRoot, type BuildPlan } from "./plan";

export function openapiCommands(plan: BuildPlan): string[][] {
  const options = [
    ...(plan.shared ? ["--shared"] : []),
    ...(plan.force ? ["--force"] : []),
  ];
  if (plan.source === "existing") {
    return [
      ["gen-client", plan.packageName, ...options],
      ["gen-tool", plan.packageName, "--all", ...options],
    ];
  }
  return [
    [
      "new",
      plan.packageName,
      "--all",
      ...options,
      ...(plan.openApiUrl ? ["--from-url", plan.openApiUrl] : []),
      ...(plan.build ? [] : ["--no-build"]),
    ],
  ];
}

export async function prepareProject(root: string) {
  await mkdir(root, { recursive: true });
  // Keep the downloadable crate's registry dependencies portable. The enclosing
  // workspace resolves them to the SDK that supplied this runner's binaries.
  const workspace = [
    "[workspace]",
    'members = ["packages/*"]',
    'resolver = "2"',
    "",
    "[patch.crates-io]",
    'aomi-sdk = { path = "../sdk" }',
    'aomi-sdk-macros = { path = "../macros" }',
    'aomi-progenitor-client = { path = "../progenitor-client" }',
    "",
  ].join("\n");
  try {
    await writeFile(path.join(root, "Cargo.toml"), workspace, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}

export async function generatePackage(
  plan: BuildPlan,
  binaries: ResolvedBinaries,
  runner: CommandRunner = defaultRunner,
) {
  const root = projectRoot(plan.sdkRoot);
  const results = [];
  for (const args of openapiCommands(plan)) {
    const result = await runner(binaries.openapi, ["--root", root, ...args], {
      cwd: root,
    });
    results.push(result);
    if (result.exitCode !== 0) break;
  }
  return results;
}

export async function validatePackage(
  root: string,
  name: string,
  buildCore: string,
  runner: CommandRunner = defaultRunner,
) {
  const dir = path.resolve(root, "packages", name);
  // Without the folder to run in, build-core could not start or say why.
  if (!existsSync(dir)) {
    return {
      exitCode: 1,
      stdout: "",
      stderr: `No package was written to ${dir}`,
    };
  }
  const manifest = path.join(dir, "Cargo.toml");
  const args = [dir];
  if (existsSync(manifest)) {
    const build = await runner(
      "cargo",
      [
        "build",
        "--release",
        "--target",
        "wasm32-wasip2",
        "--message-format=json-render-diagnostics",
        "--manifest-path",
        manifest,
      ],
      { cwd: dir },
    );
    if (build.exitCode !== 0) return build;
    for (const line of build.stdout.split("\n")) {
      if (!line.startsWith("{")) continue;
      const message = JSON.parse(line);
      if (
        message.reason !== "compiler-artifact" ||
        message.manifest_path !== manifest
      )
        continue;
      const wasm = (message.filenames as string[]).find((file) =>
        file.endsWith(".wasm"),
      );
      if (wasm) {
        args.push("--wasm", wasm);
        break;
      }
    }
    if (args.length === 1)
      return {
        exitCode: 1,
        stderr: `Cargo built no Wasm component for ${manifest}`,
        stdout: "",
      };
  }
  const check = await runner(buildCore, ["check", ...args], { cwd: dir });
  if (check.exitCode !== 0) return check;
  return runner(buildCore, ["test", ...args], { cwd: dir });
}
