import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { CommitView } from "@aomi-labs/client";
import { networkFee, noTokensMoved, Settlement } from "./settlement";

const signer = "0x" + "1".repeat(40);
const at = Math.floor(Date.now() / 1000);
const chain = "eip155:8453";
const history = vi.fn(async () => ({
  asset: chain + "/native",
  span: "7d",
  points: [[at - 30, 1500]],
}));
vi.mock("@/portfolio/portfolio-context", async (actual) => ({
  ...(await actual<typeof import("@/portfolio/portfolio-context")>()),
  useOptionalPortfolio: () => ({ history }),
}));
vi.mock("@/wallet/context", async (actual) => ({
  ...(await actual<typeof import("@/wallet/context")>()),
  useAomiWalletKit: () => ({
    wallets: [signer, "0x" + "2".repeat(40)].map((address, index) => ({
      address,
      family: "evm",
      kind: "external",
      brand: "MetaMask",
      linked: true,
      linkedWalletId: index + 1,
    })),
  }),
}));
vi.mock("@/composer/capability-composer/tokens", async (actual) => ({
  ...(await actual<typeof import("@/composer/capability-composer/tokens")>()),
  useRegistryToken: () => undefined,
}));

it("shows one signer, transfer counterparties and a priced shared receipt", async () => {
  const recipient = "0x" + "3".repeat(40);
  const tx = {
    state: "confirmed",
    transaction_id: "shared",
    signer,
    network_fee: { amount: "0.000002279328811629", payer: "wallet" },
    effects: {
      balance_changes: [
        {
          asset: "0x" + "4".repeat(40),
          direction: "out",
          amount: "10",
          symbol: "USDC",
          counterparty: recipient,
        },
        {
          asset: "0x" + "5".repeat(40),
          direction: "in",
          amount: "9.999999",
          symbol: "aBasUSDC",
          counterparty: "0x" + "0".repeat(40),
        },
      ],
    },
  } as unknown as CommitView;
  const view = render(<Settlement chain={chain} at={at} batch={[tx, tx]} />);
  expect(view.container.textContent?.match(/0x1111…1111/g)).toHaveLength(1);
  expect(
    view.container.querySelector('[data-wallet-brand="metamask"]'),
  ).toBeTruthy();
  expect(screen.getByTitle(recipient).textContent).toBe("Sent");
  expect(view.container.textContent).not.toContain("0x0000");
  const fee = await screen.findByText("≈ $0.0034");
  fireEvent.click(fee);
  expect(fee.textContent).toBe("0.000002279328811629 ETH");
});

it("shows what a Solana run moved, keeping base58 addresses as they are", async () => {
  const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const tx = {
    state: "confirmed",
    transaction_id: "sig",
    signer,
    network_fee: { amount: "0.000005", payer: "wallet" },
    effects: {
      balance_changes: [
        { asset: "native", direction: "out", amount: "0.5", symbol: "SOL" },
        { asset: mint, direction: "in", amount: "68.42", symbol: mint },
      ],
    },
  } as unknown as CommitView;
  render(<Settlement chain="solana:mainnet" at={at} batch={[tx]} />);
  expect(screen.getByText("−0.5")).toBeVisible();
  expect(screen.getByText("+68.42")).toBeVisible();
  expect(screen.getByTitle(mint)).toHaveTextContent("EPjF");
  expect(screen.getByText("Network fee")).toBeVisible();
});

const tx = (overrides: Partial<CommitView>) =>
  ({
    state: "failed",
    failure_code: "commit_chain_reverted",
    transaction_id: "0xa",
    review: { request: { type: "execute_evm" } },
    ...overrides,
  }) as unknown as CommitView;

it("totals each transaction's fee once, and only what the wallet paid", () => {
  const paid = (transaction_id: string, amount = "0.000001") =>
    tx({ transaction_id, network_fee: { amount, payer: "wallet" } });
  expect(networkFee([paid("0xa"), paid("0xa")])).toBe("0.000001");
  expect(networkFee([paid("0xa"), paid("0xb", "0.000002")])).toBe("0.000003");
  // One nobody reported leaves no total to state.
  expect(networkFee([paid("0xa"), tx({ transaction_id: "0xb" })])).toBe(
    undefined,
  );
  expect(
    networkFee([tx({ network_fee: { amount: "1", payer: "sponsor" } })]),
  ).toBe(undefined);
  expect(networkFee([tx({ transaction_id: null })])).toBe(undefined);
});

it("says no tokens moved only when that is certain", () => {
  const attempt = {
    attempt_id: "a",
    transport: "browser_send",
    state: "awaiting_wallet",
    transaction_id: null,
    failure_code: null,
  } as CommitView["wallet_attempt"];
  const approval = { spender: "0x2" };
  const unsent = { transaction_id: null, failure_code: "commit_expired" };
  const landed = (effects: unknown) =>
    tx({
      state: "confirmed",
      failure_code: null,
      effects: effects as CommitView["effects"],
    });
  const approved = landed({ balance_changes: [], approvals: [approval] });

  expect(noTokensMoved([tx({})])).toBe(true);
  expect(noTokensMoved([tx({ ...unsent, state: "expired" })])).toBe(true);
  expect(noTokensMoved([approved, tx({})])).toBe(true);

  // Its wallet was asked, it is still out, or nobody read what it did.
  expect(
    noTokensMoved([
      tx({ ...unsent, state: "expired", wallet_attempt: attempt }),
    ]),
  ).toBe(false);
  expect(noTokensMoved([tx({}), tx({ state: "submitted" })])).toBe(false);
  expect(noTokensMoved([tx({ failure_code: "commit_unknown" })])).toBe(false);
  expect(noTokensMoved([landed(null)])).toBe(false);
  expect(noTokensMoved([landed({ balance_changes: [], approvals: [] })])).toBe(
    false,
  );
  expect(
    noTokensMoved([
      landed({
        balance_changes: [{ asset: "native", direction: "out", amount: "1" }],
        approvals: [approval],
      }),
    ]),
  ).toBe(false);
});
