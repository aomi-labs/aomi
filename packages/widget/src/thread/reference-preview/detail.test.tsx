import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CoinsIcon } from "@/icons/ui-icons";
import { CHAINS_BY_ID } from "@aomi-labs/client";
import { gasToken } from "@/controls/network-metadata";
import { NetworkFee } from "./network-fee";
import { NetworkDetail, TokenDetail } from "./identity";
import { receipt } from "./movement";

const data = vi.hoisted(() => ({
  load: vi.fn(),
  searchTokens: vi.fn(),
  history: vi.fn(),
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

it("uses the linked receipt's finite allowance and fee only for an isolated approval", () => {
  const href = "https://basescan.org/tx/0x" + "1".repeat(64);
  const read = (extra: object = {}, changes: unknown[] = []) =>
    receipt(
      [
        {
          type: "tool-call",
          toolName: "evm_commit_txs",
          toolCallId: "sign",
          result: {
            status: "success",
            chain_ref: "8453",
            transaction_url: href,
            effects: {
              balance_changes: changes,
              approvals: [
                { asset: address, amount: "250", symbol: "FAKE", ...extra },
              ],
              gas: { native_cost: "0.00000226" },
            },
          },
        },
      ],
      href,
      chain,
    );
  expect(read()).toEqual({
    approval: { address, whole: "250" },
    fee: "0.00000226 ETH",
  });
  expect(read({ unlimited: true })?.approval).toBeUndefined();
  expect(read({ kind: "operator" })?.approval).toBeUndefined();
  expect(read({}, [{ asset: address }])?.approval).toBeUndefined();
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

it("prices the actual fee near confirmation and reveals every native digit on tap", async () => {
  const at = Math.floor(Date.now() / 1000) - 3600;
  const fee = "0.0000019158555 ETH";
  data.history.mockResolvedValueOnce({
    asset: chain + "/native",
    span: "7d",
    points: [
      [at - 300, 1371.1],
      [at + 3600, 4000],
    ],
  });
  render(<NetworkFee chain={chain} fee={fee} at={at} />);
  const button = await screen.findByText("≈ $0.0026");
  expect(button.getAttribute("title")).toBe(fee);
  fireEvent.click(button);
  expect(screen.getByText(fee)).toBeTruthy();
});

it("looks up Solana mainnet fees using the portfolio deployment and the receipt age", async () => {
  const at = Math.floor(Date.now() / 1000) - 14 * 86400;
  data.history.mockResolvedValueOnce({
    asset: "solana:mainnet-beta/native",
    span: "30d",
    points: [[at, 125]],
  });
  render(<NetworkFee chain="solana:mainnet" fee="0.001 SOL" at={at} />);
  expect(await screen.findByText("≈ $0.13")).toBeTruthy();
  expect(data.history).toHaveBeenLastCalledWith(
    "solana:mainnet-beta/native",
    "30d",
  );
});

it("keeps the native amount on testnets, mismatches and unavailable or stale prices", async () => {
  const at = Math.floor(Date.now() / 1000);
  data.history.mockClear();
  const view = render(
    <NetworkFee chain="eip155:84532" fee="0.001 ETH" at={at} />,
  );
  view.rerender(<NetworkFee chain={chain} fee="0.001 USDC" at={at} />);
  view.rerender(<NetworkFee chain={chain} fee="0.001 ETH" />);
  expect(data.history).not.toHaveBeenCalled();
  data.history.mockResolvedValueOnce({
    asset: chain + "/native",
    span: "7d",
    points: [[at - 86400, 5000]],
  });
  view.rerender(<NetworkFee chain={chain} fee="0.001 ETH" at={at} />);
  await act(async () => {
    await data.history.mock.results[0].value;
  });
  expect(screen.getByText("0.001 ETH")).toBeTruthy();
  data.history.mockRejectedValueOnce(new Error("No price"));
  view.rerender(
    <NetworkFee chain="eip155:56" fee="0.00001234567 BNB" at={at} />,
  );
  expect(await screen.findByText("0.00001235 BNB")).toBeTruthy();
});
