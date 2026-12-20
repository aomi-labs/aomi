import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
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
          decimals: 6,
          raw: "5000000",
          amount: 5,
          usd: 5,
        },
      ],
    });
    fireEvent.click(sheet.getByRole("button", { name: "In range" }));
    expect(sheet.getByText("USDC per SOL")).toBeVisible();
    expect(sheet.getAllByText("1,000")).toHaveLength(2);
    expect(sheet.getByText("Active bin")).toBeVisible();
    expect(sheet.getByText("4 bps")).toBeVisible();
  });

  it("shows bounds without inventing a price or a current tick", () => {
    const sheet = openPosition({
      kind: "concentrated",
      range: { lower: -15, upper: 2, liquidity: "7" },
    });
    fireEvent.click(sheet.getByRole("button", { name: "Range" }));
    expect(sheet.getByText("Tick -15")).toBeVisible();
    expect(sheet.getByText("Tick 2")).toBeVisible();
    expect(sheet.queryByText("Current tick")).toBeNull();
    expect(sheet.queryByText(/ per /)).toBeNull();
  });

  it("shows underlying value alongside the shares and exchange rate", () => {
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
    expect(sheet.getByText("10 jlUSDC")).toBeVisible();
    expect(sheet.getByText("1.1 USDC")).toBeVisible();
    expect(sheet.getByText("11 USDC")).toBeVisible();
  });

  it("distinguishes venue size, equity and estimated liquidation on a short", () => {
    const sheet = openPosition({
      kind: "perp",
      usd: 18,
      perp: {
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
    fireEvent.click(sheet.getByRole("button", { name: "Margin" }));
    expect(sheet.getByText("-$2.00")).toBeVisible();
    expect(sheet.getByText("$59.00")).toBeVisible();
    expect(sheet.getByText("$51.00")).toBeVisible();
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
    expect(within(sheet).getByText("By chain")).toBeVisible();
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
    expect(within(sheet).getByText("Chain")).toBeTruthy();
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

  it("only offers read-only Ask on watched positions", () => {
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
    expect(screen.getByText(/Watch only/)).toBeVisible();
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
