import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildPlanSchema } from "./plan";
import { rolePrompt } from "./prompts";
import { codegenStep } from "./workflow";

describe("codegen without a public OpenAPI spec", () => {
  // Hyperliquid publishes no spec, and hosted Build names a package after the prompt.
  const packageName = "create-an-agent-for-hyperliquid";
  const noSpec = `Error: gen-specs failed\n\nCaused by:\n    no spec found for \`${packageName}\` from any source.`;

  async function codegen(stderr: string, builder: "claude" | "none") {
    const sdkRoot = await mkdtemp(path.join(os.tmpdir(), "smither-codegen-"));
    const plan = buildPlanSchema.parse({
      packageName,
      sdkRoot,
      userStory: "create an agent for hyperliquid",
      builder,
    });
    const binaries = {
      openapi: "aomi-openapi",
      buildCore: "aomi-build-core",
      sdkRoot,
      source: "runner-image" as const,
    };
    return codegenStep(plan, binaries, async () => ({
      exitCode: 1,
      stdout: "",
      stderr,
    }));
  }

  it("leaves the package to the curate agent", async () => {
    expect(await codegen(noSpec, "claude")).toMatchObject({ ok: true });
    const plan = buildPlanSchema.parse({ packageName, sdkRoot: "/sdk" });
    expect(rolePrompt("curate", plan)).toContain(
      "no public OpenAPI spec was found",
    );
  });

  it("still fails without an agent, or when a found spec does not generate", async () => {
    await expect(codegen(noSpec, "none")).rejects.toThrow("no spec found");
    await expect(
      codegen("Error: gen-client failed", "claude"),
    ).rejects.toThrow("gen-client failed");
  });
});
