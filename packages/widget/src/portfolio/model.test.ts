import { describe, expect, it } from "vitest";
import type { PortfolioResponse } from "@aomi-labs/client";
import { resolveHolding } from "./service-reference";
import { holdings as response } from "@/test/holdings";
import {
  chainValues,
  chainProgress,
  chainReading,
  addPosition,
  coverageSummary,
  coverageDetails,
  FIRST_SHOWN,
  inventoryCounts,
  keepKnown,
  pickerPositions,
  portfolioView,
  positionGroups,
  perpLeverage,
  perpSize,
  serviceKey,
  groupDeployments,
  pickerTokens,
  positionNetwork,
  positionAmount,
  positionTotals,
  positionState,
  positionTitle,
  positionValue,
  positionVerbs,
  readingText,
  responseWallets,
  shownSplit,
  tokenGroups,
  tokensChecking,
  verbPhrase,
  walletTotals,
  type PositionBreakdown,
  type TokenRow,
} from "./model";
import { formatUsd, walletOf, walletTitle } from "@aomi-labs/client/trace";
import { FIXTURE_WALLETS, shiftTimes } from "@/test/portfolio";
import { ago, formatAmount } from "@/lib/format";

const all = { wallet: "all", chain: "all" };
const view = portfolioView(response, FIXTURE_WALLETS, all);
const byTitle = (title: string) =>
  view.positions.find((row) => positionTitle(row.position) === title)!;

describe("portfolio view", () => {
  it("does not display negative zero when rounding small debts", () => {
    expect(formatUsd(-0.49, true)).toBe("$0");
    expect(formatUsd(-0.5, true)).toBe("-$1");
    expect(formatUsd(-0.004)).toBe("$0.00");
  });
  it("totals as the API does: valued tokens plus fully priced positions", () => {
    expect(formatUsd(view.net)).toBe("$112,144.91");
    expect(formatUsd(view.assets)).toBe("$117,994.46");
    expect(formatUsd(view.debt)).toBe("$5,849.55");
    expect(view.tokens).toHaveLength(6);
    expect(view.positions).toHaveLength(7);
  });

  it("keeps unverified tokens and spam out of the total", () => {
    expect(inventoryCounts(view.chains).unverified).toBeGreaterThan(0);
    expect(inventoryCounts(view.chains).spam).toBeGreaterThan(0);
    expect(view.tokens.every((group) => group.usd !== null)).toBe(true);
  });

  it("names each wallet and sums one wallet with two addresses", () => {
    const totals = walletTotals(response, FIXTURE_WALLETS);
    expect(formatUsd(totals.get("fixture:metamask")!, true)).toBe("$31,711");
    expect(formatUsd(totals.get("fixture:safe")!, true)).toBe("$66,445");
    expect(formatUsd(totals.get("fixture:trading")!, true)).toBe("$13,989");
    expect(responseWallets(response, FIXTURE_WALLETS)).toHaveLength(3);
  });

  it("filters by wallet and by chain", () => {
    const safe = portfolioView(response, FIXTURE_WALLETS, {
      wallet: "fixture:safe",
      chain: "all",
    });
    expect(safe.positions.map((row) => row.position.kind)).toEqual(["vault"]);
    const solana = portfolioView(response, FIXTURE_WALLETS, {
      wallet: "all",
      chain: "solana:mainnet-beta",
    });
    expect(solana.positions.map((row) => row.position.package)).toEqual([
      "demo/marinade",
      "aomi/kamino",
    ]);
  });
});

describe("a read over the last one", () => {
  const safe = "0x2222222222222222222222222222222222222222";
  /** The Safe re-read: Base not read yet, so nothing on it this time. */
  const rereading: PortfolioResponse = {
    wallets: response.wallets.map((wallet) =>
      wallet.wallet === safe
        ? {
            ...wallet,
            chains: wallet.chains.map((chain) => ({
              ...chain,
              coverage: "unread" as const,
              stage: "known" as const,
            })),
            tokens: { valued: [], unverified: [], suspected_spam: [] },
            packages: [],
            total_usd: 0,
          }
        : wallet,
    ),
  };

  it("keeps a wallet's rows and total while its chains are re-read", () => {
    const kept = keepKnown(response, rereading);
    const wallet = kept.wallets.find((read) => read.wallet === safe)!;
    const before = response.wallets.find((read) => read.wallet === safe)!;
    expect(wallet.tokens).toEqual(before.tokens);
    expect(wallet.packages).toEqual(before.packages);
    expect(wallet.total_usd).toBeCloseTo(before.total_usd, 2);
    // Still counted as reading in the header.
    expect(wallet.chains.every((chain) => chain.coverage === "unread")).toBe(
      true,
    );
    const shown = portfolioView(kept, FIXTURE_WALLETS, all);
    expect(formatUsd(shown.net)).toBe(formatUsd(view.net));
    expect(shown.positions).toHaveLength(view.positions.length);
  });

  it("takes the new read where it read the chain, or knew nothing before", () => {
    expect(keepKnown(rereading, response)).toEqual(response);
    expect(keepKnown({ wallets: [] }, rereading)).toEqual(rereading);
  });
});

