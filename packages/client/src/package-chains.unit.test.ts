import { describe, expect, it } from "vitest";
import {
  matchesPackageChain,
  packageChainFamily,
  packageChainKey,
  packageChainLabel,
} from "./package-chains";

describe("package chain words", () => {
  it("names each exact Solana network as people read it", () => {
    expect(packageChainLabel("solana:mainnet")).toBe("Solana");
    expect(packageChainLabel("solana")).toBe("Solana");
    expect(packageChainLabel("solana:devnet")).toBe("Solana Devnet");
    expect(packageChainLabel("solana:testnet")).toBe("Solana Testnet");
    expect(packageChainLabel("solana:localnet")).toBe("Solana Localnet");
    expect(packageChainLabel("svm:*")).toBe("All Solana chains");
    expect(packageChainLabel("base")).toBe("Base");
  });

  it("counts every Solana cluster as Solana's family, one spelling per network", () => {
    for (const chain of ["solana", "solana:mainnet", "solana:devnet"])
      expect(packageChainFamily(chain)).toBe("svm");
    expect(packageChainFamily("base")).toBe("evm");
    expect(packageChainFamily("solana:")).toBeUndefined();
    expect(packageChainKey("solana")).toBe("solana:mainnet");
    expect(packageChainKey("solana:devnet")).toBe("solana:devnet");
    expect(packageChainKey("base")).toBe("base");
  });

  it("filters exact Solana networks apart, under either mainnet spelling and the wildcard", () => {
    expect(matchesPackageChain(["solana:mainnet"], "solana:mainnet")).toBe(
      true,
    );
    expect(matchesPackageChain(["solana:mainnet"], "solana")).toBe(true);
    expect(matchesPackageChain(["solana"], "solana:mainnet")).toBe(true);
    expect(matchesPackageChain(["solana:devnet"], "solana:mainnet")).toBe(
      false,
    );
    expect(matchesPackageChain(["svm:*"], "solana:devnet")).toBe(true);
    expect(matchesPackageChain(["evm:*"], "solana:mainnet")).toBe(false);
    expect(matchesPackageChain(["solana:mainnet"], "base")).toBe(false);
  });
});
