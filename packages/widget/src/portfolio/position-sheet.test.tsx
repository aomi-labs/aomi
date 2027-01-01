import { describe, expect, it, vi } from "vitest";
import type {
  PortfolioDetails,
  PortfolioPerp,
  WalletTransaction,
} from "@aomi-labs/client";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { deposit } from "@/test/history";
import { holdings as response } from "@/test/holdings";
import { portfolioView, positionGroups, positionTitle } from "./model";
import { FIXTURE_WALLETS } from "@/test/portfolio";
import { MarketSheet } from "./position-sheet";
import { PositionTile } from "./parts";
import {
  onCapabilityMentionRequest,
  requestCapabilityMention,
} from "@/composer/capability-composer/model";

const noHistory = vi.hoisted(() =>
  vi.fn(async () => ({
    transactions: [] as WalletTransaction[],
    chains: [],
    hidden_spam: 0,
  })),
);
vi.mock("./portfolio-context", () => ({
  usePortfolio: () => ({ transactions: noHistory, updating: false }),
}));

const view = portfolioView(response, FIXTURE_WALLETS, {
  wallet: "all",
  chain: "all",
});
const aave = view.positions.find(
  (row) => positionTitle(row.position) === "Aave",
)!;
const names = new Map<string, string>();

const USDC = aave.position.legs[1]!;
const WETH = aave.position.legs[0]!;
const byPackage = (id: string) =>
  view.positions.find((row) => row.position.package === id)!;

type Row = typeof aave;
function open(
  rows: Row[],
  details: () => Promise<PortfolioDetails> = async () => ({}),
) {
  const onAsk = vi.fn();
  const load = vi.fn(details);
  render(
    <MarketSheet
      group={positionGroups(rows)[0]!}
      names={names}
      details={load}
      wallets={FIXTURE_WALLETS}
      onSeeAll={vi.fn()}
      onAsk={onAsk}
      onClose={vi.fn()}
    />,
  );
  return {
    onAsk,
    load,
    sheet: within(screen.getByTestId("portfolio-position-sheet")),
  };
}
const changed = (row: Row, position: Partial<Row["position"]>): Row => ({
  ...row,
  position: { ...row.position, ...position },
});
const openPosition = (position: Partial<Row["position"]>) =>
  open([changed(aave, { name: null, health: null, ...position })]).sheet;
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const line = (label: string) => screen.getByText(label).parentElement!;
const part = (name: string) => screen.getByRole("region", { name });