describe("positions", () => {
  it("titles each kind from what the API sends", () => {
    expect(view.positions.map((row) => positionTitle(row.position))).toEqual([
      "steakUSDC",
      "ETH / stETH",
      "mSOL",
      "Aave",
      "stETH to claim",
      "Kamino",
      "WETH / USDT #1419047",
    ]);
  });

  it("titles a share nothing names by its vault, never by an address", () => {
    const row = byTitle("steakUSDC").position;
    const unnamed = {
      ...row,
      legs: row.legs.map((leg) =>
        leg.role === "held" ? { ...leg, symbol: null } : leg,
      ),
    } as typeof row;
    expect(positionTitle(unnamed)).toBe("Morpho USDC vault");
  });

  it("states debt, never a health number without debt", () => {
    const aave = {
      ...byTitle("Aave").position,
      health: { debt: true, debt_to_supply: 0.2362 },
    };
    expect(positionState(aave)).toEqual({
      text: "Debt 24% of supply",
      tone: "neutral",
    });
    expect(
      positionState({ ...aave, health: { debt: false, debt_to_supply: null } }),
    ).toEqual({ text: "No debt", tone: "neutral" });
    expect(positionState(byTitle("stETH to claim").position)?.text).toBe(
      "1 of 2 ready",
    );
  });

  it("offers the kind's buttons with their requests written", () => {
    const aave = byTitle("Aave").position;
    expect(positionVerbs(aave)).toEqual(["Withdraw", "Repay"]);
    expect(verbPhrase("Withdraw", aave)).toBe("Withdraw WETH from");
    expect(verbPhrase("Repay", aave)).toBe("Repay USDC on");
    const range = byTitle("WETH / USDT #1419047").position;
    expect(positionVerbs(range)).toEqual(["Withdraw", "Claim fees"]);
    expect(verbPhrase("Withdraw", range)).toBe("Withdraw from");
    expect(positionVerbs(byTitle("stETH to claim").position)).toEqual([
      "Claim",
    ]);
  });

  it("lists the four largest under a bare $, else those that match", () => {
    expect(
      pickerPositions(view.positions, "").map((row) =>
        positionTitle(row.wallets[0].position),
      ),
    ).toEqual(["steakUSDC", "ETH / stETH", "mSOL", "Aave"]);
    expect(
      pickerPositions(view.positions, "weth").map((row) =>
        positionTitle(row.wallets[0].position),
      ),
    ).toEqual(["Aave", "WETH / USDT #1419047"]);
  });

  it("finds a vault by its full ID when its title does not hold it", () => {
    const vault = byTitle("steakUSDC");
    const position = {
      ...vault.position,
      name: null,
      id: "abcdefghijklmnop",
      legs: vault.position.legs.filter((leg) => leg.role !== "held"),
    };
    expect(positionTitle(position)).toBe("Morpho USDC vault");
    expect(pickerPositions([{ ...vault, position }], position.id)).toHaveLength(
      1,
    );
  });
});

