import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { holdings as response } from "@/test/holdings";
import { portfolioView, positionGroups, positionTitle } from "./model";
import { FIXTURE_WALLETS } from "@/test/portfolio";
import { MarketSheet } from "./position-sheet";
import { PositionTile } from "./parts";
import {
  onCapabilityMentionRequest,
  requestCapabilityMention,
} from "@/composer/capability-composer/model";

const view = portfolioView(response, FIXTURE_WALLETS, {
  wallet: "all",
  chain: "all",
});
const aave = view.positions.find(
  (row) => positionTitle(row.position) === "Aave",
)!;
const names = new Map<string, string>();

/** A window wide enough for two columns. */
function widen() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(min-width: 768px)",
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}
afterEach(() => vi.unstubAllGlobals());

describe("position sheet", () => {
  function openPosition(overrides: Partial<typeof aave.position>) {
    const row = {
      ...aave,
      position: { ...aave.position, name: null, health: null, ...overrides },
    };
    render(
      <MarketSheet
        group={positionGroups([row])[0]!}
        names={names}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    return within(screen.getByTestId("portfolio-position-sheet"));
  }

  it("shows assets, health and details together on a wide screen", () => {
    widen();
    const sheet = openPosition({ health: aave.position.health });
    expect(sheet.queryByRole("group", { name: "Position" })).toBeNull();
    for (const name of ["Supplied", "Borrowed", "Health", "Details"])
      expect(sheet.getByRole("heading", { name })).toBeVisible();
    expect(sheet.getByText("1.62")).toBeVisible();
    expect(sheet.getByText("aEthWETH")).toBeVisible();
    expect(sheet.getAllByText("MetaMask")).toHaveLength(1);
  });

  it("folds technical facts on a wide screen and lists them all on a phone", () => {
    const technical = ["Position ID", "Source", "Block", "Oldest quote"];
    const position = {
      id: "0xabc",
      block: 123,
      legs: aave.position.legs.map((leg) => ({
        ...leg,
        price: {
          usd: 1,
          source: "defillama",
          basis: "market",
          observed_at: 10,
          change_24h: null,
        },
      })),
    };
    const phone = openPosition(position);
    fireEvent.click(phone.getByRole("button", { name: "Details" }));
    expect(phone.queryByRole("button", { name: "More details" })).toBeNull();
    for (const name of technical) expect(phone.getByText(name)).toBeVisible();
    cleanup();
    widen();
    const sheet = openPosition(position);
    for (const name of ["Network", "Protocol", "Held as", "Updated"])
      expect(sheet.getByText(name)).toBeVisible();
    for (const name of technical) expect(sheet.queryByText(name)).toBeNull();
    fireEvent.click(sheet.getByRole("button", { name: "More details" }));
    for (const name of technical) expect(sheet.getByText(name)).toBeVisible();
  });

  it("shows a range with its assets and fees on a wide screen", () => {
    widen();
    const leg = { ...aave.position.legs[0]!, role: "underlying", decimals: 6 };
    const sheet = openPosition({
      kind: "concentrated",
      range: { lower: -10, upper: 10, current: 0, liquidity: "5" },
      legs: [
        leg,
        { ...leg, asset: "USDC", symbol: "USDC" },
        { ...leg, role: "fees" },
      ],
    });
    expect(sheet.getByText("Token mix")).toBeVisible();
    expect(sheet.getByRole("heading", { name: /^Claimable/ })).toBeVisible();
    expect(sheet.getByText("Protocol")).toBeVisible();
    expect(sheet.getByText("In range")).toBeVisible();
  });

  it("switches only the left column of a wide perpetual to What if", () => {
    widen();
    const sheet = openPosition(solShort().position);
    expect(sheet.getByText("Est. liquidation price")).toBeVisible();
    expect(sheet.queryByRole("button", { name: "Details" })).toBeNull();
    fireEvent.click(sheet.getByRole("button", { name: "What if" }));
    expect(sheet.getByRole("slider")).toBeVisible();
    expect(sheet.queryByText("Est. liquidation price")).toBeNull();
    expect(sheet.getByText("Protocol")).toBeVisible();
  });

  it("opens one wallet of a wide group and goes back with focus", () => {
    widen();
    const other = {
      ...aave,
      wallet: FIXTURE_WALLETS[1]!,
      address: FIXTURE_WALLETS[1]!.addresses[0]!,
      position: { ...aave.position, key: "other" },
    };
    render(
      <MarketSheet
        group={positionGroups([aave, other])[0]!}
        names={names}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { name: "Supplied" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /^Safe/ }));
    expect(screen.getByRole("heading", { name: "Health" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Back to holdings" }));
    expect(screen.getByRole("button", { name: /^Safe/ })).toHaveFocus();
  });

  it("keeps the empty side of a one-sided range in pool price order", () => {
    const base = {
      ...aave.position.legs[0]!,
      role: "underlying",
      symbol: "SOL",
      decimals: 9,
      raw: "0",
      amount: 0,
      usd: 0,
    };
    const sheet = openPosition({
      kind: "concentrated",
      range: {
        lower: -10,
        upper: 0,
        current: 0,
        liquidity: "5",
        bin_step_bps: 4,
      },
      legs: [
        base,
        {
          ...base,
          symbol: "USDC",
          asset: "USDC",
          decimals: 6,
          raw: "5000000",
          amount: 5,
          usd: 5,
        },
      ],
    });
    fireEvent.click(sheet.getByRole("button", { name: "In range" }));
    expect(sheet.getByText("Current SOL price")).toBeVisible();
    expect(sheet.getByText("1,000 USDC")).toBeVisible();
    expect(sheet.getByText("1,000")).toBeVisible();
    expect(sheet.getByText("Token mix")).toBeVisible();
    expect(sheet.queryByText(/swap fees|your range/)).toBeNull();
    expect(sheet.getByText("100%")).toBeVisible();
    expect(sheet.getByText("0%")).toBeVisible();
    expect(sheet.queryByText(/tick|bin|bps/i)).toBeNull();
  });

  it("warns at the exclusive upper tick without suggesting a zero move", () => {
    const leg = { ...aave.position.legs[0]!, role: "underlying", decimals: 6 };
    const sheet = openPosition({
      kind: "concentrated",
      range: { lower: -10, upper: 0, current: 0, liquidity: "5" },
      legs: [leg, { ...leg, asset: "USDC", symbol: "USDC" }],
    });
    expect(sheet.getByRole("button", { name: "Above range" })).toBeVisible();
    expect(sheet.getByText(/below the upper price/)).toHaveClass(
      "bg-aomi-warning-tint",
    );
    expect(sheet.queryByText(/would need to/)).toBeNull();
  });

  it("handles missing pool metadata without exposing raw indices", () => {
    const sheet = openPosition({
      kind: "concentrated",
      range: { lower: -15, upper: 2, liquidity: "7" },
    });
    fireEvent.click(sheet.getByRole("button", { name: "Range" }));
    expect(sheet.getByText(/Price range unavailable/)).toBeVisible();
    expect(sheet.queryByText(/tick|bin/i)).toBeNull();
    expect(sheet.queryByText(/ per /)).toBeNull();
  });

  it("shows a vault's deposit without repeating it as shares", () => {
    const leg = {
      ...aave.position.legs[0]!,
      symbol: "USDC",
      role: "underlying",
      amount: 11,
      raw: "11000000",
      usd: 11,
      sign: 1,
    };
    const sheet = openPosition({
      kind: "vault",
      usd: 11,
      legs: [
        leg,
        {
          ...leg,
          role: "held",
          symbol: "jlUSDC",
          sign: 0,
          amount: 10,
          raw: "10000000",
          usd: null,
        },
      ],
    });
    expect(sheet.getByText("11 USDC")).toBeVisible();
    expect(sheet.queryByText(/jlUSDC/)).toBeNull();
  });

  it("distinguishes venue size, equity and estimated liquidation on a short", () => {
    const sheet = openPosition({
      kind: "perp",
      usd: 18,
      perp: {
        market: "SOL",
        side: "short",
        size: 2,
        size_usd: 100,
        collateral_usd: 20,
        equity_usd: 18,
        entry_usd: 50,
        mark_usd: 51,
        liquidation_usd: 59,
      },
      legs: [
        {
          ...aave.position.legs[0]!,
          role: "short",
          symbol: "SOL",
          sign: 0,
          usd: 102,
        },
      ],
    });
    expect(sheet.getByText("Position equity")).toBeVisible();
    expect(sheet.getByText("$100.00")).toBeVisible();
    expect(sheet.queryByText("$102.00")).toBeNull();
    expect(sheet.queryByText("Held on")).toBeNull();
    expect(sheet.queryByRole("button", { name: "Margin" })).toBeNull();
    expect(sheet.getByText("15.7% above mark")).toBeVisible();
    expect(sheet.getByText("(−10.00%)")).toBeVisible();
    expect(sheet.getByText("-$2.00")).toBeVisible();
    expect(sheet.getByText("$59.00")).toBeVisible();
    expect(sheet.getByText("$51.00")).toBeVisible();
  });

  it("shows a venue's own market without a long or short leg or a mark", () => {
    const sheet = openPosition({
      kind: "perp",
      name: "XAU/USD short",
      icon: null,
      usd: null,
      known_usd: 20,
      perp: {
        market: "XAU/USD",
        side: "short",
        size: 0.05,
        size_usd: 200,
        collateral_usd: 20,
        entry_usd: 4000,
        mark_usd: null,
        liquidation_usd: 4300,
      },
      legs: [
        {
          ...aave.position.legs[0]!,
          role: "collateral",
          symbol: "USDC",
          sign: 1,
          amount: 20,
          raw: "20000000",
          usd: 20,
        },
      ],
    });
    expect(screen.getByText("XAU/USD")).toBeVisible();
    expect(screen.getByText("Short")).toBeVisible();
    expect(sheet.getByText("0.05 XAU")).toBeVisible();
    expect(sheet.getByText("10× leverage")).toBeVisible();
    expect(sheet.getByText("Mark price").parentElement).toHaveTextContent(
      "Mark price–",
    );
    expect(sheet.getByText("$4,300.00")).toBeVisible();
    expect(sheet.queryByText("Distance to liquidation")).toBeNull();
    expect(
      screen.getByTestId("portfolio-position-sheet").textContent,
    ).not.toMatch(/NaN|\$0\.00|−100/);
    fireEvent.click(sheet.getByRole("button", { name: "What if" }));
    expect(sheet.queryByRole("slider")).toBeNull();
  });

  function solShort() {
    return {
      ...aave,
      position: {
        ...aave.position,
        kind: "perp",
        source: "api",
        health: null,
        name: "SOL short",
        updated_at: Math.floor(Date.now() / 1000),
        usd: 240,
        known_usd: 240,
        perp: {
          market: "SOL",
          side: "short" as "long" | "short",
          size: 10,
          size_usd: 1500,
          collateral_usd: 300,
          equity_usd: 240,
          entry_usd: 150,
          mark_usd: 156,
          liquidation_usd: 178,
        },
        legs: [
          {
            ...aave.position.legs[0]!,
            asset: "native",
            role: "short",
            symbol: "SOL",
            sign: 0,
            decimals: 9,
            raw: "10000000000",
            amount: 10,
            usd: 1560,
            price: null,
          },
        ],
      },
    };
  }

  it("shocks a 5× SOL short from mark once and leaves reported holdings unchanged", () => {
    const row = solShort();
    const group = positionGroups([row])[0]!;
    const before = structuredClone(group);
    const onAsk = vi.fn();
    render(
      <MarketSheet
        group={group}
        names={names}
        onAsk={onAsk}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("5× leverage")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "What if" }));
    const slider = screen.getByRole("slider", { name: "SOL price change" });
    expect(screen.getByText(/Protocol API/)).toBeVisible();
    fireEvent.change(slider, { target: { value: "10" } });
    expect(screen.getByText("$156.00 → $171.60")).toBeVisible();
    expect(screen.getByText("-$156.00")).toBeVisible();
    fireEvent.change(slider, { target: { value: "-5" } });
    expect(screen.getByText("+$78.00")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(slider).toHaveValue("0");
    expect(screen.getByText("$0.00")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Overview" }));
    expect(screen.getByText("$240.00")).toBeVisible();
    expect(screen.getByText("-$60.00")).toBeVisible();
    expect(group).toEqual(before);
    expect(onAsk).not.toHaveBeenCalled();
  });

  it("reverses the price sensitivity for a long", () => {
    const { position } = solShort();
    position.perp.side = "long";
    const sheet = openPosition(position);
    fireEvent.click(sheet.getByRole("button", { name: "What if" }));
    fireEvent.change(sheet.getByRole("slider"), { target: { value: "10" } });
    expect(sheet.getByText("+$156.00")).toBeVisible();
  });

  it.each<[string, Partial<typeof aave.position>, RegExp]>([
    [
      "missing mark",
      { perp: { ...solShort().position.perp, mark_usd: null } },
      /known quantity/,
    ],
    [
      "missing quantity",
      { perp: { ...solShort().position.perp, size: null } },
      /known quantity/,
    ],
    ["stale", { updated_at: 1 }, /data is stale/],
    ["unknown time", { updated_at: 0 }, /freshness is unknown/],
    ["unpriced", { usd: null }, /valuation is unavailable/],
  ])("withholds the scenario for %s", (_, overrides, message) => {
    const sheet = openPosition({ ...solShort().position, ...overrides });
    fireEvent.click(sheet.getByRole("button", { name: "What if" }));
    expect(sheet.getByText(message)).toBeVisible();
    expect(sheet.queryByRole("slider")).toBeNull();
  });

  it("retires the estimate while the sheet stays open", () => {
    vi.useFakeTimers();
    try {
      const sheet = openPosition(solShort().position);
      fireEvent.click(sheet.getByRole("button", { name: "What if" }));
      expect(sheet.getByRole("slider")).toBeVisible();
      act(() => vi.advanceTimersByTime(60_000));
      expect(sheet.queryByRole("slider")).toBeNull();
      expect(sheet.getByText(/data is stale/)).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows partial chain coverage and withholds the estimate", () => {
    const row = solShort();
    const chainRead = {
      ...response.wallets[0].chains[0],
      coverage: "partial" as const,
    };
    render(
      <MarketSheet
        group={positionGroups([{ ...row, chainRead }])[0]!}
        names={names}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "What if" }));
    expect(screen.getByText(/coverage is incomplete/)).toBeVisible();
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText("partial")).toBeVisible();
  });

  it("renders service holdings without requiring a market or a chain", () => {
    const sheet = openPosition({
      chain: undefined,
      contract: undefined,
      location: { package: "example/earn", name: "Earn", network: "mainnet" },
      package: "example/earn",
      kind: "staked",
      usd: null,
      known_usd: 0,
      legs: [
        {
          ...aave.position.legs[0]!,
          role: "staked",
          asset: "eth",
          symbol: "ETH",
          icon: "token:eth",
          raw: "1.25",
          amount: 1.25,
          sign: 0,
          usd: null,
        },
      ],
    });
    expect(sheet.getAllByText("1.25 ETH")[0]).toBeVisible();
    expect(sheet.getByText("In the position")).toBeVisible();
    expect(sheet.queryByText("Unrealized P&L")).toBeNull();
    expect(sheet.queryByText("Chain")).toBeNull();
  });

  it("names the market on the tile, keeping the bridged token in Details", () => {
    const position = {
      ...aave.position,
      kind: "perp" as const,
      name: "ETH.portal long",
      usd: 25,
      perp: {
        market: "ETH",
        side: "long" as const,
        size: 0.12345,
        size_usd: 100,
        collateral_usd: 20,
        equity_usd: 25,
        entry_usd: 1000,
        mark_usd: 1050,
        liquidation_usd: null,
      },
      legs: [
        {
          ...aave.position.legs[0]!,
          role: "long",
          asset: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
          symbol: "ETH.portal",
          sign: 0,
          amount: 0.12345,
        },
      ],
    };
    const group = positionGroups([{ ...aave, position }])[0]!;
    const tile = render(
      <PositionTile
        group={group}
        names={names}
        onOpen={vi.fn()}
        onAsk={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Open ETH long" })).toBeVisible();
    expect(screen.getByText("Long")).toBeVisible();
    expect(screen.getByText("5×")).toBeVisible();
    expect(screen.getByText("0.12345 ETH")).toBeVisible();
    expect(screen.getByText("+$5.00")).toBeVisible();
    expect(screen.queryByText(/portal/)).toBeNull();
    tile.unmount();
    const sheet = openPosition(position);
    expect(sheet.queryByText("Est. liquidation price")).toBeNull();
    expect(sheet.queryByText(/away/)).toBeNull();
    fireEvent.click(sheet.getByRole("button", { name: "Details" }));
    expect(sheet.getByText("ETH.portal")).toBeVisible();
  });

  it("switches from holdings to health and details while keeping the draft actions available", () => {
    const onAsk = vi.fn();
    render(
      <MarketSheet
        group={positionGroups([aave])[0]!}
        names={names}
        onAsk={onAsk}
        onClose={vi.fn()}
      />,
    );
    const sheet = screen.getByTestId("portfolio-position-sheet");
    expect(within(sheet).getByText("$5,980.85")).toBeTruthy();
    expect(within(sheet).getByText("Held on")).toBeVisible();
    expect(within(sheet).getByText("Ethereum")).toBeVisible();
    expect(within(sheet).getByText("100%")).toBeVisible();
    expect(within(sheet).getByText("Health 1.62").className).toContain(
      "text-aomi-success",
    );
    expect(
      within(sheet).getByRole("heading", { name: "Supplied" }),
    ).toBeTruthy();
    expect(
      within(sheet).getByRole("heading", { name: "Borrowed" }),
    ).toBeTruthy();
    expect(within(sheet).queryByText("Wallet")).toBeNull();
    fireEvent.click(within(sheet).getByRole("button", { name: "Health 1.62" }));
    expect(within(sheet).getByText("Health factor")).toBeVisible();
    expect(within(sheet).getByText("Debt / supply")).toBeVisible();
    expect(within(sheet).getByText("23.6%")).toBeVisible();
    fireEvent.click(within(sheet).getByRole("button", { name: "Details" }));
    expect(within(sheet).getByText("Wallet")).toBeTruthy();
    expect(within(sheet).getByText("MetaMask")).toBeTruthy();
    expect(within(sheet).getAllByText("0x1111…1111")).toHaveLength(1);
    expect(within(sheet).getByText("Network")).toBeTruthy();
    expect(within(sheet).getByText("Ethereum")).toBeTruthy();
    expect(within(sheet).getByText("aEthWETH")).toBeTruthy();
    expect(within(sheet).getByText("Contract")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Holdings" }));
    expect(within(sheet).queryByText("aEthWETH")).toBeNull();
    // The buttons sit in the footer, outside the scrolling body.
    const actions = screen.getByTestId("portfolio-sheet-actions");
    expect(sheet.contains(actions)).toBe(false);
    expect(sheet.className).toContain("overflow-y-auto");
    fireEvent.click(within(actions).getByRole("button", { name: "Withdraw" }));
    fireEvent.click(within(actions).getByRole("button", { name: "Repay" }));
    fireEvent.click(within(actions).getByRole("button", { name: "Ask Aomi" }));
    expect(onAsk.mock.calls).toEqual([
      [[aave], "Withdraw WETH from", undefined],
      [[aave], "Repay USDC on", undefined],
      [[aave], undefined, undefined],
    ]);
  });

  // Presentation only. Factors from the Reader expectations at packages
  // 30f976b, aave-base-debt.json and obligation-sol-usdc.json.
  it.each([
    ["Aave", "eip155:8453", 1.6425, "1.64"],
    ["Kamino", "solana:mainnet-beta", 1.8033, "1.80"],
  ] as const)(
    "preserves the %s Reader precision in Health",
    (name, chain, factor, badge) => {
      const sheet = openPosition({
        name,
        chain,
        package: "aomi/" + name.toLowerCase(),
        health: { debt: true, debt_to_supply: null, factor },
      });
      fireEvent.click(sheet.getByRole("button", { name: "Health " + badge }));
      expect(sheet.getByText("Health factor")).toBeVisible();
      expect(sheet.getByText(String(factor))).toBeVisible();
    },
  );

  it.each([
    [0.98, "danger"],
    [1.32, "warning-ink"],
    [5.04, "success"],
  ] as const)(
    "shows health %s in the same tone as the summary, even off scale",
    (factor, tone) => {
      const row = {
        ...aave,
        position: {
          ...aave.position,
          health: { debt: true, debt_to_supply: 0.155, factor },
        },
      };
      render(
        <MarketSheet
          group={positionGroups([row])[0]!}
          names={names}
          onAsk={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      const value = factor.toFixed(2);
      const badge = screen.getByRole("button", { name: `Health ${value}` });
      fireEvent.click(badge);
      expect(badge).toHaveClass(`text-aomi-${tone}`);
      expect(screen.getByText(value)).toHaveClass(`text-aomi-${tone}`);
      expect(screen.getByText("2.50+")).toBeVisible();
    },
  );

  it("shows size and collateral separately for an unvalued perpetual", () => {
    const row = {
      ...aave,
      position: {
        ...aave.position,
        kind: "perp" as const,
        name: "WETH perpetual",
        usd: null,
        known_usd: 100,
        perp: {
          market: "WETH",
          side: "short" as const,
          size: 1,
          size_usd: null,
          collateral_usd: null,
          entry_usd: null,
          mark_usd: null,
          liquidation_usd: null,
        },
        legs: [
          {
            ...aave.position.legs[0]!,
            role: "collateral",
            sign: 1,
            amount: 100,
            usd: 100,
            symbol: "USDC",
          },
          {
            ...aave.position.legs[0]!,
            role: "short",
            sign: 0,
            amount: 1,
            usd: 2000,
            symbol: "WETH",
          },
        ],
      },
    };
    const tile = render(
      <PositionTile
        group={positionGroups([row])[0]!}
        names={names}
        onOpen={vi.fn()}
        onAsk={vi.fn()}
      />,
    );
    expect(screen.getByText("Short")).toBeVisible();
    expect(screen.getByText("1 WETH")).toBeVisible();
    tile.unmount();
    render(
      <MarketSheet
        group={positionGroups([row])[0]!}
        names={names}
        onClose={vi.fn()}
        onAsk={vi.fn()}
      />,
    );
    expect(screen.getByText("Position size")).toBeVisible();
    expect(screen.getByText(/1 WETH · Short/)).toBeVisible();
    expect(
      screen.getByText(/Collateral is .*100.00.*Profit and loss/),
    ).toBeVisible();
    expect(screen.getByText(/Excluded from net worth/)).toBeVisible();
  });

  it("offers Ask Aomi for tracked positions without a permission label", () => {
    const row = { ...aave, wallet: { id: "watch", addresses: [aave.address] } };
    render(
      <MarketSheet
        group={positionGroups([row])[0]!}
        names={names}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const actions = screen.getByTestId("portfolio-sheet-actions");
    expect(within(actions).getAllByRole("button")).toHaveLength(1);
    expect(
      within(actions).getByRole("button", { name: "Ask Aomi" }),
    ).toBeVisible();
    expect(screen.queryByText(/Watch only/)).not.toBeInTheDocument();
  });

  it("omits a zero borrow from the supply-only card and sheet", () => {
    const position = {
      ...aave.position,
      legs: aave.position.legs.map((leg) =>
        leg.role === "borrowed" ? { ...leg, raw: "0", amount: 0, usd: 0 } : leg,
      ),
      health: { ...aave.position.health!, debt: false },
    };
    render(
      <PositionTile
        group={positionGroups([{ ...aave, position }])[0]!}
        names={names}
        onOpen={vi.fn()}
        onAsk={vi.fn()}
      />,
    );
    expect(screen.getAllByText("Supplied").length).toBeGreaterThan(0);
    expect(screen.queryByText("Borrowed")).toBeNull();
    expect(screen.queryByText("No debt")).toBeNull();
    render(
      <MarketSheet
        group={positionGroups([{ ...aave, position }])[0]!}
        names={names}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByText("Borrowed")).toBeNull();
    expect(screen.queryByRole("button", { name: "Health" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Repay" })).toBeNull();
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeVisible();
  });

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
