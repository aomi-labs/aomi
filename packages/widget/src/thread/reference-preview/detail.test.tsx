import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CoinsIcon } from "@/icons/ui-icons";
import { TokenDetail } from "./identity";
import { receipt } from "./movement";

const data = vi.hoisted(() => ({
  load: vi.fn(),
  history: vi.fn(),
  tokens: [] as unknown[],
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
    controlled: boolean,
    amount: number,
  ) => ({
    wallet: { id: "w1", controlled: controlled ? ["mine"] : [] },
    address: controlled ? "mine" : "watch",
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
    await screen.findByRole("img", { name: "USDC price, 30 days" }),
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
              gas: { native_cost: "0.00000226", symbol: "ETH" },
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