describe("freshness and coverage", () => {
  it("groups eight wallets by chain and separates missing readers from failed discovery", () => {
    const base = view.chains[0]!;
    const rows = Array.from({ length: 8 }, (_, i) => ({
      ...base,
      chain: "eip155:1",
      wallet: { ...base.wallet, id: String(i) },
      coverage: "partial" as const,
      stage: "done" as const,
      packages: [],
      balances_only: true,
    }));
    const failed = rows.map((row) => ({
      ...row,
      chain: "eip155:5042",
      balances_only: false,
      coverage: "failed" as const,
      note: "head: HTTP 403 Forbidden; head: HTTP 403 Forbidden; inventory incomplete, retry on next visit",
    }));
    expect(coverageSummary([...rows, ...failed]).text).toBe(
      "Arc failed · Balances only on Ethereum",
    );
    expect(coverageDetails([...rows, ...failed])).toMatchObject([
      {
        id: "eip155:1",
        label: "Balances only",
        affected: 8,
        total: 8,
        notes: ["Not supported here"],
      },
      {
        id: "eip155:5042",
        label: "Failed",
        affected: 8,
        total: 8,
        notes: ["Balances unavailable"],
      },
    ]);
    const mixed = rows.map((row, i) =>
      i ? { ...row, coverage: "full" as const, balances_only: false } : row,
    );
    expect(coverageDetails(mixed)[0]).toMatchObject({ affected: 1, total: 8 });
    expect(
      coverageDetails([...rows, { ...rows[0]!, balances_only: false }])[0]
        ?.label,
    ).toBe("Partial");
  });

  it("says which chain was read in part", () => {
    expect(coverageSummary(view.chains)).toEqual({
      text: "Ethereum partly read",
      tone: "warning",
      chains: ["eip155:1"],
    });
  });

  it("counts chains while they are read, and names one failed chain only", () => {
    const base = view.chains[0]!;
    const at = (chain: string, coverage: typeof base.coverage) => ({
      ...base,
      chain,
      coverage,
      stage: undefined,
      packages: [],
    });
    const ids = [1, 10, 137, 143, 4663, 5042002, 8453, 42161].map(
      (id) => `eip155:${id}`,
    );
    const reading = ids.map((id, i) =>
      at(id, i >= 2 && i <= 4 ? "unread" : "full"),
    );
    const progress = chainProgress(reading);
    expect(progress.reading).toEqual([
      "eip155:137",
      "eip155:143",
      "eip155:4663",
    ]);
    expect(readingText(progress)).toBe("5 of 8 chains read");
    expect(readingText(chainProgress(ids.map((id) => at(id, "unread"))))).toBe(
      "Reading 8 chains",
    );
    // The same chain read for two wallets counts once; one still reading
    // keeps it reading.
    expect(
      readingText(chainProgress([...reading, at("eip155:1", "unread")])),
    ).toBe("4 of 8 chains read");
    const done = ids.map((id, i) => at(id, i === 2 ? "failed" : "full"));
    expect(readingText(chainProgress(done))).toBeNull();
    expect(coverageSummary(done).text).toBe("Polygon failed");
    const twoFailed = ids.map((id, i) => at(id, i < 2 ? "failed" : "full"));
    expect(coverageSummary(twoFailed).text).toBe("2 networks failed");
  });

  it("shifts the fixture so its newest read is as old as asked", () => {
    const shifted = shiftTimes(response, 1_000);
    expect(Math.max(...shifted.wallets.map((w) => w.updated_at))).toBe(1_000);
  });

  it("reads ages and amounts the widget's way", () => {
    const now = 1_000_000_000_000;
    expect(ago(now / 1000 - 10, now)).toBe("just now");
    expect(ago(now / 1000 - 120, now)).toBe("2 min ago");
    expect(ago(now / 1000 - 2 * 86_400, now)).toBe("2 days ago");
    expect(formatAmount(1472.6480964818625)).toBe("1,473");
    expect(formatAmount(0.018181400576204963)).toBe("0.01818");
    expect(formatAmount(3.505475026131041e70)).toBe("3.51 × 10⁷⁰");
  });
});

