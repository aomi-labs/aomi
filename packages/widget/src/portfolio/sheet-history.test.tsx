import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { WalletHistory, WalletTransaction } from "@aomi-labs/client";
import { deposit, failed, received, swap } from "@/test/history";
import { holdings as response } from "@/test/holdings";
import { FIXTURE_WALLETS } from "@/test/portfolio";
import {
  deploymentKey,
  portfolioView,
  positionHistory,
  tokenGroups,
  tokenHistory,
  type PositionRow,
} from "./model";
import { SheetHistory } from "./sheet-history";

const read = vi.hoisted(() => vi.fn());
const openChat = vi.hoisted(() => vi.fn());
vi.mock("./portfolio-context", () => ({
  usePortfolio: () => ({ transactions: read, openChat, updating: false }),
}));
vi.mock("@aomi-labs/react", async (original) => ({
  ...(await original<typeof import("@aomi-labs/react")>()),
  useOptionalAomiRuntime: () => ({}),
}));

const view = portfolioView(response, FIXTURE_WALLETS, {
  wallet: "all",
  chain: "all",
});
const wallets = FIXTURE_WALLETS.slice(0, 2);
const [main, safe] = wallets as [(typeof wallets)[0], (typeof wallets)[0]];
const names = new Map([["aomi/aave", "Aave"]]);
const eth = view.tokens.find((group) => group.symbol === "ETH")!;
const positionOf = (kind: string) =>
  view.positions.find((row) => row.position.kind === kind)!.position;
const aave = positionHistory(positionOf("lending"), names)!;

const page = (
  transactions: WalletTransaction[],
  rest: Partial<WalletHistory> = {},
): WalletHistory => ({ transactions, hidden_spam: 0, chains: [], ...rest });
const show = (props: Partial<ComponentProps<typeof SheetHistory>> = {}) => {
  const onSeeAll = vi.fn();
  const onClose = vi.fn();
  render(
    <SheetHistory
      scope={tokenHistory(eth)!}
      wallets={wallets}
      onSeeAll={onSeeAll}
      onClose={onClose}
      {...props}
    />,
  );
  return { onSeeAll, onClose };
};
const rows = () => screen.findAllByTestId("sheet-history-row");

beforeEach(() => {
  read.mockReset();
  openChat.mockClear();
});

describe("which transactions", () => {
  it("finds a listed token by ticker on every network, or the one in view", () => {
    expect(tokenHistory(eth)!.filter).toEqual({
      chain: undefined,
      token: "ETH",
    });
    expect(tokenHistory(eth, "eip155:10")!.filter.chain).toBe("eip155:10");
  });

  it("finds an unlisted token by its contract, never by its ticker", () => {
    const [row] = view.tokens.find((g) => g.symbol === "LINK")!.rows;
    const fake = tokenGroups([
      { ...row!, token: { ...row!.token, group: deploymentKey(row!.token) } },
    ])[0]!;
    expect(tokenHistory(fake)!.filter).toMatchObject({
      chain: row!.token.chain,
      token: row!.token.address,
    });
  });

  it("asks for a loan by app, a vault by its share and a claim by contract", () => {
    const filter = (kind: string) =>
      positionHistory(positionOf(kind), names)!.filter;
    expect(aave.filter).toMatchObject({
      chain: "eip155:1",
      app: "aomi/aave",
    });
    const vault = positionOf("vault");
    expect(filter("vault")).toMatchObject({
      chain: vault.chain,
      token: vault.legs.find((leg) => leg.role === "held")!.asset,
    });
    expect(filter("claim")).toMatchObject({
      address: positionOf("claim").contract,
    });
  });

  it("keeps one range's transactions apart from the others in its contract", () => {
    const range = positionOf("concentrated");
    const { filter, keep } = positionHistory(range, names)!;
    expect(filter.address).toBe(range.contract);
    const moving = (token: string, token_id?: string) =>
      keep!({
        ...deposit,
        moves: [{ direction: "out", amount: "1", token, token_id }],
      });
    expect(moving(range.legs[0]!.asset.toUpperCase().replace("0X", "0x"))).toBe(
      true,
    );
    expect(moving(range.contract!, range.id!)).toBe(true);
    expect(moving(range.contract!, "7")).toBe(false);
    expect(moving("0x" + "9".repeat(40))).toBe(false);
    // Its WETH can leave as ETH; another chain coin belongs to another range.
    const paid = (symbol: string) =>
      keep!({ ...deposit, moves: [{ direction: "in", amount: "1", symbol }] });
    expect(paid("ETH")).toBe(true);
    expect(paid("POL")).toBe(false);
    // Its own NFT settles it, whatever funded the deposit.
    expect(
      keep!({
        ...deposit,
        moves: [
          ...deposit.moves!,
          {
            direction: "in",
            amount: "1",
            token: range.contract!,
            token_id: range.id!,
          },
        ],
      }),
    ).toBe(true);
  });

  it("has none for a trade or anything on an exchange", () => {
    const at = (more: Partial<PositionRow["position"]>) =>
      positionHistory({ ...positionOf("lending"), ...more }, names);
    expect(at({ kind: "perp" })).toBeNull();
    expect(at({ chain: "service:aomi:hyperliquid:mainnet" })).toBeNull();
  });
});

