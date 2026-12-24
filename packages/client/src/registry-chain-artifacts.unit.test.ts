import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function readRegistryArtifact(path: string): string {
  const payload = JSON.parse(readFileSync(resolve(path), "utf8")) as {
    files?: Array<{ path?: string; content?: string }>;
  };
  return payload.files?.map((file) => file.content ?? "").join("\n") ?? "";
}

describe("registry chain artifacts", () => {
  it("ships only the active embedded provider in installable wallet components", () => {
    const source = ["aomi-wallet-kit", "aomi-privy-provider", "control-bar"]
      .map((name) => readRegistryArtifact(`apps/landing/public/r/${name}.json`))
      .join("\n");
    expect(source).not.toMatch(
      /\bpara\b|@getpara|paraDetached|ParaWalletIcon|ParaIcon/i,
    );
    expect(source).toContain("instanceId: auth.instanceId");
  });

  it("publishes Monad, Robinhood, MegaETH, and Arc in the installable wallet kit", () => {
    const kitSource = readRegistryArtifact(
      "apps/landing/public/r/aomi-wallet-kit.json",
    );
    const privyProviderSource = readRegistryArtifact(
      "apps/landing/public/r/aomi-privy-provider.json",
    );

    expect(kitSource).toContain("monad");
    expect(kitSource).toContain("monadTestnet");
    expect(kitSource).toContain("robinhood");
    expect(kitSource).toContain("megaeth");
    expect(kitSource).toContain("arcTestnet");
    expect(kitSource).toContain("arc,");
    expect(privyProviderSource).toContain("megaeth");
    expect(privyProviderSource).toContain("arcTestnet");
    expect(privyProviderSource).toContain("arc,");
  });
});
