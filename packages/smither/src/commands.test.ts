import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openapiCommands, validatePackage } from "./commands";
import { buildPlanSchema } from "./plan";
import type { CommandRunner } from "./types";

describe("SDK 8 commands", () => {
  const plan = buildPlanSchema.parse({ packageName: "demo", sdkRoot: "/sdk" });

  it("uses the unattended new and existing-spec generators", () => {
    expect(
      openapiCommands({
        ...plan,
        source: "url",
        openApiUrl: "https://example.com/spec",
        build: false,
      }),
    ).toEqual([
      [
        "new",
        "demo",
        "--all",
        "--from-url",
        "https://example.com/spec",
        "--no-build",
      ],
    ]);
    expect(
      openapiCommands({
        ...plan,
        source: "existing",
        shared: true,
        force: true,
      }),
    ).toEqual([
      ["gen-client", "demo", "--shared", "--force"],
      ["gen-tool", "demo", "--all", "--shared", "--force"],
    ]);
  });

  it("passes the package's compiled component to both build-core commands", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "smither-validation-"));
    const dir = path.join(root, "packages", "demo");
    await mkdir(dir, { recursive: true });
    const manifest = path.join(dir, "Cargo.toml");
    await writeFile(manifest, "");
    const calls: string[][] = [];
    const runner: CommandRunner = async (file, args) => {
      calls.push([file, ...args]);
      const stdout = ["/other/Cargo.toml", manifest]
        .map((m, i) =>
          JSON.stringify({
            reason: "compiler-artifact",
            manifest_path: m,
            filenames: [`/out/${i}.wasm`],
          }),
        )
        .join("\n");
      return { exitCode: 0, stdout, stderr: "" };
    };
    await validatePackage(root, "demo", "/tools/core", runner);
    expect(calls[0]).toContain("wasm32-wasip2");
    expect(calls.slice(1)).toEqual(
      ["check", "test"].map((cmd) => [
        "/tools/core",
        cmd,
        dir,
        "--wasm",
        "/out/1.wasm",
      ]),
    );
  });

  it("returns a failed check before running fixtures", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "smither-validation-"));
    const dir = path.join(root, "packages", "text-only");
    await mkdir(dir, { recursive: true });
    const calls: string[][] = [];
    const failure = {
      stdout: '{"error":{"code":"manifest_invalid"}}',
      stderr: "",
      exitCode: 1,
    };
    const result = await validatePackage(
      root,
      "text-only",
      "core",
      async (file, args) => {
        calls.push([file, ...args]);
        return failure;
      },
    );
    expect(result).toBe(failure);
    expect(calls).toEqual([["core", "check", dir]]);
  });

  it("says when no package was written", async () => {
    const result = await validatePackage("/project", "demo", "core", () => {
      throw new Error("nothing to run");
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("No package was written");
  });
});
