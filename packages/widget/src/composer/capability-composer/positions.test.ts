import { describe, expect, it } from "vitest";
import type { PortfolioResponse } from "@aomi-labs/client";
import fixture from "@/portfolio/fixture.json";
import { portfolioView, positionGroups, tokenGroups } from "@/portfolio/model";
import { FIXTURE_WALLETS } from "@/portfolio/source";
import {
  dollarPickerGroups,
  expandPositions,
  heldTokenItem,
  positionItemFromHint,
  positionPickerItem,
  rememberPosition,
} from "./positions";
import { rememberToken, tokenItemFromHint, tokenPickerItem } from "./tokens";

const response = fixture as PortfolioResponse;
const view = portfolioView(response, FIXTURE_WALLETS, {
  wallet: "all",
  chain: "all",
});

/** Registry search rows: ETH (held on Base and Ethereum) and AAVE (not). */
const registry = [
  tokenPickerItem({
    symbol: "ETH",
    name: "Ether",
    icon: "token:eth",
    deployments: [
      { chain: "eip155:1", address: "native" },
      { chain: "eip155:8453", address: "native" },
    ],
  }),
  tokenPickerItem({
    symbol: "AAVE",
    name: "Aave",
    icon: "token:aave",
    deployments: [
      {
        chain: "eip155:1",
        address: "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9",
      },
    ],
  }),
];

const groups = (query: string, taken = new Set<string>()) =>
  dollarPickerGroups({
    query,
    positions: view.positions,
    tokens: view.tokens,
    registry,
    taken,
  });