describe("API fields: name, health factor, claim requests, package coverage", () => {
  const lending = byTitle("Aave").position;

  it("uses an exclusive upper tick and an inclusive upper bin", () => {
    const state = (current?: number, bin_step_bps?: number, liquidity = "2") =>
      positionState({
        ...lending,
        kind: "concentrated",
        range: { lower: -12, upper: -5, current, bin_step_bps, liquidity },
      })?.text;
    expect(state(-13)).toBe("Below range");
    expect(state(-12)).toBe("In range");
    expect(state(-5)).toBe("Above range");
    expect(state(-5, 4)).toBe("In range");
    expect(state(-4, 4)).toBe("Above range");
    expect(state(-7, 4, "0")).toBe("No liquidity");
    expect(state()).toBeUndefined();
  });

  it.each(["mainnet", "testnet"])(
    "keeps account funds, open risk and net worth separate on %s",
    (network) => {
      const location = { package: "example/service", name: "Service", network };
      const wallet = response.wallets[0]!;
      const trade = {
        ...lending,
        chain: undefined,
        contract: undefined,
        account: "7",
        location,
        package: location.package,
        key: `service:example:service:${network}/7/opaque/${wallet.wallet}`,
        kind: "perp",
        id: null,
        name: null,
        legs: [
          {
            ...lending.legs[0]!,
            role: "short",
            asset: "eth",
            symbol: "ETH",
            amount: 2.5,
            sign: 0,
            usd: null,
            icon: "token:eth",
            raw: "2.5",
          },
        ],
        usd: null,
        known_usd: 0,
        perp: {
          market: "ETH",
          side: "short" as const,
          size: 2.5,
          size_usd: 300,
          collateral_usd: 30,
          unrealized_pnl_usd: -2.5,
          entry_usd: 119,
          mark_usd: 120,
          liquidation_usd: null,
        },
      };
      const counted = network === "mainnet" ? 86.25 : null;
      const data: PortfolioResponse = {
        wallets: [
          {
            ...wallet,
            services: [
              {
                location,
                coverage: "full",
                updated_at: 100,
                accounts: [
                  {
                    id: "7",
                    label: "Unified",
                    equity_usd: "86.25",
                    available_usd: "56.25",
                    usd: counted,
                    unpriced: 0,
                    holdings: [
                      {
                        id: "a",
                        asset: "usdc",
                        icon: "token:usdc-r123456789abc",
                        symbol: "USDC",
                        amount: "88.75",
                        available: null,
                      },
                      {
                        id: "b",
                        asset: null,
                        symbol: "USDC",
                        amount: "1",
                        available: null,
                      },
                    ],
                  },
                ],
              },
            ],
            packages: [
              {
                package: location.package,
                name: location.name,
                positions: [trade],
              },
            ],
          },
        ],
      };
      expect(positionNetwork(trade)).toBe(serviceKey(location));
      expect(chainValues(data, FIXTURE_WALLETS, "all")).toContainEqual({
        chain: serviceKey(location),
        location,
        usd: counted ?? 0,
      });
      const selected = portfolioView(data, FIXTURE_WALLETS, {
        ...all,
        chain: serviceKey(location),
      });
      expect(selected.net).toBe(counted ?? 0);
      const common = {
        package: location.package,
        network,
        owner: wallet.wallet,
      };
      const risk = {
        ...common,
        kind: "asset" as const,
        label: "2.5 ETH short",
        icon: "token:eth",
        asset: "eth",
        symbol: "ETH",
        usage: "position",
        position: trade.key,
      };
      const collateral = {
        ...common,
        kind: "asset" as const,
        label: "USDC",
        icon: "token:usdc",
        asset: "usdc",
        symbol: "USDC",
      };
      const resolve = (target: Parameters<typeof resolveHolding>[0]) =>
        resolveHolding(target, selected, selected.accounts);
      expect(resolve(risk).position?.position.key).toBe(trade.key);
      expect(
        resolve({
          ...risk,
          position: undefined,
          icon: "token:eth-r2",
          account: "7",
        }).position?.position.key,
      ).toBe(trade.key);
      expect(resolve({ ...risk, account: "8" }).position).toBeUndefined();
      expect(resolve({ ...collateral, account: "8" }).token).toBeUndefined();
      expect(resolve({ ...risk, position: "closed" }).position).toBeUndefined();
      expect(
        resolve({ ...risk, position: undefined, asset: "other" }).position,
      ).toBeUndefined();
      expect(resolve({ ...collateral, usage: "position" }).tokens).toHaveLength(
        0,
      );
      expect(resolve(collateral).token).toBe(selected.tokens[0]);
      expect(
        resolve({ ...collateral, asset: undefined }).token,
      ).toBeUndefined();
      expect(
        resolve({ ...collateral, owner: "someone-else" }).places,
      ).toHaveLength(0);
      expect(
        resolve({ ...collateral, network: "other" }).token,
      ).toBeUndefined();
      const account = {
        ...common,
        kind: "account" as const,
        account: "7",
        label: "Account",
      };
      expect(resolve(account).places).toHaveLength(1);
      expect(resolve({ ...account, account: "8" }).places).toHaveLength(0);
      expect(selected.tokens).toHaveLength(2);
      expect(selected.tokens[0]?.serviceRows[0]?.token.amount).toBe(88.75);
      expect(selected.tokens[0]?.icon).toBe("token:usdc-r123456789abc");
      expect(groupDeployments(selected.tokens[0]!)).toEqual([]);
      expect(selected.positions).toHaveLength(1);
      expect(selected.positions[0]?.accountLabel).toBe("Unified");
      expect(pickerPositions(selected.positions, "Service")).toHaveLength(1);
      expect(pickerTokens(selected.tokens, "USDC")).toEqual([]);
      expect(selected.unpriced).toBe(0);
      expect(perpSize(trade.perp)).toBe("2.5 ETH");
      expect(perpLeverage(trade.perp)).toBe(10);
      expect(positionTitle(trade)).toBe("ETH short");
      expect(positionAmount(trade)).toContain("30.00");
      expect(positionVerbs(trade)).toEqual(["Exit"]);
      expect(
        portfolioView(data, FIXTURE_WALLETS, { ...all, chain: "eip155:1" })
          .positions,
      ).toHaveLength(0);
      const total = portfolioView(data, FIXTURE_WALLETS, all);
      const original = portfolioView(
        { wallets: [{ ...wallet, packages: [] }] },
        FIXTURE_WALLETS,
        all,
      );
      expect(total.net).toBeCloseTo(original.net + (counted ?? 0));
      const held = total.tokens.find((g) => g.group === "usdc");
      if (network === "testnet") expect(held?.serviceRows.length ?? 0).toBe(0);
      else expect(held?.serviceRows.length).toBe(1);
    },
  );

  it.each([12.5, 0, -0.5])(
    "counts only the trade's equity of %s even with no price for the underlying",
    (usd) => {
      const totals: PositionBreakdown = new Map();
      const trade = {
        ...lending,
        name: null,
        kind: "perp",
        usd,
        known_usd: usd,
        legs: [
          {
            ...lending.legs[0],
            role: "short",
            sign: 0,
            symbol: "BTC",
            usd: null,
          },
        ],
        perp: {
          market: "BTC",
          side: "short" as const,
          size: 2,
          size_usd: 100,
          collateral_usd: 20,
          equity_usd: usd,
          entry_usd: 50,
          mark_usd: 52,
          liquidation_usd: null,
        },
      };
      expect(positionTitle(trade)).toBe("BTC short");
      expect(positionState(trade)?.text).toBe("5.00× leverage");
      const { assets, debt, dust } = addPosition(totals, trade);
      expect(assets - debt).toBe(usd);
      expect(dust).toBe(false);
      expect([...totals]).toEqual([["in perps", { usd, partial: false }]]);
    },
  );

  it("reads a perp with only a collateral leg, claiming nothing unknown", () => {
    const trade = {
      ...lending,
      kind: "perp",
      name: "XAU/USD short",
      usd: null,
      known_usd: 20,
      legs: [{ ...lending.legs[0], role: "collateral", usd: 20 }],
      perp: {
        market: "XAU/USD",
        side: "short" as const,
        size: 0.05,
        size_usd: null,
        collateral_usd: 20,
        entry_usd: null,
        mark_usd: null,
        liquidation_usd: null,
      },
    };
    expect(positionTitle(trade)).toBe("XAU/USD short");
    expect(perpSize(trade.perp)).toBe("0.05 XAU");
    expect(perpSize({ ...trade.perp, size: null })).toBeNull();
    expect(perpLeverage(trade.perp)).toBeNull();
    expect(positionAmount(trade)).toBe("–");
  });

  it("titles by the API's name, never with the chain", () => {
    expect(positionTitle({ ...lending, name: "Aave V3 Pool" })).toBe(
      "Aave V3 Pool",
    );
    const vault = view.positions.find(
      (row) => row.position.kind === "vault",
    )!.position;
    expect(positionTitle({ ...vault, name: "Steakhouse USDC" })).toBe(
      "Steakhouse USDC",
    );
  });

  it("shows the protocol's health factor over debt to supply", () => {
    const health = { debt: true, debt_to_supply: 0.3, factor: 1.6425 };
    expect(positionState({ ...lending, health })).toEqual({
      text: "Health 1.64",
      tone: "success",
    });
    const tone = (factor: number) =>
      positionState({ ...lending, health: { ...health, factor } })?.tone;
    expect([tone(1.5), tone(1.49), tone(1.1), tone(1.09)]).toEqual([
      "success",
      "warning",
      "warning",
      "danger",
    ]);
  });

  it("names a failed package in the coverage line", () => {
    const chain = view.chains[0]!;
    const summary = coverageSummary([
      {
        ...chain,
        coverage: "full",
        packages: [
          {
            package: "aomi/morpho",
            name: "Morpho",
            coverage: "failed",
            note: "RPC timeout",
          },
        ],
      },
    ]);
    expect(summary.text).toBe("Morpho on Ethereum failed");
    expect(summary.tone).toBe("danger");
  });
});

