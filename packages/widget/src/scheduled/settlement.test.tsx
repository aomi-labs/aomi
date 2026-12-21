import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { CommitView } from "@aomi-labs/client";
import { Settlement } from "./settlement";
import { SignerLabel } from "./run-details";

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
    effects: {
      gas: { native_cost: "0.000002279328811629" },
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
  const view = render(
    <>
      <SignerLabel address={signer} />
      <Settlement chain={chain} at={at} batch={[tx, tx]} />
    </>,
  );
  expect(view.container.textContent?.match(/0x1111…1111/g)).toHaveLength(1);
  expect(
    view.container.querySelector('[data-wallet-brand="metamask"]'),
  ).toBeTruthy();
  expect(screen.getByTitle(recipient).textContent).toBe("Sent to 0x3333…3333");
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
    effects: {
      gas: { native_cost: "0.000005", symbol: "SOL" },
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
