import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CoinsIcon } from "@/icons/ui-icons";
import { CHAINS_BY_ID } from "@aomi-labs/client";
import { gasToken } from "@/controls/network-metadata";
import * as history from "@/test/history";
import { NetworkDetail, TokenDetail } from "./identity";
import { Transaction } from "./transfer";

const data = vi.hoisted(() => ({
  load: vi.fn(),
  searchTokens: vi.fn(),
  history: vi.fn(),
  transaction: vi.fn(),
  wallets: [],
  tokens: [] as unknown[],
}));
vi.mock("@/account/transport", () => ({
  useAomi: () => ({ raw: { searchTokens: data.searchTokens } }),
}));
vi.mock("@/portfolio/portfolio-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/portfolio/portfolio-context")>()),
  useOptionalPortfolio: () => data,
}));

const chain = "eip155:8453";
const address = "0x" + "a".repeat(40);
it("scopes balance and chart to the verified deployment and excludes watched addresses", async () => {
  const row = (
    chain: string,
    address: string,
    linked: boolean,
    amount: number,
  ) => ({
    wallet: linked
      ? { id: "w1", addresses: ["mine"], walletIds: ["w_1"] }
      : { id: "watch", addresses: ["watch"] },
    address: linked ? "mine" : "watch",
    token: {
      chain,
      address,
      group: "usdc",
      symbol: "USDC",
      amount,
      usd: amount,
      price: null,
    },
  });
  data.tokens = [
    {
      rows: [
        row(chain, address, true, 25),
        row(chain, address, false, 300),
        row(chain, "0x" + "b".repeat(40), true, 900),
        row("eip155:1", address, true, 50),
      ],
    },
  ];
  data.history.mockResolvedValue({
    points: [
      [100, 0.98],
      [200, 1],
    ],
    span: "30d",
  });
  render(
    <TokenDetail
      deployment={{ chain, address }}
      symbol="USDC"
      Icon={CoinsIcon}
    />,
  );
  expect(await screen.findByText("25 USDC")).toBeTruthy();
  expect(
    await screen.findByRole("slider", { name: "USDC price, 30 days" }),
  ).toBeTruthy();
  expect(data.history).toHaveBeenCalledWith(chain + "/" + address, "30d");
});

it("uses native currency on every configured network, independent of network tickers", () => {
  for (const network of Object.values(CHAINS_BY_ID)) {
    expect(gasToken("eip155:" + network.id)).toBe(
      network.nativeCurrency.symbol,
    );
  }
  expect(gasToken("solana:mainnet")).toBe("SOL");
  expect(gasToken("eip155:137")).toBe("POL");
  expect(gasToken("eip155:5042")).toBe("USDC");
  expect(gasToken("eip155:999")).toBe("HYPE");
  expect(gasToken("eip155:46630")).toBe("ETH");
  expect(gasToken("eip155:99999999")).toBeUndefined();
});

it("uses the registry mark for native ETH on Base, even with a same-symbol contract", async () => {
  data.searchTokens.mockResolvedValue({
    results: [
      { symbol: "ETH", icon: "token:other", deployments: [{ chain, address }] },
      {
        symbol: "ETH",
        icon: "token:eth-r123",
        deployments: [{ chain, address: "native" }],
      },
    ],
  });
  render(<NetworkDetail chain={chain} name="Base" Icon={CoinsIcon} />);
  const eth = screen.getByText("ETH");
  expect(eth.querySelector('[data-token-mark="generic"]')).toBeNull();
  await waitFor(() =>
    expect(eth.querySelector("[data-token-mark]")).toHaveAttribute(
      "data-token-mark",
      "/api/tokens/eth-r123/icon",
    ),
  );
  expect(screen.queryByText("BASE")).toBeNull();
});

const hash = "0x" + "1".repeat(64);
const card = (
  <Transaction
    kind="tx"
    chain={chain}
    hash={hash}
    wallet={history.swap.wallet}
    identifier="0x1111...1111"
    Icon={CoinsIcon}
  />
);

it("shows what the backend decoded for a transaction link", async () => {
  data.transaction.mockResolvedValue(history.swap);
  render(card);
  expect(screen.getByRole("status")).toBeTruthy();
  const shown = await screen.findByTestId("transaction-card");
  expect(data.transaction).toHaveBeenCalledWith({
    chain,
    hash,
    wallet: history.swap.wallet,
  });
  for (const text of [
    "Swapped on Uniswap",
    "Confirmed",
    "−100",
    "+0.0334",
    "$99.98",
    "Base",
    "Rebalance to ETH",
  ])
    expect(shown).toHaveTextContent(text);
});

it("says what the link alone does while its network has no such transaction", async () => {
  data.transaction.mockRejectedValue(new Error("not_found"));
  render(card);
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  expect(screen.queryByTestId("transaction-card")).toBeNull();
  expect(screen.getByText("Transaction")).toBeTruthy();
  expect(screen.getByText("0x1111...1111")).toBeTruthy();
});