describe('"$" picker', () => {
  it("leads with your positions, then your tokens, then the registry", () => {
    const bare = groups("");
    expect(bare.map((group) => group.label)).toEqual([
      "Your positions",
      "Your tokens",
      "Tokens",
    ]);
    expect(bare[0]!.items).toHaveLength(4);
    // The four largest holdings by value, each with its amount and value.
    expect(bare[1]!.items.map((item) => item.label)).toEqual([
      "USDC",
      "ETH",
      "MORPHO",
      "WETH",
    ]);
    expect(bare[1]!.items[0]!.holding).toBe("3,216 USDC · $3,216.25");
    // A held asset is not listed again under the registry.
    expect(bare[2]!.items.map((item) => item.label)).toEqual(["AAVE"]);
  });

  it("groups a market before searching or limiting and scopes its hints to the wallet tags", () => {
    const aave = view.positions.find((row) => row.position.kind === "lending")!;
    const rows = FIXTURE_WALLETS.slice(0, 2).map((wallet, i) => {
      const address = wallet.addresses[0]!;
      const leg = aave.position.legs[i]!;
      return {
        wallet,
        address,
        position: {
          ...aave.position,
          key: "eip155:1/pool/" + address,
          usd: 0.1,
          legs: [leg],
        },
      };
    });
    const picker = (query: string, taken = new Set<string>()) =>
      dollarPickerGroups({
        query,
        positions: rows,
        tokens: [],
        registry: [],
        taken,
      });
    const [item] = picker("")[0]!.items;
    expect(picker("")[0]!.items).toHaveLength(1);
    expect(item!.label).toBe("Aave");
    expect(item!.description).toContain("$0.20 · 2 wallets");
    expect(picker("usdc")[0]!.items[0]!.description).toBe(item!.description);
    expect(picker("aave", new Set([item!.key]))).toEqual([]);
    const tags = rows.map(({ address }, index) => ({
      kind: "wallet" as const,
      key: "wallet:w_" + index,
      id: "w_" + index,
      walletIds: ["w_" + index],
      walletAddresses: [address],
      label: "Rabby",
      searchText: "Rabby",
      Icon: item!.Icon,
    }));
    const keys = (wallets: typeof tags) =>
      expandPositions([item!, ...wallets])
        .filter((m) => m.kind === "position")
        .map((m) => m.id);
    expect(keys(tags)).toEqual(rows.map((row) => row.position.key));
    expect(keys([tags[1]!])).toEqual([rows[1]!.position.key]);
    expect(keys([])).toEqual(keys(tags));
  });

  it("preserves an old tag's missing ownership even when its key is cached", () => {
    const item = positionPickerItem(positionGroups([view.positions[0]!])[0]!);
    expect(item.ownership).toBe("controlled");
    rememberPosition(item);
    const { id } = item;
    expect(positionItemFromHint({ id }).ownership).toBeUndefined();
    expect(positionItemFromHint({ id, ownership: "watched" }).ownership).toBe(
      "watched",
    );
  });

  it("shows one cross-chain balance while preserving each holder on the tag", () => {
    const { token } = view.tokens.find((item) => item.symbol === "USDC")!
      .rows[0]!;
    const base = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
    const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const evm = FIXTURE_WALLETS[0]!;
    const svm = FIXTURE_WALLETS[2]!;
    const rows = [
      {
        wallet: evm,
        address: evm.addresses[0]!,
        token: {
          ...token,
          group: "usdc",
          chain: "eip155:8453",
          address: base,
          amount: 3.281,
          usd: 3.28,
        },
      },
      {
        wallet: svm,
        address: svm.addresses[1]!,
        token: {
          ...token,
          group: "usdc",
          chain: "solana:mainnet-beta",
          address: mint,
          amount: 0.5,
          usd: 0.5,
        },
      },
    ];
    const tokens = tokenGroups(rows);
    expect(tokens).toHaveLength(1);
    const [held] = dollarPickerGroups({
      query: "usdc",
      positions: [],
      tokens,
      registry: [],
      taken: new Set(),
    });
    expect(held!.items).toHaveLength(1);
    expect(held!.items[0]!.holding).toBe("3.781 USDC · $3.78");
    expect(
      held!.items[0]!.holdings?.map((h) => [h.deployment, h.wallet]),
    ).toEqual([
      [`eip155:8453/${base}`, rows[0]!.address],
      [`solana:mainnet-beta/${mint}`, rows[1]!.address],
    ]);
  });

  it("carries only filtered holders and never reuses a holder in a registry tag", () => {
    const wallet = FIXTURE_WALLETS[1]!;
    const scoped = portfolioView(response, [{ ...wallet, controlled: [] }], {
      wallet: wallet.id,
      chain: "eip155:8453",
    });
    const eth = heldTokenItem(
      scoped.tokens.find((item) => item.symbol === "ETH")!,
    );
    expect(eth.holdings).toEqual([
      {
        deployment: "eip155:8453/native",
        wallet: wallet.addresses[0],
        ownership: "watched",
      },
    ]);
    rememberToken(eth);
    expect(
      tokenItemFromHint({ id: eth.id, label: "ETH" }).holdings,
    ).toBeUndefined();
    expect(tokenItemFromHint(eth).holdings).toEqual(eth.holdings);
    expect(
      heldTokenItem(
        view.tokens.find((item) => item.symbol === "ETH")!,
      ).holdings?.every((row) => row.ownership === "controlled"),
    ).toBe(true);
  });

  it("matches the query in all three groups", () => {
    const usdc = groups("usdc");
    expect(usdc.map((group) => group.label)).toEqual([
      "Your positions",
      "Your tokens",
      "Tokens",
    ]);
    // Positions match by title or by a leg's asset.
    expect(usdc[0]!.items.map((item) => item.label)).toContain("steakUSDC");
    expect(usdc[1]!.items.map((item) => item.label)).toEqual(["USDC"]);
  });

  it("never offers unverified, spam, unpriced or dust tokens as yours", () => {
    // CAT is unverified, "Visit" names spam; neither is a held token.
    expect(
      groups("cat").find((g) => g.label === "Your tokens"),
    ).toBeUndefined();
    expect(
      groups("visit").find((g) => g.label === "Your tokens"),
    ).toBeUndefined();
    const unpriced = dollarPickerGroups({
      query: "",
      positions: [],
      tokens: [
        { ...view.tokens[0]!, symbol: "NOPRICE", usd: null },
        { ...view.tokens[1]!, symbol: "DUST", usd: 0.004 },
      ],
      registry: [],
      taken: new Set(),
    });
    expect(unpriced).toEqual([]);
  });

  it("leaves out what the draft already tags", () => {
    const usdc = groups("")[1]!.items[0]!;
    const held = groups("", new Set([usdc.key]))[1]!;
    expect(held.items.map((item) => item.label)).not.toContain("USDC");
  });
});
