import { describe, expect, it } from "vitest";
import { holdings as response } from "@/test/holdings";
import { portfolioView, tokenGroups } from "@/portfolio/model";
import { FIXTURE_WALLETS } from "@/test/portfolio";
import {
  dollarPickerGroups,
  expandPositions,
  heldTokenItem,
} from "./positions";
import { resolveReference } from "./references";
import { tokenItemFromHint, tokenPickerItem } from "./tokens";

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

const groups = (query: string) =>
  dollarPickerGroups({
    query,
    positions: view.positions,
    tokens: view.tokens,
    registry,
  });

describe('"$" picker', () => {
  it("leads with your positions, then your tokens, then the registry", () => {
    const bare = groups("");
    expect(bare.map((group) => group.label)).toEqual([
      "Positions",
      "Held tokens",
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
    const picker = (query: string) =>
      dollarPickerGroups({
        query,
        positions: rows,
        tokens: [],
        registry: [],
      });
    const [item] = picker("")[0]!.items;
    expect(picker("")[0]!.items).toHaveLength(1);
    expect(item!.label).toBe("Aave");
    expect(item!.description).toContain("$0.20 · 2 wallets");
    expect(picker("usdc")[0]!.items[0]!.description).toBe(item!.description);
    expect(picker("aave")[0]!.items[0]!.key).toBe(item!.key);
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
    const scoped = portfolioView(response, [{ ...wallet, walletIds: [] }], {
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
      },
    ]);
    expect(
      tokenItemFromHint({ id: eth.id, label: "ETH" }).holdings,
    ).toBeUndefined();
    expect(tokenItemFromHint(eth).holdings).toEqual(eth.holdings);
  });

  it("matches the query in all three groups", () => {
    const usdc = groups("usdc");
    expect(usdc.map((group) => group.label)).toEqual([
      "Positions",
      "Held tokens",
      "Tokens",
    ]);
    // Positions match by title or by a leg's asset.
    expect(usdc[0]!.items.map((item) => item.label)).toContain("steakUSDC");
    expect(usdc[1]!.items.map((item) => item.label)).toEqual(["USDC"]);
  });

  it("never offers unverified, spam, unpriced or dust tokens as yours", () => {
    // CAT is unverified, "Visit" names spam; neither is a held token.
    expect(
      groups("cat").find((g) => g.label === "Held tokens"),
    ).toBeUndefined();
    expect(
      groups("visit").find((g) => g.label === "Held tokens"),
    ).toBeUndefined();
    const unpriced = dollarPickerGroups({
      query: "",
      positions: [],
      tokens: [
        { ...view.tokens[0]!, symbol: "NOPRICE", usd: null },
        { ...view.tokens[1]!, symbol: "DUST", usd: 0.004 },
      ],
      registry: [],
    });
    expect(unpriced).toEqual([]);
  });
});

it("names a missing holding's owner by wallet id or address, only when exactly one matches", () => {
  const evm = "0x" + "aB".repeat(20);
  const svm = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const wallet = (id: string, address: string, label: string) => ({
    kind: "wallet" as const,
    key: "wallet:" + id,
    id,
    walletIds: [id],
    walletAddresses: [address],
    label,
    searchText: label,
    Icon: () => null,
  });
  const wallets = [wallet("w_1", evm, "Rabby"), wallet("w_2", svm, "Phantom")];
  const label = (owner: string, catalog = wallets) =>
    resolveReference(`holding:${owner}/eip155:8453/native`, "", catalog).label;
  expect(label("w_1")).toBe("Rabby");
  expect(label(evm.toLowerCase())).toBe("Rabby");
  expect(label(svm)).toBe("Phantom");
  expect(label(svm.toLowerCase())).toBeFalsy();
  expect(label("0x" + "cd".repeat(20))).toBeFalsy();
  expect(label(evm, [...wallets, wallet("w_3", evm, "Copy")])).toBeFalsy();
});
