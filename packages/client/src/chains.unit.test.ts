import { describe, expect, it } from "vitest";

import {
  ALCHEMY_CHAIN_SLUGS,
  CHAIN_NAMES,
  CHAINS_BY_ID,
  DEFAULT_EVM_CHAINS,
  packageChainLabel,
  tokenChainLabel,
  SUPPORTED_CHAINS,
  SUPPORTED_CHAIN_IDS,
} from "./index";

describe("supported chain metadata", () => {
  it.each([
    ["eip155:8453", "Base"],
    ["eip155:100", "Gnosis"],
    ["eip155:130", "Unichain"],
    ["eip155:9745", "Plasma"],
    ["eip155:999999999", "Chain 999999999"],
    ["solana:mainnet", "Solana"],
    ["solana:solana-devnet", "Solana Devnet"],
    ["solana:testnet", "Solana Testnet"],
    ["solana:unknown", "Solana"],
  ])("labels token deployments on %s as %s", (chain, label) => {
    expect(tokenChainLabel(chain)).toBe(label);
  });

  it("keeps CLI chain IDs, names, and viem chain configs in sync", () => {
    expect(SUPPORTED_CHAIN_IDS).toEqual(
      SUPPORTED_CHAINS.map((chain) => chain.id),
    );

    for (const chain of SUPPORTED_CHAINS) {
      expect(CHAIN_NAMES[chain.id]).toBe(chain.name);
      expect(CHAINS_BY_ID[chain.id]?.id).toBe(chain.id);
    }
  });

  it("includes the networks surfaced by the headless SDK and widget UI", () => {
    expect(SUPPORTED_CHAIN_IDS).toEqual(
      expect.arrayContaining([
        1, 137, 42161, 8453, 84532, 10, 11155111, 59144, 59141, 143, 10143,
        4663, 4326, 5042, 5042002, 31337,
      ]),
    );
  });

  it.each([
    [43114, "avalanche", "AVAX", "avax-mainnet"],
    [56, "bsc", "BNB", "bnb-mainnet"],
    [999, "hyperevm", "HYPE", "hyperliquid-mainnet"],
  ] as const)(
    "routes %s through the same chain in wallet and package lists",
    (id, word, symbol, slug) => {
      const chain = CHAINS_BY_ID[id]!;
      expect(DEFAULT_EVM_CHAINS).toContain(chain);
      expect(chain.nativeCurrency).toMatchObject({ symbol, decimals: 18 });
      expect(chain.rpcUrls.default.http[0]).toMatch(/^https:\/\//);
      expect(packageChainLabel(word)).toBe(chain.name);
      expect(ALCHEMY_CHAIN_SLUGS[id]).toBe(slug);
    },
  );

  it("resolves Arbitrum Sepolia deposits separately from the owner signing domain", () => {
    expect(CHAINS_BY_ID[421614]).toMatchObject({
      name: "Arbitrum Sepolia",
      testnet: true,
    });
    expect(packageChainLabel("arbitrum-sepolia")).toBe("Arbitrum Sepolia");
    expect(DEFAULT_EVM_CHAINS).not.toContain(CHAINS_BY_ID[421614]);
  });

  it("defines Alchemy slugs for supported Alchemy-backed RPC chains", () => {
    expect(ALCHEMY_CHAIN_SLUGS[84532]).toBe("base-sepolia");
    expect(ALCHEMY_CHAIN_SLUGS[59144]).toBe("linea-mainnet");
    expect(ALCHEMY_CHAIN_SLUGS[59141]).toBe("linea-sepolia");
    expect(ALCHEMY_CHAIN_SLUGS[4663]).toBe("robinhood-mainnet");
    expect(ALCHEMY_CHAIN_SLUGS[4326]).toBe("megaeth-mainnet");
  });

  it("defines the Robinhood Chain mainnet RPC and explorer", () => {
    expect(CHAINS_BY_ID[4663]).toMatchObject({
      id: 4663,
      name: "Robinhood Chain",
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: {
        default: { http: ["https://rpc.mainnet.chain.robinhood.com"] },
      },
      blockExplorers: {
        default: {
          name: "Robinhood Chain Explorer",
          url: "https://robinhoodchain.blockscout.com",
        },
      },
    });
  });

  it("defines MegaETH mainnet metadata", () => {
    expect(CHAINS_BY_ID[4326]).toMatchObject({
      id: 4326,
      name: "MegaETH",
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    });
  });

  it("defines Arc Testnet with its 18-decimal native EVM precision", () => {
    expect(CHAINS_BY_ID[5042002]).toMatchObject({
      id: 5042002,
      name: "Arc Testnet",
      nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
      rpcUrls: {
        default: {
          http: [
            "https://rpc.testnet.arc.io",
            "https://rpc.drpc.testnet.arc.io",
            "https://rpc.quicknode.testnet.arc.io",
          ],
        },
      },
      blockExplorers: {
        default: {
          name: "ArcScan",
          url: "https://testnet.arcscan.app",
        },
      },
      testnet: true,
    });
  });

  it("defines Arc Mainnet with 18-decimal native USDC and the live explorer", () => {
    expect(CHAINS_BY_ID[5042]).toMatchObject({
      id: 5042,
      name: "Arc",
      nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
      rpcUrls: {
        default: {
          http: [
            "https://rpc.mainnet.arc.io",
            "https://rpc.drpc.mainnet.arc.io",
            "https://rpc.quicknode.mainnet.arc.io",
          ],
        },
      },
      blockExplorers: {
        default: { name: "Arc Explorer", url: "https://explorer.arc.io" },
      },
    });
  });
});