describe("claimable", () => {
  const leg = (
    role: string,
    usd: number | null,
    state?: "ready" | "waiting",
  ) => ({
    role,
    asset: "0x1",
    symbol: "X",
    icon: null,
    decimals: 18,
    raw: "1",
    amount: 1,
    usd,
    sign: 1,
    state,
  });

  it("sums priced rewards, ready claims and fees; never waiting claims", () => {
    const position = {
      ...view.positions[0]!.position,
      legs: [
        leg("reward", 12.5),
        leg("claimable", 100, "ready"),
        leg("claimable", 40),
        leg("claimable", 1_000, "waiting"),
        leg("fees", 0.5),
        leg("reward", null),
        leg("supplied", 5_000),
      ],
    };
    const totals: PositionBreakdown = new Map();
    addPosition(totals, position);
    expect(totals.get("claimable")).toEqual({ usd: 153, partial: true });
    expect(totals.get("pending")?.usd).toBe(1000);
  });

  it("separates pool fees, marked equity and outcomes from non-valued facts", () => {
    const totals: PositionBreakdown = new Map();
    const position = view.positions[0]!.position;
    addPosition(totals, {
      ...position,
      kind: "pool-share",
      legs: [
        leg("underlying", 12),
        leg("fees", 4),
        { ...leg("held", 12), sign: 0 },
      ],
    });
    addPosition(totals, {
      ...position,
      kind: "perp",
      legs: [
        leg("underlying", 9),
        { ...leg("collateral", 8), sign: 0 },
        { ...leg("long", 300), sign: 0 },
      ],
    });
    addPosition(totals, {
      ...position,
      kind: "contingent",
      legs: [leg("outcome", 3)],
    });
    expect(totals.get("in pools")?.usd).toBe(12);
    expect(totals.get("claimable")?.usd).toBe(4);
    expect(totals.get("in perps")?.usd).toBe(9);
    expect(totals.get("in outcomes")?.usd).toBe(3);
  });

  it("totals the view: the Lido ready claim and the range's fees", () => {
    expect(formatUsd(view.breakdown.get("claimable")!.usd)).toBe("$1,453.11");
    const safe = portfolioView(response, FIXTURE_WALLETS, {
      wallet: "fixture:safe",
      chain: "all",
    });
    expect(safe.breakdown.has("claimable")).toBe(false);
  });
});