it("lists what a token did, in whose wallet, and opens a transaction", async () => {
  read.mockResolvedValue(
    page([swap, { ...received, wallet: safe.addresses[0]! }, failed]),
  );
  const { onClose, onSeeAll } = show();
  const [first, second, third] = await rows();
  expect(first).toHaveTextContent("+0.03341");
  expect(first).not.toHaveTextContent("USDC");
  expect(first).toHaveTextContent("Base");
  expect(second).toHaveTextContent("Safe");
  expect(third).toHaveTextContent("Failed");
  fireEvent.click(screen.getByRole("button", { name: "See all" }));
  expect(onSeeAll).toHaveBeenCalledOnce();

  fireEvent.click(first!);
  const sheet = within(screen.getByRole("dialog"));
  expect(sheet.getByText("Swapped on Uniswap")).toBeVisible();
  expect(read).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledWith(
    {
      wallets: wallets.flatMap((wallet) => wallet.addresses),
      token: "ETH",
    },
    expect.anything(),
  );
  fireEvent.click(sheet.getByRole("button", { name: "Open chat" }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(openChat).toHaveBeenCalledWith(swap);
});

it("says only what happened among one app's rows", async () => {
  read.mockResolvedValue(
    page([
      deposit,
      {
        ...deposit,
        hash: "0x9",
        kind: "approve",
        title: "Approved USDC for Aave",
        moves: [],
        approvals: [
          { token: "0x1", spender: "0x2", symbol: "USDC", unlimited: true },
        ],
      },
    ]),
  );
  show({ scope: aave, sole: main.id });
  const [first, second] = await rows();
  expect(first).toHaveTextContent(/^Deposited−250 USDC/);
  expect(first).not.toHaveTextContent("MetaMask");
  expect(second).toHaveTextContent(/^ApprovedUnlimited USDC/);
});

it("shows the approval of its own token, not of another in the transaction", async () => {
  const usdc = view.tokens.find((group) => group.symbol === "USDC")!;
  read.mockResolvedValue(
    page([
      {
        ...deposit,
        kind: "approve",
        title: "Approved 2 tokens",
        moves: [],
        approvals: [
          { token: "0x1", spender: "0x2", symbol: "DAI", amount: "7" },
          { token: "0x3", spender: "0x2", symbol: "USDC", unlimited: true },
        ],
      },
    ]),
  );
  show({ scope: tokenHistory(usdc)! });
  expect((await rows())[0]).toHaveTextContent("Unlimited");
});

it("narrows to the picked wallet and reads on until it has some of its own", async () => {
  const other = { ...received, wallet: safe.addresses[0]! };
  read
    .mockResolvedValueOnce(page([swap, deposit], { next_until: 1_798_600_000 }))
    .mockResolvedValueOnce(page([other]));
  show({ picked: safe.id });
  const found = await rows();
  expect(found).toHaveLength(1);
  expect(found[0]).toHaveTextContent("Received ETH");
  expect(found[0]).not.toHaveTextContent("Safe");
  expect(read).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenLastCalledWith(
    expect.objectContaining({ until: 1_798_600_000 }),
    expect.anything(),
  );
});

it("stops looking on its own after three older pages", async () => {
  let until = 1_798_000_000;
  read.mockImplementation(async () => page([], { next_until: (until -= 100) }));
  show();
  expect(await screen.findByText(/^No transactions found/)).toBeVisible();
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(4));
  await new Promise((done) => setTimeout(done, 30));
  expect(read).toHaveBeenCalledTimes(4);
  expect(screen.getByRole("button", { name: "Show older" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "See all" })).toBeNull();
});

it("offers another try when the history cannot be read", async () => {
  read.mockRejectedValueOnce(new Error("offline"));
  show();
  expect(await screen.findByText("Couldn't read the history.")).toBeVisible();
  read.mockResolvedValue(page([swap]));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await rows()).toHaveLength(1);
});