describe("position sheet", () => {
  it("names an exchange once, since it is both the protocol and the chain", () => {
    openPosition({
      chain: "service:aomi:hyperliquid:testnet",
      contract: undefined,
      package: "aomi/hyperliquid",
      kind: "perp",
    });
    expect(screen.getAllByText("Hyperliquid Testnet")[0]).toBeVisible();
    expect(screen.queryByText(/^Hyperliquid ·/)).toBeNull();
  });

  it("sends the position's own requests from the footer", () => {
    const { onAsk, sheet } = open([aave]);
    const actions = within(screen.getByTestId("portfolio-sheet-actions"));
    expect(sheet.queryByRole("button", { name: "Withdraw" })).toBeNull();
    for (const name of ["Withdraw", "Repay", "Ask Aomi"])
      fireEvent.click(actions.getByRole("button", { name }));
    expect(onAsk.mock.calls).toEqual([
      [[aave], "Withdraw WETH from", undefined],
      [[aave], "Repay USDC on", undefined],
      [[aave], undefined, undefined],
    ]);
  });

  it("offers only Ask Aomi for tracked positions", () => {
    open([{ ...aave, wallet: { id: "watch", addresses: [aave.address] } }]);
    const actions = screen.getByTestId("portfolio-sheet-actions");
    expect(within(actions).getAllByRole("button")).toHaveLength(1);
  });

  it("folds the technical facts behind More details", () => {
    const sheet = openPosition({ id: "0xabc", block: 123 });
    expect(part("Where you hold it")).toHaveTextContent("MetaMask");
    expect(sheet.queryByText("Updated")).toBeNull();
    click("Details");
    expect(screen.getByText("Updated")).toBeVisible();
    const technical = ["Position ID", "Held as", "Contract", "Source", "Block"];
    for (const name of technical) expect(screen.queryByText(name)).toBeNull();
    click("More details");
    for (const name of technical) expect(screen.getByText(name)).toBeVisible();
    expect(screen.getByText("aEthWETH")).toBeVisible();
  });

  it("opens one wallet of a group and goes back with focus", () => {
    const other = {
      ...changed(aave, { key: "other" }),
      wallet: FIXTURE_WALLETS[1]!,
      address: FIXTURE_WALLETS[1]!.addresses[0]!,
    };
    const { onAsk } = open([aave, other]);
    expect(screen.getByRole("heading", { name: "Supplied" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Health" })).toBeNull();
    expect(screen.queryByText("Liquidated at")).toBeNull();
    expect(screen.getAllByText("50%")).toHaveLength(2);
    click(/^Safe/);
    expect(screen.getByRole("heading", { name: "Health" })).toBeVisible();
    click("Withdraw");
    expect(onAsk).toHaveBeenCalledWith(
      [other],
      "Withdraw WETH from",
      other.wallet.id,
    );
    click("Back to holdings");
    expect(screen.getByRole("button", { name: /^Safe/ })).toHaveFocus();
  });

  it("keeps the history on the only holder when a refresh adds another", async () => {
    const other = {
      ...changed(aave, { key: "other" }),
      wallet: FIXTURE_WALLETS[1]!,
      address: FIXTURE_WALLETS[1]!.addresses[0]!,
    };
    noHistory.mockResolvedValueOnce({
      transactions: [
        { ...deposit, wallet: aave.address },
        { ...deposit, hash: "0x9", wallet: other.address },
      ],
      chains: [],
      hidden_spam: 0,
    });
    const onSeeAll = vi.fn();
    const sheet = (rows: Row[]) => (
      <MarketSheet
        group={positionGroups(rows)[0]!}
        names={names}
        details={async () => ({})}
        wallets={FIXTURE_WALLETS}
        onSeeAll={onSeeAll}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />
    );
    const { rerender } = render(sheet([aave]));
    expect(await screen.findAllByTestId("sheet-history-row")).toHaveLength(2);
    rerender(sheet([aave, other]));
    expect(screen.getAllByTestId("sheet-history-row")).toHaveLength(1);
    click("See all");
    expect(onSeeAll).toHaveBeenCalledWith("Aave", aave.wallet.id);
    // Gone altogether, it is still the one the popup is about.
    rerender(sheet([other]));
    expect(screen.getByText("This wallet no longer holds it")).toBeVisible();
    expect(screen.getAllByTestId("sheet-history-row")).toHaveLength(1);
    click("See all");
    expect(onSeeAll).toHaveBeenLastCalledWith("Aave", aave.wallet.id);
  });
});

describe("lending", () => {
  const rated = (supply?: number, borrow?: number) =>
    changed(aave, {
      legs: [
        { ...WETH, rate: supply },
        { ...USDC, rate: borrow },
        ...aave.position.legs.slice(2),
      ],
    });

  it("shows interest and rates beside each asset, and how safe the loan is", () => {
    open([rated(0.0128403, 0.045375)]);
    expect(line("After interest").parentElement).toHaveTextContent(
      "+$16.61 a year",
    );
    expect(within(part("Supplied")).getByText(/a year/)).toHaveTextContent(
      "+$100.55 a year",
    );
    expect(part("Supplied")).toHaveTextContent("1.28% · +$100.55 a year");
    expect(part("Borrowed")).toHaveTextContent("4.54% · −$83.94 a year");
    expect(within(part("Health")).getByText("1.62")).toHaveClass(
      "text-aomi-success",
    );
    expect(line("Liquidated if WETH hits")).toHaveTextContent("$897.64−38%");
    expect(line("Debt / supply")).toHaveTextContent("23.6%");
  });

  it("says when an asset pays nothing and when its rate is unknown", () => {
    open([rated(0, undefined)]);
    expect(part("Supplied")).toHaveTextContent("No interest");
    expect(part("Borrowed")).toHaveTextContent("Rate not available");
    expect(screen.queryByText("After interest")).toBeNull();
    cleanup();
    const legs = [{ ...WETH, role: "collateral" }, USDC];
    open([changed(aave, { legs })]);
    expect(part("Supplied")).toHaveTextContent("No interest");
  });

  it("does not let an asset under a cent hide the liquidation price", () => {
    const row = rated(0.01, 0.04);
    const crumb = { ...USDC, role: "supplied", sign: 1, usd: 0.0008 };
    const legs = [...row.position.legs, { ...crumb, symbol: "USDT" }];
    open([changed(row, { legs })]);
    expect(screen.queryByText("USDT")).toBeNull();
    expect(line("Liquidated if WETH hits")).toHaveTextContent("$897.64");
    expect(screen.getByText("After interest")).toBeVisible();
  });

  it("gives no liquidation price when two assets' prices could move it", () => {
    const row = rated(0.01, 0.04);
    const legs = [
      ...row.position.legs,
      { ...WETH, asset: "0xb", symbol: "WBTC", rate: 0.002 },
    ];
    open([changed(row, { legs })]);
    expect(screen.queryByText(/Liquidated if/)).toBeNull();
    expect(part("Supplied")).toHaveTextContent("1.00%");
    expect(part("Supplied")).toHaveTextContent("0.20%");
  });

  it.each([
    [0.98, "danger"],
    [1.32, "warning-ink"],
    [5.04, "success"],
  ] as const)("tones a health of %s", (factor, tone) => {
    open([changed(aave, { health: { ...aave.position.health!, factor } })]);
    expect(screen.getByText(factor.toFixed(2))).toHaveClass(
      `text-aomi-${tone}`,
    );
  });

  it("shows neither debt nor health for a supply-only account", () => {
    const row = changed(aave, {
      legs: aave.position.legs.map((leg) =>
        leg.role === "borrowed" ? { ...leg, raw: "0", amount: 0, usd: 0 } : leg,
      ),
      health: { ...aave.position.health!, debt: false },
    });
    render(
      <PositionTile
        group={positionGroups([row])[0]!}
        names={names}
        onOpen={vi.fn()}
        onAsk={vi.fn()}
      />,
    );
    expect(screen.queryByText("No debt")).toBeNull();
    open([row]);
    for (const gone of ["Borrowed", "Health", "Debt / supply", /Liquidated if/])
      expect(screen.queryByText(gone)).toBeNull();
    expect(screen.queryByRole("button", { name: "Repay" })).toBeNull();
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeVisible();
  });
});

describe("a position with a yield", () => {
  const vault = byPackage("aomi/morpho");
  const facts: PortfolioDetails = {
    yield: {
      rate: 0.0328,
      average: 0.033,
      points: [
        [1_795_996_800, 0.031],
        [1_798_502_400, 0.0328],
      ],
    },
    size_usd: 91_300_000,
    available_usd: 84_800_000,
    fee: 0.25,
    manager: "Steakhouse Financial",
    backing: [{ asset: "0xb", symbol: "cbBTC", icon: null, share: 0.82 }],
  };

  it("charts the yield and says what the vault does", async () => {
    const { load } = open([vault], async () => facts);
    expect(
      screen.getByRole("status", { name: "Loading history" }),
    ).toBeInTheDocument();
    expect(await screen.findByTestId("yield-chart")).toBeVisible();
    expect(load.mock.calls).toEqual([[vault.position.key, "30d"]]);
    expect(screen.getByTestId("yield-chart-value")).toHaveTextContent("3.28%");
    expect(screen.getByText("yearly yield, after fees")).toBeVisible();
    expect(screen.getByText("+$2,024")).toBeVisible();
    expect(screen.getByText("61,718 USDC")).toBeVisible();
    expect(line("30d average")).toHaveTextContent("3.30%");
    expect(line("Vault size")).toHaveTextContent("$91.3M");
    expect(line("Free to withdraw")).toHaveTextContent("$84.8M");
    expect(
      screen.getByRole("region", { name: "Lent against" }),
    ).toHaveTextContent("cbBTC82%");
    click("Details");
    expect(line("Run by")).toHaveTextContent("Steakhouse Financial");
    expect(line("Fee")).toHaveTextContent("25% of the yield");
    click("Deposit");
  });

  it.each([
    ["nothing", async () => ({})],
    ["an error", () => Promise.reject(new Error("offline"))],
  ] as const)(
    "shows the assets in the chart's place after %s",
    async (_, answer) => {
      open([vault], answer);
      expect(
        await screen.findByRole("heading", { name: "Deposited" }),
      ).toBeVisible();
      expect(screen.queryByRole("radiogroup")).toBeNull();
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.getAllByText("61,718 USDC")).toHaveLength(1);
      for (const gone of [
        "Earning",
        "30d average",
        "Vault size",
        "Free to withdraw",
        "Lent against",
        "Run by",
        "Fee",
      ])
        expect(screen.queryByText(gone)).toBeNull();
    },
  );

  it("states a yield without a history in figures", async () => {
    open([byPackage("aomi/curve")], async () => ({
      yield: { rate: 0.0184, average: 0.0181, points: [] },
      size_usd: 10_200_000,
    }));
    expect(await screen.findByText("+$304")).toBeVisible();
    expect(line("Yearly yield")).toHaveTextContent("1.84%");
    expect(line("30d average")).toHaveTextContent("1.81%");
    expect(line("Pool size")).toHaveTextContent("$10.2M");
    expect(screen.getByText("63.5%")).toBeVisible();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("keeps the other spans when one has no yield", async () => {
    const load = vi.fn(async (_: string, span: string) =>
      span === "7d" ? {} : facts,
    );
    render(
      <MarketSheet
        group={positionGroups([vault])[0]!}
        names={names}
        details={load}
        wallets={FIXTURE_WALLETS}
        onSeeAll={vi.fn()}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    await screen.findByTestId("yield-chart");
    fireEvent.click(screen.getByRole("radio", { name: "7d" }));
    expect(await screen.findByText("No history for 7 days")).toBeVisible();
    // What the month said still holds, and nothing is loading.
    expect(screen.getByText("Earning")).toBeVisible();
    expect(line("30d average")).toBeVisible();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTestId("yield-chart-value")).toHaveTextContent("%");
    fireEvent.click(screen.getByRole("radio", { name: "30d" }));
    expect(await screen.findByTestId("yield-chart")).toBeVisible();
  });

  it("reads no details for a loan, a range, a claim or a trade", () => {
    for (const id of ["aomi/aave", "aomi/uniswap", "aomi/lido"]) {
      expect(open([byPackage(id)]).load).not.toHaveBeenCalled();
      cleanup();
    }
  });
});

describe("a pool with a range", () => {
  const uniswap = byPackage("aomi/uniswap");
  const range = {
    lower: -204_690,
    upper: -202_030,
    current: -203_490,
    liquidity: "193194129897612",
    fee_ppm: 500,
  };

  it("shows the price, the bounds and what is held beyond them", () => {
    open([changed(uniswap, { range })]);
    expect(screen.getByText("In range")).toHaveClass("text-aomi-success");
    // The sum leads; the tokens are listed once, in their own section.
    expect(screen.getAllByText("Fees to claim")).toHaveLength(2);
    expect(screen.getByText("$1.17")).toBeVisible();
    expect(line("WETH price now")).toHaveTextContent("≈ 1,455.4 USDT");
    expect(line("Min price")).toHaveTextContent("1,290.83−11.31% · all WETH");
    expect(line("Max price")).toHaveTextContent("1,684.18+15.72% · all USDT");
    click("Details");
    expect(line("Pool fee")).toHaveTextContent("0.05%");
    expect(screen.getAllByText("0.3571 WETH")).toHaveLength(1);
    expect(screen.getByText("0.587 USDT")).toBeVisible();
    expect(screen.queryByText(/tick|bin|bps/i)).toBeNull();
  });

  it("warns above the exclusive upper tick", () => {
    open([changed(uniswap, { range: { ...range, current: range.upper } })]);
    expect(screen.getByText("Above range")).toHaveClass(
      "text-aomi-warning-ink",
    );
  });

  it("prices bins exactly", () => {
    open([
      changed(uniswap, {
        range: { ...range, bin_step_bps: 1, fee_ppm: undefined },
      }),
    ]);
    expect(line("WETH price now")).not.toHaveTextContent("≈");
    expect(screen.queryByText("Pool fee")).toBeNull();
  });

  it("shows the assets alone when the pool does not state its prices", () => {
    const legs = uniswap.position.legs.map((leg) => ({
      ...leg,
      decimals: null,
    }));
    open([changed(uniswap, { range, legs })]);
    expect(screen.queryByText("Min price")).toBeNull();
    expect(screen.getByText("0.3571 WETH")).toBeVisible();
  });
});

describe("a claim", () => {
  const lido = byPackage("aomi/lido");

  it("separates what is ready from what waits, with the day it was asked", () => {
    const legs = lido.position.legs.map((leg) =>
      leg.role === "underlying"
        ? {
            ...leg,
            since: Date.UTC(new Date().getFullYear(), 11, 26, 12) / 1000,
          }
        : leg,
    );
    open([changed(lido, { legs })]);
    expect(line("Still waiting").parentElement).toHaveTextContent("$3,697.93");
    expect(screen.getByText("2.543 stETH · asked Dec 26")).toBeVisible();
    expect(screen.getAllByText("0.9985 stETH")).toHaveLength(2);
    click("Details");
    expect(line("Total")).toHaveTextContent("$5,149.87");
  });

  it("leads with the wait when nothing is ready, and invents no date", () => {
    const legs = lido.position.legs.filter((leg) => leg.role === "underlying");
    open([changed(lido, { legs, usd: 3697.93 })]);
    expect(screen.queryByText("Ready to claim")).toBeNull();
    expect(screen.queryByText(/asked/)).toBeNull();
    expect(screen.queryByText("Total")).toBeNull();
    expect(screen.getByText("Still waiting")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Claim" })).toBeNull();
  });
});

describe("a trade", () => {
  const perp = {
    market: "ETH",
    side: "long" as "long" | "short",
    size: 1,
    size_usd: 1541.4,
    collateral_usd: 61.78,
    equity_usd: 64.78,
    entry_usd: 1541.4,
    mark_usd: 1544.4 as number | null,
    liquidation_usd: 1498.62 as number | null,
  };
  const trade = (
    more: Partial<PortfolioPerp> = {},
    position: Partial<Row["position"]> = {},
  ) =>
    changed(aave, {
      chain: "service:aomi:hyperliquid:mainnet",
      package: "aomi/hyperliquid",
      kind: "perp",
      name: "ETH long",
      health: null,
      contract: undefined,
      usd: 64.78,
      known_usd: 64.78,
      perp: { ...perp, ...more },
      legs: [{ ...WETH, role: "long", symbol: "ETH", sign: 0, usd: 1544.4 }],
      ...position,
    });

  it("shows equity, size, margin, prices and the way to liquidation", () => {
    open([
      {
        ...trade({
          margin_mode: "isolated",
          funding_day_usd: -0.4633,
          funding_usd: -0.12,
        }),
        free: {
          ...view.tokens.find((group) => group.symbol === "USDC")!.rows[0]!
            .token,
          amount: 280.8,
        },
      },
    ]);
    expect(screen.getByText("Long")).toBeVisible();
    expect(screen.getByText("24.95×")).toBeVisible();
    expect(screen.getByText("$64.78")).toBeVisible();
    expect(screen.getByText("+$3.00")).toBeVisible();
    expect(screen.getByText("(+4.86%)")).toBeVisible();
    expect(line("Position size")).toHaveTextContent("$1,541.401 ETH");
    expect(line("Collateral")).toHaveTextContent("$61.78Isolated");
    expect(line("Mark price")).toHaveTextContent("$1,544.40");
    expect(screen.getByText("3% below mark")).toBeVisible();
    expect(line("Now")).toHaveTextContent("Now−$0.46 a day");
    expect(screen.getByText("−$0.46")).toHaveClass("text-aomi-danger");
    expect(line("Paid so far")).toHaveTextContent("−$0.12");
    expect(line("Exchange")).toHaveTextContent("Hyperliquid");
    expect(line("Free on exchange")).toHaveTextContent("280.8 USDC");
    for (const gone of [/What if/, /leverage/, "More details", "Network"])
      expect(screen.queryByText(gone)).toBeNull();
  });

  it("reads positive funding as received", () => {
    open([trade({ funding_day_usd: 0.004, funding_usd: 1.5 })]);
    expect(screen.getByText("+$0.004")).toHaveClass("text-aomi-success");
    expect(line("Received so far")).toHaveTextContent("+$1.50");
    expect(screen.queryByText("Paid so far")).toBeNull();
  });

  it("leaves out everything the exchange does not state", () => {
    open([
      trade({ mark_usd: null, liquidation_usd: null, collateral_usd: null }),
    ]);
    for (const gone of [
      "Funding",
      "Collateral",
      "Net P&L",
      "Mark price",
      "Est. liquidation price",
      "Free on exchange",
      /Isolated|Cross/,
    ])
      expect(screen.queryByText(gone)).toBeNull();
    expect(line("Entry price")).toHaveTextContent("$1,541.40");
    expect(
      screen.getByTestId("portfolio-position-sheet").textContent,
    ).not.toMatch(/NaN|[–—]/);
  });

  it("measures a short's liquidation above the mark", () => {
    open([
      trade({
        side: "short",
        mark_usd: 51,
        liquidation_usd: 59,
        equity_usd: 60,
      }),
    ]);
    expect(screen.getByText("Short")).toBeVisible();
    expect(screen.getByText("15.7% above mark")).toBeVisible();
    expect(screen.getByText("−$1.78")).toBeVisible();
  });

  it("falls back to the legs of a trade without dollar amounts", () => {
    open([
      trade(
        { side: "short", size_usd: null, collateral_usd: null },
        {
          usd: null,
          known_usd: 100,
          legs: [
            { ...USDC, role: "collateral", sign: 1, usd: 100 },
            { ...WETH, role: "short", sign: 0, amount: 1, usd: 2000 },
          ],
        },
      ),
    ]);
    expect(screen.getByText("1 WETH · Short")).toBeVisible();
    expect(
      screen.getByText(/Excluded from net worth.*Collateral is \$100\.00/),
    ).toBeVisible();
  });

  it("names the market on the tile and keeps the bridged token in the details", () => {
    const row = trade(
      {},
      {
        chain: "eip155:8453",
        legs: [{ ...WETH, role: "long", sign: 0, symbol: "ETH.portal" }],
      },
    );
    const tile = render(
      <PositionTile
        group={positionGroups([row])[0]!}
        names={names}
        onOpen={vi.fn()}
        onAsk={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Open ETH long" })).toBeVisible();
    expect(screen.queryByText(/portal/)).toBeNull();
    tile.unmount();
    open([row]);
    click("More details");
    expect(line("Underlying token")).toHaveTextContent("ETH.portal");
  });
});

describe("position tile", () => {
  it("opens from a tile; the tile's quiet Ask does not open it", () => {
    const onOpen = vi.fn();
    const onAsk = vi.fn();
    render(
      <PositionTile
        group={positionGroups([aave])[0]!}
        names={names}
        onOpen={onOpen}
        onAsk={onAsk}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ask about Aave" }));
    expect(onAsk).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open Aave" }));
    expect(onOpen).toHaveBeenCalledOnce();
  });
});

describe("a request for a new chat", () => {
  it("waits for that chat's composer", () => {
    const frame = {};
    const request = { kind: "position" as const, id: "k", thread: "new" };
    const old = vi.fn(
      (next: { thread?: string }) => next.thread === "old-thread",
    );
    const stopOld = onCapabilityMentionRequest(frame, old);
    requestCapabilityMention(request, frame);
    expect(old).toHaveBeenCalledOnce();
    stopOld();
    const fresh = vi.fn((next: { thread?: string }) => next.thread === "new");
    onCapabilityMentionRequest(frame, fresh);
    expect(fresh).toHaveBeenCalledWith(request);
    const later = vi.fn(() => true);
    onCapabilityMentionRequest(frame, later);
    expect(later).not.toHaveBeenCalled();
  });
});