describe("positions across wallets", () => {
  const aave = byTitle("Aave");
  const second = {
    ...aave,
    wallet: FIXTURE_WALLETS[1]!,
    address: FIXTURE_WALLETS[1]!.addresses[0]!,
    position: { ...aave.position, key: "second" },
  };

  it("only joins the same market, preserving each wallet's exact position", () => {
    const [market] = positionGroups([aave, second]);
    expect(market!.wallets).toEqual([aave, second]);
    expect(market!.usd).toBe(11961.7);
    expect(positionTotals(market!.wallets)).toEqual({
      supplied: 15661.54,
      borrowed: 3699.84,
      claimable: 0,
    });
    expect(market!.legs[0]!.raw).toBe("10770020764522356736");
    expect(aave.position.legs[0]!.raw).toBe("5385010382261178368");
    for (const change of [
      { chain: "eip155:8453" },
      { contract: "other" },
      { id: "other" },
    ]) {
      expect(
        positionGroups([
          aave,
          { ...second, position: { ...second.position, ...change } },
        ]),
      ).toHaveLength(2);
    }
    const claim = byTitle("stETH to claim");
    expect(
      positionGroups([
        claim,
        { ...second, position: { ...claim.position, key: "another claim" } },
      ]),
    ).toHaveLength(2);
  });

  it("does not turn a missing debt price into zero or a partial group value", () => {
    const debt = second.position.legs.find((leg) => leg.role === "borrowed")!;
    const rows = [
      aave,
      {
        ...second,
        position: {
          ...second.position,
          usd: null,
          legs: [{ ...debt, usd: null }],
        },
      },
    ];
    const [market] = positionGroups(rows);
    expect(market!.usd).toBeNull();
    expect(market!.legs.find((leg) => leg.role === "borrowed")!.usd).toBeNull();
    expect(positionTotals(rows).borrowed).toBeNull();
    expect(formatUsd(positionTotals(view.positions).claimable!)).toBe(
      "$1,453.11",
    );
  });
});

