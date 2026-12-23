import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildPlanSchema, type BuildPlan } from "./plan";
import { rolePrompt } from "./prompts";
import { codegenStep } from "./workflow";

// aomi-openapi's exit code is the contract; its message must not matter.
const openapi = (exitCode: number) => ({
  exitCode,
  stdout: "",
  stderr: "no spec found",
});

async function codegen(exitCode: number, input: Partial<BuildPlan> = {}) {
  const sdkRoot = await mkdtemp(path.join(os.tmpdir(), "smither-codegen-"));
  return codegenStep(
    buildPlanSchema.parse({ packageName: "demo", sdkRoot, ...input }),
    {
      openapi: "aomi-openapi",
      buildCore: "aomi-build-core",
      sdkRoot,
      source: "runner-image",
    },
    async () => openapi(exitCode),
  );
}

describe("codegen outcome", () => {
  it("records whether the package was generated or left to the agent", async () => {
    expect(await codegen(0)).toMatchObject({ outcome: "generated" });
    expect(await codegen(3)).toMatchObject({ outcome: "skipped" });
  });

  it.each([1, 2, 101])("fails on any other exit code (%i)", async (code) => {
    await expect(codegen(code)).rejects.toThrow("codegen failed");
  });

  it.each<[string, Partial<BuildPlan>]>([
    ["explicit URL", { source: "url", openApiUrl: "https://api.test/spec" }],
    ["URL on a discover plan", { openApiUrl: "https://api.test/spec" }],
    ["shared client", { shared: true }],
    ["no builder", { builder: "none" }],
    [
      "custom phases",
      {
        phases: [
          { kind: "compute", id: "binaries", op: "binaries" },
          { kind: "compute", id: "codegen", op: "codegen" },
          { kind: "agent", id: "curate", role: "curate" },
        ],
      },
    ],
  ])("fails without a spec for %s", async (_, input) => {
    await expect(codegen(3, input)).rejects.toThrow("codegen failed");
  });

  it("asks the agent for a whole package only when codegen was skipped", () => {
    const plan = buildPlanSchema.parse({
      packageName: "demo",
      sdkRoot: "/sdk",
    });
    const curate = (codegen: "generated" | "reused" | "skipped") =>
      rolePrompt("curate", plan, { codegen });
    expect(curate("skipped")).toContain("write the whole package");
    expect(curate("generated")).not.toContain("write the whole package");
    expect(curate("reused")).not.toContain("write the whole package");
  });
});
