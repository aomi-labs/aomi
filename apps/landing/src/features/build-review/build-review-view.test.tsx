import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReviewError, type BuildPreview } from "./build-review-api";
import { BuildReviewView, describeLine, expiryText } from "./build-review-view";

const NOW = 1_767_225_000_000;

const BUILD: BuildPreview = {
  id: "bld_0123456789abcdef0123456789abcdef",
  chain: "evm:8453",
  digest: "ab".repeat(32),
  state: "ready",
  expires_at: NOW / 1000 + 600,
  txs: [
    { summary: "Approve 100 USDC for the Uniswap router" },
    { summary: "Swap 100 USDC → ETH on Uniswap" },
  ],
  effects: {
    balances: [
      {
        step: 2,
        amount: "100000000",
        symbol: "USDC",
        direction: "out",
        decimals: 6,
      },
      {
        step: 2,
        amount: "31000000000000000",
        symbol: "ETH",
        direction: "in",
        decimals: 18,
      },
    ],
    approvals: [{ step: 1, asset: "USDC", amount: "100000000" }],
  },
  fees: {
    gas: { units: "184000", priceWei: "6000000", nativeCost: "0.000001104" },
    fees: [{ kind: "pool", amount: "50000", symbol: "USDC" }],
  },
  price: {
    asset: "USDC",
    amount_atomic: "12000",
    unit: "gas",
    quantity: "184000",
    rate: "0.0000000652",
  },
  policy: {
    wallet: "wal_main",
    passes: false,
    blocked_by: ["Daily outflow limit of 50 USDC"],
    fix: "Raise the daily limit in the portal, then reload.",
  },
  review_url: "https://aomi.dev/b/bld_0123456789abcdef0123456789abcdef#cap_x",
};

describe("BuildReviewView", () => {
  it("shows the chain, every transaction with effects and fees, the price and the verdict", () => {
    render(<BuildReviewView build={BUILD} chainLabel="Base" now={NOW} />);

    expect(
      screen.getByRole("heading", { name: "Review this Build" }),
    ).toBeVisible();
    expect(screen.getByTestId("build-state")).toHaveTextContent("Ready");
    expect(screen.getByText("Base")).toBeVisible();
    expect(screen.getByText("Expires in 10 minutes")).toBeVisible();

    const txs = within(
      screen.getByRole("heading", { name: "2 transactions" }).parentElement!,
    ).getAllByRole("listitem");
    expect(txs[0]).toHaveTextContent("Approve 100 USDC for the Uniswap router");
    expect(txs[1]).toHaveTextContent("Swap 100 USDC → ETH on Uniswap");
    expect(txs).toHaveLength(2);
    expect(screen.getAllByText("Effects")).toHaveLength(1);
    expect(screen.getAllByText("Fees")).toHaveLength(1);
    expect(screen.getByText(/symbol: ETH · direction: in/)).toBeVisible();
    expect(
      screen.getByText("step: 1 · asset: USDC · amount: 100000000"),
    ).toBeVisible();
    expect(
      screen.getByText(/units: 184000.*nativeCost: 0.000001104/),
    ).toBeVisible();
    expect(
      screen.getByText("kind: pool · amount: 50000 · symbol: USDC"),
    ).toBeVisible();

    expect(screen.getByTestId("build-price")).toHaveTextContent("0.012 USDC");
    expect(
      screen.getByText("184000 gas at 0.0000000652 USDC per gas"),
    ).toBeVisible();

    expect(screen.getByText("Blocked by the rules of wal_main")).toBeVisible();
    expect(screen.getByText("Daily outflow limit of 50 USDC")).toBeVisible();
    expect(
      screen.getByText("Raise the daily limit in the portal, then reload."),
    ).toBeVisible();
  });

  it("marks sent transactions with an explorer link", () => {
    const hash = `0x${"12".repeat(32)}`;
    render(
      <BuildReviewView
        build={{ ...BUILD, state: "purchased" }}
        chainLabel="Base"
        now={NOW}
        sent={[{ index: 0, hash, href: `https://basescan.org/tx/${hash}` }]}
      />,
    );

    expect(screen.getByTestId("build-state")).toHaveTextContent("Paid");
    expect(screen.getByLabelText("Sent")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /0x12121212/ })).toHaveAttribute(
      "href",
      `https://basescan.org/tx/${hash}`,
    );
  });

  it("renders a free Build, a passing verdict and an error's reason and fix", () => {
    render(
      <BuildReviewView
        build={{
          ...BUILD,
          chain: "solana",
          price: { asset: "USDC", amount_atomic: "0" },
          policy: { wallet: null, passes: true },
          txs: [BUILD.txs[0]],
        }}
        chainLabel="Solana"
        now={NOW}
        error={
          new ReviewError({
            code: "signature_rejected",
            reason: "The payment signature was declined in your wallet.",
            fix: "Choose Pay and sign again and approve the signature.",
          })
        }
        actions={<button type="button">Sign</button>}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "1 transaction" }),
    ).toBeVisible();
    expect(screen.getByTestId("build-price")).toHaveTextContent("Free");
    expect(screen.getByText("Passes the wallet's rules")).toBeVisible();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "The payment signature was declined in your wallet.",
    );
    expect(alert).toHaveTextContent(
      "Choose Pay and sign again and approve the signature.",
    );
    expect(alert).toHaveTextContent("signature_rejected");
    expect(screen.getByRole("button", { name: "Sign" })).toBeVisible();
  });

  it("says when no policy applies", () => {
    render(
      <BuildReviewView
        build={{ ...BUILD, policy: null }}
        chainLabel="Base"
        now={NOW}
      />,
    );
    expect(
      screen.getByText(
        "No wallet policy applies. You sign every transaction yourself.",
      ),
    ).toBeVisible();
  });
});

describe("describeLine", () => {
  it("reads sentences, summaries and plain records", () => {
    expect(describeLine("Gas: 0.1 ETH")).toBe("Gas: 0.1 ETH");
    expect(describeLine({ summary: "−1 SOL", asset: "SOL" })).toBe("−1 SOL");
    expect(describeLine({ max_outflow: "5", window: { hours: 24 } })).toBe(
      'max outflow: 5 · window: {"hours":24}',
    );
  });
});

describe("expiryText", () => {
  it("counts down and then says expired", () => {
    expect(expiryText(NOW / 1000 + 7_200, NOW)).toBe("Expires in 2 hours");
    expect(expiryText(NOW / 1000 + 30, NOW)).toBe("Expires in 30 seconds");
    expect(expiryText(NOW / 1000 - 1, NOW)).toBe("Expired");
  });
});
