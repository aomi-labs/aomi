// @vitest-environment node
import { it, expect, vi } from "vitest";
import type { Aomi, AomiAccountWallet } from "@aomi-labs/client";
import { Assets } from "./assets";
import { MentionAutocomplete } from "./mentions";

const wallet = "0x" + "1".repeat(40);
const address = "0x" + "2".repeat(40);
const chain = "eip155:8453";
const token = { group: "usdc", symbol: "USDC", chain, address, usd: 5 };
const position = {
  key: "fluid_1",
  package: "aomi/fluid",
  name: "Fluid USD Coin",
  chain,
  usd: 1,
};
function setup() {
  const searchTokens = vi.fn(async () => ({
    results: [
      { name: "USD Coin", symbol: "USDC", deployments: [{ chain, address }] },
    ],
  }));
  const getPortfolio = vi.fn(async () => ({
    wallets: [
      {
        wallet,
        total_usd: 6,
        updated_at: 1710519240,
        chains: [],
        packages: [{ package: "aomi/fluid", positions: [position] }],
        tokens: { valued: [token], unverified: [{ ...token, symbol: "SCAM" }] },
      },
    ],
  }));
  const assets = new Assets(
    {
      portfolio: { get: getPortfolio },
      raw: { searchTokens },
    } as unknown as Aomi,
    () => [{ id: "w_1", address: wallet, label: "Rabby" } as AomiAccountWallet],
  );
  const status = vi.fn();
  const mentions = new MentionAutocomplete([], () => [], {
    assets: () => assets,
    ready: async () => {},
    status,
  });
  const search = (q: string, signal = new AbortController().signal) =>
    mentions.getSuggestions([q], 0, q.length, { signal });
  return { assets, search, mentions, searchTokens, getPortfolio, status };
}
it("shows a negative net balance with the sign before the currency symbol", async () => {
  const { assets, getPortfolio } = setup();
  getPortfolio.mockResolvedValueOnce({
    wallets: [
      {
        wallet,
        total_usd: -12.25,
        updated_at: 1710519240,
        chains: [],
        packages: [],
        tokens: { valued: [], unverified: [] },
      },
    ],
  });
  expect(await assets.portfolio()).toContain("-$12.25");
});
it("loads stored holdings, deduplicates registry rows and sends only retained picks", async () => {
  const { search, mentions, getPortfolio, status } = setup();
  const found = await search("$");
  expect(found?.items.map((i) => i.label)).toEqual([
    "$USDC",
    "$Fluid USD Coin",
  ]);
  expect(status).toHaveBeenCalledWith("Loading assets…");
  expect(getPortfolio).toHaveBeenCalledWith(
    { wallets: [wallet], stored: true },
    expect.anything(),
  );
  const picked = mentions.applyCompletion(["$"], 0, 1, found!.items[0]!, "$");
  const hint = mentions.hint(picked.lines[0]!);
  expect(hint).toContain(chain + "/" + address);
  expect(hint).toContain(wallet);
  const next = await search("$usd");
  expect(next?.items.filter((t) => t.label === "$USDC")).toHaveLength(1);
  mentions.applyCompletion(["$usd"], 0, 4, next!.items[0]!, "$usd");
  expect(mentions.hint("check $USDCx")).toBe("check $USDCx");
  expect(getPortfolio).toHaveBeenCalledTimes(1);
});
it("sends a position with its package and respects chain and account filters", async () => {
  const { assets, mentions, search } = setup();
  const signal = new AbortController().signal;
  const found = await search("$fluid");
  const picked = mentions.applyCompletion(
    ["$fluid"],
    0,
    6,
    found!.items[0]!,
    "$fluid",
  );
  const hint = mentions.hint(picked.lines[0]!);
  expect(hint).toContain("fluid_1");
  expect(hint).toContain("aomi/fluid");
  for (const tagged of [
    { kind: "chain", id: "eip155:1" },
    { kind: "wallet", id: "w_2" },
  ] as const)
    expect(await assets.search("", signal, [tagged])).toEqual([]);
});
it("ignores currency amounts and cancelled searches", async () => {
  const { search, searchTokens } = setup();
  expect(await search("send $123")).toBeNull();
  const controller = new AbortController();
  const result = search("$eth", controller.signal);
  controller.abort();
  expect(await result).toBeNull();
  expect(searchTokens).not.toHaveBeenCalled();
});
it("shows and suggests a position an exchange holds, with its balance", async () => {
  const { assets, getPortfolio } = setup();
  const location = {
    package: "aomi/hyperliquid",
    name: "Hyperliquid",
    network: "mainnet",
  };
  const row = {
    wallet,
    total_usd: 40,
    updated_at: 1710519240,
    chains: [],
    packages: [
      {
        package: "aomi/hyperliquid",
        positions: [{ key: "hl_1", name: "BTC long", location, usd: null }],
      },
    ],
    tokens: { valued: [], unverified: [] },
    services: [
      {
        location,
        coverage: "full",
        accounts: [{ label: "Perps", usd: 40, equity_usd: "40", holdings: [] }],
      },
    ],
  };
  getPortfolio.mockResolvedValueOnce({ wallets: [row] } as never);
  expect(await assets.portfolio()).toContain("Perps  $40.00");
  const signal = new AbortController().signal;
  const found = await assets.search("", signal, []);
  expect(found[0]?.description).toContain("Hyperliquid");
});
