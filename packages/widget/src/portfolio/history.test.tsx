import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { WalletHistory, WalletTransaction } from "@aomi-labs/client";
import { deposit, failed, received, swap } from "@/test/history";
import type { PortfolioContextValue } from "./portfolio-context";
import { allHistory, History, type HistoryChoices } from "./history";
import { reviewed } from "./transaction-sheet";

const read = vi.fn<PortfolioContextValue["transactions"]>();
const openChat = vi.fn(async () => {});
let updating = false;
vi.mock("./portfolio-context", () => ({
  usePortfolio: () => ({
    transactions: read,
    openChat,
    updating,
  }),
}));
vi.mock("@aomi-labs/react", async (original) => ({
  ...(await original<typeof import("@aomi-labs/react")>()),
  useOptionalAomiRuntime: () => ({}),
}));

const page = (
  transactions: WalletTransaction[],
  rest: Partial<WalletHistory> = {},
): WalletHistory => ({ transactions, hidden_spam: 0, chains: [], ...rest });
const wallets = [
  { id: "w1", name: "Main", addresses: [swap.wallet] },
] as Parameters<typeof History>[0]["wallets"];
const show = (choices: HistoryChoices = allHistory, chain = "all") => (
  <History
    wallets={wallets}
    chain={chain}
    choices={choices}
    query=""
    narrowed={choices !== allHistory}
    onClear={() => {}}
  />
);
const rows = () => screen.findAllByTestId("history-row");

beforeEach(() => {
  read.mockReset();
  openChat.mockClear();
  updating = false;
});

it("lists what moved, and opens a transaction without another read", async () => {
  read.mockResolvedValue(
    page([swap, deposit, received, failed], { hidden_spam: 3 }),
  );
  render(show());
  const [first, second, third, fourth] = await rows();
  expect(first).toHaveTextContent("−100 USDC");
  expect(first).toHaveTextContent("+0.03341 ETH");
  expect(first).toHaveTextContent("Rebalance to ETH");
  // The receipt token of a deposit is the deposit itself.
  expect(second).toHaveTextContent("−250 USDC");
  expect(second).not.toHaveTextContent("aBasUSDC");
  expect(third).toHaveTextContent("From 0x91Be");
  expect(fourth).toHaveTextContent("Failed");
  expect(fourth).toHaveTextContent("Nothing moved");
  expect(screen.getByText(/3 spam transfers/)).toBeTruthy();

  fireEvent.click(first!);
  const sheet = await screen.findByRole("dialog");
  expect(sheet).toHaveTextContent("Swapped on Uniswap");
  expect(sheet).toHaveTextContent("Moved as reviewed");
  fireEvent.click(within(sheet).getByRole("button", { name: "Details" }));
  expect(sheet).toHaveTextContent("execute");
  expect(sheet).toHaveTextContent("40,118,226");
  fireEvent.click(within(sheet).getByRole("button", { name: "Open chat" }));
  expect(openChat).toHaveBeenCalledWith(swap);
  expect(read).toHaveBeenCalledTimes(1);
});

it("filters on the backend and pages from where the last page ended", async () => {
  read.mockResolvedValueOnce(page([swap], { next_until: 1_798_690_001 }));
  render(show({ kind: "swap", aomi: true }, "eip155:8453"));
  await rows();
  expect(read.mock.calls[0]![0]).toEqual({
    wallets: [swap.wallet],
    chain: "eip155:8453",
    kind: "swap",
    aomi: true,
  });
  read.mockResolvedValueOnce(page([failed]));
  fireEvent.click(screen.getByRole("button", { name: "Show older" }));
  expect(await screen.findByText("Swap failed on Uniswap")).toBeTruthy();
  expect(read.mock.calls[1]![0]).toMatchObject({ until: 1_798_690_001 });
  expect(await rows()).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();
});

