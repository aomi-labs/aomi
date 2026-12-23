import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildPlanSchema, type BuildPlan } from "./plan";
import { rolePrompt } from "./prompts";
import { codegenStep } from "./workflow";

// Hyperliquid publishes no spec, and hosted Build names a package after the prompt.
const packageName = "create-an-agent-for-hyperliquid";
const noSpec = {
  exitCode: 1,
  stdout:
    "  well-known: no match\n  apis-guru: no match\n  github: GITHUB_TOKEN not set, skipping (code search needs auth)\n  github: no match",
  stderr: `Error: gen-specs failed\n\nCaused by:\n    no spec found for \`${packageName}\` from any source.`,
};

async function codegen(input: Partial<BuildPlan> = {}, result = noSpec) {
  const sdkRoot = await mkdtemp(path.join(os.tmpdir(), "smither-codegen-"));
  return codegenStep(
    buildPlanSchema.parse({ packageName, sdkRoot, ...input }),
    {
      openapi: "aomi-openapi",
      buildCore: "aomi-build-core",
      sdkRoot,
      source: "runner-image",
    },
    async () => result,
  );
}

const curate = (input: Partial<BuildPlan> = {}) =>
  rolePrompt(
    "curate",
    buildPlanSchema.parse({ packageName, sdkRoot: "/sdk", ...input }),
  );

describe("codegen when discovery finds no usable spec", () => {
  it("leaves the package to the curate agent", async () => {
    expect(await codegen()).toMatchObject({ ok: true });
    expect(curate()).toContain("could not find a usable OpenAPI spec");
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
  ])("still fails with %s", async (_, input) => {
    await expect(codegen(input)).rejects.toThrow("no spec found");
    expect(curate(input)).not.toContain("could not find a usable OpenAPI spec");
  });

  it("still fails when a lookup errored or a found spec does not generate", async () => {
    const stdout =
      "  well-known: no match\n  apis-guru: error: apis-guru list fetch failed: GET https://api.apis.guru/v2/list.json";
    await expect(codegen({}, { ...noSpec, stdout })).rejects.toThrow(
      "no spec found",
    );
    await expect(
      codegen({}, { ...noSpec, stderr: "Error: gen-client failed" }),
    ).rejects.toThrow("gen-client failed");
  });
});