describe("tokens across chains and wallets", () => {
  const group = (id: string) => view.tokens.find((g) => g.group === id)!;

  it("joins a native coin across chains and wallets by its group", () => {
    const eth = group("eth");
    expect(eth.symbol).toBe("ETH");
    expect(eth.name).toBe("Ether");
    expect(formatUsd(eth.usd!)).toBe("$1,899.11");
    expect(eth.chains.map((held) => held.chain)).toEqual([
      "eip155:8453",
      "eip155:42161",
      "eip155:1",
    ]);
    expect(eth.wallets.map((held) => held.wallet.name)).toEqual([
      "Safe",
      "MetaMask",
      "Trading wallet",
    ]);
    expect(eth.price?.change_24h).toBe(-1.02);
  });

  it("keeps WETH apart from ETH; joins USDC across two wallets", () => {
    expect(group("weth").chains).toHaveLength(1);
    expect(group("weth").rows.every((r) => r.token.symbol === "WETH")).toBe(
      true,
    );
    const usdc = group("usdc");
    expect(usdc.chains.map((held) => held.chain)).toEqual([
      "eip155:8453",
      "eip155:1",
    ]);
    expect(usdc.wallets).toHaveLength(2);
    expect(usdc.amount).toBeCloseTo(3216.25, 1);
  });

  it("counts a holding under a cent in the total, never as a chain", () => {
    const eth = group("eth");
    expect(eth.dust).toBe(1);
    expect(eth.rows).toHaveLength(4);
    expect(eth.chains.some((held) => held.chain === "eip155:10")).toBe(false);
  });

  const row = (
    token: Partial<TokenRow["token"]>,
    wallet = FIXTURE_WALLETS[0]!,
  ): TokenRow => ({
    token: {
      chain: "eip155:1",
      address: "native",
      symbol: "ETH",
      name: "Ether",
      group: "eth",
      decimals: 18,
      raw: "1",
      amount: 1,
      usd: 1,
      price: null,
      icon: null,
      ...token,
    },
    wallet,
    address: wallet.addresses[0]!,
  });

  it("applies dust and not priced to the joined total", () => {
    const groups = tokenGroups([
      row({ usd: 0.004 }),
      row({ usd: 0.004, chain: "eip155:8453" }),
      row({ group: "x", symbol: "X", usd: null }),
      row({ group: "y", symbol: "Y", usd: 5 }),
    ]);
    expect(groups.map((g) => g.symbol)).toEqual(["Y", "ETH", "X"]);
    expect(groups[1]!.usd).toBeCloseTo(0.008);
    expect(groups[2]!.usd).toBeNull();
    const dusty = portfolioView(
      {
        wallets: [
          {
            ...response.wallets[0]!,
            tokens: {
              valued: [
                row({ usd: 0.004 }).token,
                row({ usd: 0.004, chain: "eip155:8453" }).token,
              ],
              unverified: [],
              suspected_spam: [],
            },
            packages: [],
          },
        ],
      },
      FIXTURE_WALLETS,
      all,
    );
    expect(dusty.tokens).toHaveLength(0);
    expect(dusty.dust).toBe(1);
    // The sheet lists the dust it counts.
    expect(dusty.dustTokens.map((g) => g.symbol)).toEqual(["ETH"]);
  });

  it("joins nothing for a token without a group", () => {
    const groups = tokenGroups([
      row({ group: "", address: "0xa" }),
      row({ group: "", address: "0xb" }),
    ]);
    expect(groups).toHaveLength(2);
  });
});

describe("chain filter", () => {
  it("lists chains holding value in the wallet filter, largest first", () => {
    const chains = chainValues(response, FIXTURE_WALLETS, "all");
    expect(chains.map((chain) => chain.chain)).toEqual([
      "eip155:8453",
      "eip155:1",
      "solana:mainnet-beta",
      "eip155:42161",
    ]);
    expect(formatUsd(chains[0]!.usd)).toBe("$66,445.49");
    // Optimism holds $0.003: not a chain with value.
    expect(chains.some((chain) => chain.chain === "eip155:10")).toBe(false);
    expect(
      chainValues(response, FIXTURE_WALLETS, "fixture:safe").map(
        (chain) => chain.chain,
      ),
    ).toEqual(["eip155:8453"]);
  });
});

describe("show all", () => {
  it("hides what follows the first items and sums exactly that", () => {
    const usd = (row: (typeof view.positions)[number]) =>
      positionValue(row.position);
    const tiles = shownSplit(view.positions, FIRST_SHOWN.cards.positions, usd);
    expect(tiles.first).toHaveLength(3);
    expect(tiles.rest).toHaveLength(4);
    expect(formatUsd(tiles.usd!)).toBe("$15,304.64");
    // An unpriced item counts in N and adds nothing to the value.
    const split = shownSplit([5, null, 2], 1, (n) => n);
    expect(split.rest).toEqual([null, 2]);
    expect(split.usd).toBe(2);
    expect(shownSplit([5, null], 1, (n) => n).usd).toBeNull();
    expect(shownSplit([1, 2], 6, (n) => n).rest).toEqual([]);
  });
});