it("reads the first page again after a refresh, and keeps older rows", async () => {
  read.mockResolvedValueOnce(page([deposit], { next_until: 1_798_600_000 }));
  const view = render(show());
  await rows();
  read.mockResolvedValueOnce(page([received]));
  fireEvent.click(screen.getByRole("button", { name: "Show older" }));
  await screen.findByText("Received ETH");
  read.mockResolvedValueOnce(
    page([swap, deposit], { next_until: 1_798_600_000 }),
  );
  updating = true;
  view.rerender(show());
  expect(read).toHaveBeenCalledTimes(2);
  updating = false;
  view.rerender(show());
  await screen.findByText("Swapped on Uniswap");
  expect((await rows()).map((row) => row.getAttribute("aria-label"))).toEqual([
    "Open Swapped on Uniswap",
    "Open Deposited to Aave",
    "Open Received ETH",
  ]);
  view.rerender(show());
  expect(read).toHaveBeenCalledTimes(3);
});

it("offers a retry when nothing could be read, and names networks that failed", async () => {
  read.mockRejectedValueOnce(new Error("down"));
  render(show());
  const retry = await screen.findByRole("button", { name: "Try again" });
  read.mockResolvedValueOnce(
    page([swap], { failed: [{ chain: "eip155:10", reason: "unavailable" }] }),
  );
  await act(async () => fireEvent.click(retry));
  await rows();
  expect(screen.getByText(/Couldn't read Optimism/)).toBeTruthy();
});

it("keeps its rows and says so when a refresh fails", async () => {
  read.mockResolvedValueOnce(page([swap]));
  const view = render(show());
  await rows();
  read.mockRejectedValueOnce(new Error("down"));
  updating = true;
  view.rerender(show());
  updating = false;
  view.rerender(show());
  expect(await screen.findByText(/Couldn't read the latest/)).toBeTruthy();
  expect(await rows()).toHaveLength(1);
  read.mockResolvedValueOnce(page([swap]));
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Try again" })),
  );
  expect(screen.queryByText(/Couldn't read the latest/)).toBeNull();
});

it("names networks an older page could not read", async () => {
  read.mockResolvedValueOnce(page([swap], { next_until: 1_798_690_001 }));
  render(show());
  await rows();
  read.mockResolvedValueOnce(
    page([failed], { failed: [{ chain: "eip155:10", reason: "unavailable" }] }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Show older" }));
  expect(await screen.findByText(/Couldn't read Optimism/)).toBeTruthy();
});

it("drops an older page of a list that a refresh replaced", async () => {
  read.mockResolvedValueOnce(page([received], { next_until: received.time! }));
  const view = render(show());
  await rows();
  let head!: (value: WalletHistory) => void;
  let older!: (value: WalletHistory) => void;
  read.mockReturnValueOnce(new Promise((resolve) => (head = resolve)));
  updating = true;
  view.rerender(show());
  updating = false;
  view.rerender(show());
  read.mockReturnValueOnce(new Promise((resolve) => (older = resolve)));
  fireEvent.click(screen.getByRole("button", { name: "Show older" }));
  await act(async () => head(page([swap], { next_until: swap.time! })));
  await act(async () => older(page([failed])));
  expect((await rows()).map((row) => row.getAttribute("aria-label"))).toEqual([
    "Open Swapped on Uniswap",
  ]);
  read.mockResolvedValueOnce(page([]));
  fireEvent.click(screen.getByRole("button", { name: "Show older" }));
  expect(read.mock.lastCall![0]).toMatchObject({ until: swap.time });
});

it("compares what moved with what the review said", () => {
  expect(reviewed(received)).toBeUndefined();
  expect(reviewed(failed)).toBeUndefined();
  const off = structuredClone(swap);
  off.aomi!.reviewed![1]!.amount = "0.04";
  expect(reviewed(off)).toEqual({
    matches: false,
    text: "Received 0.03341 ETH, the review said 0.04",
  });
  const extra = structuredClone(swap);
  extra.moves!.push({
    ...deposit.moves!.find((item) => item.direction === "out")!,
    token: "0x00000000000000000000000000000000000000ee",
    symbol: "EXTRA",
  });
  expect(reviewed(extra)).toMatchObject({
    matches: false,
    text: expect.stringMatching(/^Sent 250 .*did not mention$/),
  });
});
