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

import {
  StaticPortfolioProvider,
  type PortfolioContextValue,
} from "./portfolio-context";

it("pins a scenario to the snapshot shared with Ask Aomi and rejects stale answers", async () => {
  const snapshot = "a".repeat(64);
  const onAsk = vi.fn();
  const readPosition = vi.fn(
    async (
      _key: string,
      opts?: {
        analytics?: { snapshot?: string; controls?: Record<string, number> };
      },
    ) => {
      const shift = opts?.analytics?.controls?.shift ?? 0;
      return {
        position: aave.position,
        analytics: {
          snapshot: shift === 2 ? "b".repeat(64) : snapshot,
          status: "fresh",
          metrics: { amount: 100 + shift },
          view: {
            version: 1,
            tabs: [
              {
                label: "Scenario",
                blocks: [
                  {
                    type: "slider",
                    key: "shift",
                    label: "Shift",
                    step: 1,
                    min: 0,
                    max: 2,
                    initial: 0,
                    unit: "ticks",
                  },
                  { type: "metric", label: "Projected", value: "$amount" },
                ],
              },
            ],
          },
        },
      };
    },
  );
  render(
    <StaticPortfolioProvider
      value={{ readPosition } as unknown as PortfolioContextValue}
    >
      <MarketSheet
        group={positionGroups([aave])[0]!}
        names={names}
        onAsk={onAsk}
        onClose={vi.fn()}
      />
    </StaticPortfolioProvider>,
  );
  fireEvent.click(await screen.findByText("Scenario"));
  fireEvent.change(screen.getByLabelText("Shift"), { target: { value: "1" } });
  expect(await screen.findByText("101")).toBeVisible();
  expect(readPosition).toHaveBeenLastCalledWith(
    aave.position.key,
    expect.objectContaining({
      analytics: { snapshot, controls: { shift: 1 } },
    }),
  );
  fireEvent.click(screen.getByText("Ask Aomi"));
  expect(onAsk.mock.calls[0][1]).toContain(snapshot);
  expect(onAsk.mock.calls[0][1]).toContain('"shift":1');
  fireEvent.change(screen.getByLabelText("Shift"), { target: { value: "2" } });
  expect(await screen.findByText(/last observation/)).toBeVisible();
  expect(screen.queryByText("102")).toBeNull();
  expect(screen.getByLabelText("Shift")).toBeVisible();
  fireEvent.click(screen.getByText("Reset scenario"));
  expect(await screen.findByText("100")).toBeVisible();
});