describe("wallet names", () => {
  it("names a wallet by its name, a watched address by its address", () => {
    expect(walletTitle(FIXTURE_WALLETS[0]!)).toBe("MetaMask");
    const watched = walletOf(
      "0xd6d4bc4c6d1d1d0a8b59fe8b5f2b2f1a8e4ba820",
      FIXTURE_WALLETS,
    );
    expect(watched.name).toBeUndefined();
    expect(walletTitle(watched)).toBe("0xd6D4…a820");
  });
});

describe("stages landing", () => {
  const wallet = response.wallets[0]!;

  it("keeps rows in value order as a later stage adds a bigger one", () => {
    const first = portfolioView(response, [], { wallet: "all", chain: "all" });
    const top = first.tokens[0]!;
    const big = {
      ...wallet.tokens.valued[0]!,
      address: "0x00000000000000000000000000000000000c0ffe",
      group: "eip155:1/0x00000000000000000000000000000000000c0ffe",
      symbol: "BIG",
      usd: (top.usd ?? 0) + 1_000_000,
    };
    const later: PortfolioResponse = {
      wallets: [
        {
          ...wallet,
          tokens: { ...wallet.tokens, valued: [...wallet.tokens.valued, big] },
        },
        ...response.wallets.slice(1),
      ],
    };
    const next = portfolioView(later, [], { wallet: "all", chain: "all" });
    expect(next.tokens[0]!.usd).toBe(big.usd);
    const usd = next.tokens.flatMap((group) => group.usd ?? []);
    expect(usd).toEqual([...usd].sort((a, b) => b - a));
    // Every row shown before is still there.
    for (const group of first.tokens)
      expect(next.tokens.some((g) => g.group === group.group)).toBe(true);
  });

  it("counts a chain in its first stages as reading, not one in the background", () => {
    const chain = wallet.chains[0]!;
    const at = (stage: "known" | "first_page" | "rest" | "done") => ({
      ...chain,
      coverage: "partial" as const,
      stage,
      checking: stage === "rest" ? 4 : undefined,
    });
    expect(chainReading(at("known"))).toBe(true);
    expect(chainReading(at("first_page"))).toBe(true);
    expect(chainReading(at("rest"))).toBe(false);
    expect(chainReading(at("done"))).toBe(false);
    expect(tokensChecking([at("rest"), at("rest"), at("done")])).toBe(8);
  });
});

describe("selected observations", () => {
  it("keeps the oldest selected position and quote independent of recent scans and other wallets", () => {
    const position = byTitle("Aave").position;
    const token = view.tokens[0]!.rows[0]!.token;
    const wallet = response.wallets[0]!;
    const chain = wallet.chains.find(
      (candidate) => candidate.chain === position.chain,
    )!;
    const selected = portfolioView(
      {
        wallets: [
          {
            ...wallet,
            updated_at: 999,
            chains: [
              {
                ...chain,
                updated_at: 500,
                hidden_count: 3,
                suspected_spam_count: 60,
                unverified_count: 7,
              },
              { ...chain, chain: "other", updated_at: 2, hidden_count: 99 },
            ],
            tokens: {
              valued: [
                {
                  ...token,
                  chain: chain.chain,
                  updated_at: 400,
                  price: { ...token.price!, observed_at: 280 },
                },
              ],
              unverified: [],
              suspected_spam: [],
            },
            packages: [
              {
                ...wallet.packages[0]!,
                positions: [
                  {
                    ...position,
                    updated_at: 250,
                    legs: position.legs.map((leg) => ({
                      ...leg,
                      price: { ...token.price!, observed_at: 100 },
                    })),
                  },
                ],
              },
            ],
          },
          ...response.wallets
            .slice(1)
            .map((other) => ({ ...other, updated_at: 10 })),
        ],
      },
      FIXTURE_WALLETS,
      { wallet: FIXTURE_WALLETS[0]!.id, chain: chain.chain },
    );
    expect(selected.updatedAt).toBe(250);
    expect(selected.balancesAt).toBe(400);
    expect(selected.quotedAt).toBe(100);
    expect(inventoryCounts(selected.chains)).toEqual({
      hidden: 3,
      unverified: 7,
      spam: 60,
    });
  });

  it("distinguishes Solana address case when matching a wallet", () => {
    const solana = FIXTURE_WALLETS[2]!.addresses[1]!;
    const wallet = walletOf(solana.toLowerCase(), FIXTURE_WALLETS);
    expect(wallet).not.toBe(FIXTURE_WALLETS[2]);
    expect(walletOf(solana, FIXTURE_WALLETS)).toBe(FIXTURE_WALLETS[2]);
  });
});
