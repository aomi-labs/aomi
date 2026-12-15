import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { afterEach, describe, expect, it } from "vitest";
import { PromotedToolParts, resolvePromotedToolParts } from "./registry";

afterEach(cleanup);

function toolPart(
  toolName: string,
  result: unknown,
  overrides: Partial<ToolCallMessagePart> = {},
): ToolCallMessagePart {
  return {
    type: "tool-call",
    toolCallId: `call-${toolName}`,
    toolName,
    args: {},
    argsText: "{}",
    result,
    ...overrides,
  };
}

describe("Inline tool results", () => {
  it("auto-promotes single-chain and multi-chain evm_get_token_holdings into a sortable DataTable", () => {
    const part = toolPart("evm_get_token_holdings", {
      chains: [
        {
          chain_id: 8453,
          chain_name: "Base",
          holdings: {
            chain_id: 8453,
            chain_name: "Base",
            holder: "0x1111111111111111111111111111111111111111",
            items: [
              {
                token_address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
                symbol: "USDC",
                name: "USD Coin",
                balance: "1250.5",
                price_usd: "1.00",
                value_usd: "1250.50",
              },
            ],
            hidden: { flagged: 2 },
          },
        },
        {
          chain_id: 1,
          chain_name: "Ethereum",
          holdings: {
            chain_id: 1,
            chain_name: "Ethereum",
            holder: "0x1111111111111111111111111111111111111111",
            items: [
              {
                token_address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
                symbol: "WETH",
                name: "Wrapped Ether",
                balance: "1.5",
                price_usd: "3000",
                value_usd: "4500",
              },
            ],
          },
        },
      ],
    });

    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);

    render(<PromotedToolParts parts={promoted} />);
    expect(screen.getByText("Token holdings")).toBeVisible();
    expect(screen.getByText("Total $5,751")).toBeVisible();
    expect(screen.getByText("2 flagged tokens hidden")).toBeVisible();

    // Default sort is Value descending: WETH ($4,500) before USDC ($1,250.50).
    const rows = screen.getAllByRole("row");
    expect(rows[1]).toHaveTextContent("WETH");
    expect(rows[2]).toHaveTextContent("USDC");

    // Clicking Value reverses to ascending.
    fireEvent.click(screen.getByRole("button", { name: "Value" }));
    const ascRows = screen.getAllByRole("row");
    expect(ascRows[1]).toHaveTextContent("USDC");
    expect(ascRows[2]).toHaveTextContent("WETH");
  });

  it("marks missing prices as a subtotal even on a complete page", () => {
    const part = toolPart("evm_get_token_holdings", {
      complete: true,
      items: [
        { symbol: "USDC", balance: "10", value_usd: "10" },
        { symbol: "OTHER", balance: "1", value_usd: null },
      ],
    });
    render(<PromotedToolParts parts={resolvePromotedToolParts([part])} />);
    expect(screen.getByText("Priced subtotal $10.00")).toBeVisible();
  });

  it("sorts exact decimal balances, scales base units and marks unknown decimals", () => {
    const part = toolPart("evm_get_token_holdings", {
      items: [
        { symbol: "LOW", balance: "1.000000000000000001" },
        { symbol: "HIGH", balance: "1.000000000000000002" },
        { symbol: "DUST", balance_raw: "1", decimals: 18 },
        { symbol: "RAW", balance_raw: "123456" },
      ],
    });
    render(<PromotedToolParts parts={resolvePromotedToolParts([part])} />);
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("HIGH");
    expect(screen.getByTitle("0.000000000000000001")).not.toHaveTextContent(
      /^0$/,
    );
    expect(screen.getByText("123456 raw")).toBeVisible();
    expect(screen.queryByText(/subtotal|total/i)).toBeNull();
  });

  it("auto-promotes svm_get_token_holdings with known mainnet token symbol resolution", () => {
    const part = toolPart("svm_get_token_holdings", {
      cluster: "mainnet-beta",
      owner: "HZpj6CD9R4asaSM98mkWzfgowfQnCGA5Hu6zcwoPvRpW",
      holdings: [
        {
          mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          ui_amount_string: "42.5",
          decimals: 6,
        },
      ],
    });

    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);
    render(<PromotedToolParts parts={promoted} />);
    expect(screen.getByText("Solana token holdings")).toBeVisible();
    expect(screen.getByRole("link", { name: "USDC" })).toHaveAttribute(
      "href",
      "https://solscan.io/token/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    );
  });

  it("auto-promotes list_transactions with explorer links and spam notice", () => {
    const hash = `0x${"a".repeat(64)}`;
    const part = toolPart("list_transactions", {
      transactions: [
        {
          chain: "base",
          chain_id: 8453,
          transaction_hash: hash,
          time: "2026-10-13T14:02:11Z",
          moves: [{ direction: "out", amount: "10", symbol: "USDC" }],
        },
      ],
      hidden_spam: 3,
    });

    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);
    render(<PromotedToolParts parts={promoted} />);
    expect(screen.getByText("Transactions")).toBeVisible();
    expect(screen.getByText("−10 USDC")).toBeVisible();
    expect(screen.getByText("3 spam transactions hidden")).toBeVisible();
    expect(screen.getByRole("link", { name: /0xaaaa/ })).toHaveAttribute(
      "href",
      `https://basescan.org/tx/${hash}`,
    );
  });

  it("auto-promotes review_approvals and flags unlimited allowances", () => {
    const part = toolPart("review_approvals", {
      chain_id: 8453,
      chain_name: "Base",
      approvals: [
        {
          symbol: "USDC",
          spender: "0x2222222222222222222222222222222222222222",
          spender_name: "Uniswap Permit2",
          allowance: "unlimited",
          unlimited: true,
        },
        {
          symbol: "WETH",
          spender: "0x3333333333333333333333333333333333333333",
          spender_name: "Aave V3",
          allowance: "2.5",
        },
      ],
    });

    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);
    render(<PromotedToolParts parts={promoted} />);
    expect(screen.getByText("Token approvals")).toBeVisible();
    expect(screen.getByText("Uniswap Permit2")).toBeVisible();
    expect(screen.getAllByText("Unlimited").length).toBeGreaterThanOrEqual(1);
  });

  it("promotes render_artifact tool calls into sandboxed artifact cards", () => {
    const part = toolPart("render_artifact", {
      kind: "html",
      title: "User Onboarding Sketch",
      content: "<main><h2>Step 1: Connect Wallet</h2></main>",
    });

    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);

    render(<PromotedToolParts parts={promoted} />);
    const iframe = screen.getByTitle("User Onboarding Sketch");
    expect(iframe).toHaveAttribute("sandbox", "");
  });

  it("silently ignores unregistered, errored, in-flight, or malformed tool parts", () => {
    const parts = [
      toolPart("evm_commit_txs", { commits: [] }),
      toolPart("evm_get_token_holdings", undefined),
      toolPart("evm_get_token_holdings", { error: "timeout" }),
      toolPart("evm_get_token_holdings", { items: [] }),
      toolPart("evm_get_token_holdings", { items: [] }, { isError: true }),
      toolPart("list_transactions", { transactions: [] }),
      toolPart("render_artifact", { kind: "python", content: "print(1)" }),
    ];

    expect(resolvePromotedToolParts(parts)).toEqual([]);
  });
});

it.each([
  [
    "schedule_cron",
    { status: "scheduled", trigger_at: 1800000000, recurrence_seconds: 3600 },
    "Every hour",
  ],
  [
    "wake_on_condition",
    { status: "armed", trigger_at: 1800000000, poll_seconds: 30 },
    "Watching",
  ],
  ["spawn_thread", { status: "spawned" }, "Run now"],
] as const)(
  "promotes %s with its actual scheduling result",
  (name, result, label) => {
    const part = toolPart(
      name,
      JSON.stringify({ ...result, cron_job_id: "job", intent: "Check prices" }),
    );
    render(<PromotedToolParts parts={resolvePromotedToolParts([part])} />);
    expect(screen.getByText("Scheduled")).toBeTruthy();
    expect(screen.getByText("Check prices")).toBeTruthy();
    expect(screen.getByText(new RegExp(label))).toBeTruthy();
  },
);
