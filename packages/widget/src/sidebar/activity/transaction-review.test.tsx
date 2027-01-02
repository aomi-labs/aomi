import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AomiCommitRules, WalletActionRequest } from "@aomi-labs/client";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { TransactionReview } from "./transaction-review";
import { simulation, transactionSafety } from "./test-fixtures";

const walletRows = vi.hoisted(() => ({ current: [] as unknown[] }));
vi.mock("@/wallet/context", async (original) => {
  const actual = await original<typeof import("@/wallet/context")>();
  return {
    ...actual,
    useAomiWalletKit: () => ({
      ...actual.AOMI_BOOTING_WALLET_KIT,
      wallets: walletRows.current,
    }),
  };
});

const SIGNER = "0x1111111111111111111111111111111111111111";
const SPENDER = "0x2222222222222222222222222222222222222222";
const transactions = (count: number): WalletActionRequest => ({
  type: "execute_evm",
  transactions: Array.from({ length: count }, (_, index) => ({
    chain_id: 8453,
    from: SIGNER,
    to: "0x2222222222222222222222222222222222222222",
    data: `0x0${index}`,
    label: `Swap ${index + 1}`,
    kind: "swap",
  })),
  simulation: simulation(),
});
const message: WalletActionRequest = {
  type: "sign",
  requestId: "evm-message:abc",
  chainFamily: "evm",
  executionKind: "evm_message",
  signer: SIGNER,
  chainId: 8453,
  description: "Sign in to Hoodit",
  payloads: [{ kind: "evm_personal", message: "Sign in to Hoodit." }],
};

function show(
  request: WalletActionRequest,
  props: Partial<Parameters<typeof TransactionReview>[0]> = {},
) {
  return render(
    <TransactionReview
      review={{ id: "review", revision: 1, request }}
      onApprove={vi.fn()}
      onReject={vi.fn()}
      {...props}
    />,
  );
}

const judged = (extra: Partial<AomiCommitRules> = {}): AomiCommitRules => ({
  verdict: "go",
  revision: 3,
  title: "Within your rules",
  coverage: "full",
  reasons: [],
  access: [],
  checks: [],
  ...extra,
});

describe("TransactionReview labels", () => {
  afterEach(cleanup);

  it("keeps the outline while connecting, checking or sending", () => {
    for (const props of [
      { connect: { label: "Connect wallet", onClick: vi.fn() } },
      { approving: true, pendingLabel: "Checking…" },
      { submitting: true },
    ]) {
      const { container } = show(transactions(1), props);
      expect(screen.getByRole("button", { name: "Reject" })).toHaveClass(
        "border-aomi-action-danger-line",
      );
      expect(container.querySelectorAll("footer button")).toHaveLength(2);
      cleanup();
    }
  });

  it("explains an expired quote once and leaves only solid Reject request", () => {
    const request = transactions(2);
    if (request.type !== "execute_evm") throw new Error("Expected EVM legs");
    const { container } = show(
      {
        ...request,
        transactions: request.transactions.map((leg, index) =>
          index === 0 ? { ...leg, expires_at: 1 } : leg,
        ),
      },
      {
        status: "This quote expired. Ask for a fresh one.",
        onApproveAll: vi.fn(),
      },
    );
    expect(screen.getAllByText(/expired/i)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Reject request" })).toHaveClass(
      "bg-aomi-action-danger-bg",
    );
    expect(container.querySelectorAll("footer button")).toHaveLength(1);
  });

  it("names what the group does, singular and plural", () => {
    show(transactions(1));
    expect(
      screen.getByRole("button", { name: "Sign transaction" }),
    ).toBeEnabled();
    cleanup();
    show(transactions(3));
    const send = screen.getByRole("button", { name: "Sign 3 transactions" });
    expect(send).toBeEnabled();
    expect(within(send).getByText("Sign 3")).toHaveClass(
      "@max-[14.5rem]/review:inline",
    );
    expect(within(send).getByText("Sign 3 transactions")).toHaveClass(
      "@max-[14.5rem]/review:hidden",
    );
    cleanup();
    show(message, { approving: true });
    expect(screen.getByRole("button", { name: "Signing…" })).toBeDisabled();
  });

  it("splits off Submit all only while idle", () => {
    const queued = {
      onApproveAll: vi.fn(),
      batchProgress: { current: 1, total: 2 },
    };
    const { rerender } = show(transactions(2), queued);
    expect(screen.getByRole("button", { name: "Sign 1 of 2" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Sign all" })).toBeEnabled();

    rerender(
      <TransactionReview
        review={{ id: "review", revision: 1, request: transactions(2) }}
        onApprove={vi.fn()}
        onReject={vi.fn()}
        submitting
        {...queued}
      />,
    );
    expect(screen.getByRole("button", { name: "Signing…" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Sign all" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Working/ })).toBeNull();
  });

  it("shows the simulated fee in full where the host counts no gas units", () => {
    const request = transactions(1);
    show({
      ...request,
      simulation: {
        ...simulation(),
        fees: [
          { asset: "native", amount: "12345000", decimals: 9, symbol: "SOL" },
        ],
      },
    } as WalletActionRequest);
    expect(screen.getByText("0.012345 SOL")).toBeInTheDocument();
  });

  it("shows the host's network fee after the signing wallet: USD when priced, else native", () => {
    const request = transactions(1);
    show({
      ...request,
      simulation: {
        ...simulation(),
        networkFee: "0.0000014 ETH",
        networkFeeUsd: "< $0.01",
      },
    } as WalletActionRequest);
    const fee = screen.getByTitle("Network fee ≈ 0.0000014 ETH (< $0.01)");
    expect(fee).toHaveTextContent("Network fee< $0.01");
    expect(fee.parentElement).toBe(
      screen.getByLabelText(`Signing wallet ${SIGNER}`).closest("p"),
    );
    expect(fee).toHaveClass("shrink-0");
    cleanup();
    show({
      ...request,
      simulation: { ...simulation(), networkFee: "0.000005 SOL" },
    } as WalletActionRequest);
    expect(screen.getByTitle("Network fee ≈ 0.000005 SOL")).toHaveTextContent(
      "Network fee0.000005 SOL",
    );
  });

  it("says who pays the network as Commit Service does, whatever was simulated", () => {
    const request = (networkFee: string) =>
      ({
        ...transactions(1),
        simulation: { ...simulation(), networkFee },
      }) as WalletActionRequest;
    show(request("Sponsored"), {
      agent: "Trading",
      maxFee: { amount: "0.000123411", payer: "wallet" },
    });
    expect(
      screen.getByTitle(
        "Network fee: at most 0.000123411 ETH, from this wallet",
      ),
    ).toHaveTextContent("Network feeUp to 0.00013 ETH");
    expect(screen.queryByText("Free")).toBeNull();
    cleanup();
    show(request("0.0000014 ETH"), {
      agent: "Trading",
      maxFee: { amount: "0", payer: "sponsor" },
    });
    expect(screen.getByTitle("Network fee: paid by Aomi")).toHaveTextContent(
      "Network feeFree",
    );
  });

  it("names the signing wallet as the trace's pill does, then the fee", () => {
    const request = {
      ...transactions(1),
      simulation: {
        ...simulation(),
        networkFee: "0.0000014 ETH",
        networkFeeUsd: "$0.03",
      },
    } as WalletActionRequest;
    show(request, {
      review: {
        id: "review",
        revision: 1,
        request,
        chips: [
          {
            kind: "wallet",
            label: "Rabby",
            icon: "wallet:rabby",
            address: SIGNER.toUpperCase().replace("0X", "0x"),
          },
        ],
      },
    });
    const line = screen
      .getByLabelText(`Signing wallet ${SIGNER}`)
      .closest("p")!;
    expect(line).toHaveTextContent("Rabby0x1111…1111Network fee$0.03");
    expect(line.querySelector("[data-wallet-brand]")).toHaveAttribute(
      "data-wallet-brand",
      "rabby",
    );
  });

  it("keeps Send when the server allows a request whose simulation failed", () => {
    const request = transactions(1);
    if (request.type !== "execute_evm") throw new Error("Expected EVM legs");
    const failed = {
      ...request,
      simulation: { ...simulation(), status: "failed" as const },
    };
    show(failed);
    expect(screen.queryByRole("button", { name: /Send/ })).toBeNull();
    cleanup();
    show({
      ...failed,
      transactionSafety: {
        assessment: {
          version: 1,
          candidateDigest: "candidate",
          assessmentDigest: "assessment",
          registryVersion: "1",
          state: "complete",
          coverage: "generic",
          supportedOperationCount: 0,
          totalOperationCount: 1,
          checks: [],
          findings: [],
          limitations: [],
        },
        decision: {
          assessmentDigest: "assessment",
          eligibility: "asks",
          reasonCode: "simulation_failed",
        },
        authority: { eligibility: "eligible", reasonCode: "authority_valid" },
        simulationStatus: "failed",
      },
    });
    expect(
      screen.getByRole("button", { name: "Sign transaction" }),
    ).toBeEnabled();
    expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled();
  });

  it("says a safety finding and the same simulation warning once", () => {
    const request = transactions(1);
    show({
      ...request,
      simulation: { ...simulation(), warnings: ["This contract is new."] },
      transactionSafety: {
        assessment: {
          coverage: "generic",
          findings: [
            {
              id: "f1",
              severity: "warning",
              message: "This contract is new.",
            },
          ],
          limitations: [],
        },
        decision: { eligibility: "asks", reasonCode: "over_rule" },
        authority: { eligibility: "eligible", reasonCode: "authority_valid" },
      },
    } as unknown as WalletActionRequest);
    expect(screen.getAllByText("This contract is new.")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Sign transaction" }),
    ).toBeEnabled();
  });

  it("waits for a check that has not answered", () => {
    const { container } = show(
      {
        ...transactions(1),
        simulation: { ...simulation(), status: "unavailable" },
      } as WalletActionRequest,
      { approveHref: "https://aomi.dev" },
    );
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelectorAll("footer button")).toHaveLength(2);
  });

  it("leaves a limited approval to the card and still warns about the rest", () => {
    const request = transactions(1);
    show({
      ...request,
      transactionSafety: {
        assessment: {
          coverage: "generic",
          findings: [
            {
              id: "f1",
              code: "bounded_approval_exposure",
              severity: "warning",
              message: "Approval leaves a nonzero spending allowance",
            },
            {
              id: "f2",
              code: "unknown_contract",
              severity: "warning",
              message: "This contract is new.",
            },
          ],
          limitations: [],
        },
        decision: {
          eligibility: "eligible",
          reasonCode: "no_critical_findings",
        },
        authority: { eligibility: "eligible", reasonCode: "authority_valid" },
      },
    } as unknown as WalletActionRequest);
    expect(screen.queryByText(/nonzero spending allowance/)).toBeNull();
    expect(screen.getByText("This contract is new.")).toBeVisible();
  });

  const drain = "This gives a stranger your whole balance.";
  it("names a critical finding once: as a warning, or as what the rules ask", () => {
    const base = transactions(1) as Extract<
      WalletActionRequest,
      { type: "execute_evm" }
    >;
    const request = {
      ...base,
      simulation: { ...base.simulation, warnings: [drain] },
      transactionSafety: {
        assessment: {
          coverage: "supported",
          findings: [
            { id: "f1", code: "drain", severity: "critical", message: drain },
          ],
          limitations: [],
        },
        decision: { eligibility: "eligible", reasonCode: "x" },
        authority: { eligibility: "eligible", reasonCode: "authority_valid" },
      },
    } as unknown as WalletActionRequest;
    // No rules, or rules that do not ask about it.
    for (const rules of [undefined, judged()]) {
      show(request, { rules });
      expect(screen.getAllByText(drain)).toHaveLength(1);
      cleanup();
    }
    show(request, {
      rules: judged({
        verdict: "owner",
        title: "Needs you",
        reasons: [
          { kind: "warning", needs: "owner", text: drain, chain: null },
        ],
      }),
    });
    expect(screen.getAllByText(drain)).toHaveLength(1);
  });

  it("says how much the guards cover, and what they made sure of in each step", () => {
    const labelled = (labels: string[], safety: object) => {
      const request = transactions(labels.length);
      return {
        ...request,
        transactions: (
          request as Extract<WalletActionRequest, { type: "execute_evm" }>
        ).transactions.map((tx, index) => ({ ...tx, label: labels[index]! })),
        transactionSafety: safety,
      } as WalletActionRequest;
    };
    const rows = () =>
      [
        ...screen
          .getByRole("button", { expanded: false })
          .parentElement!.querySelectorAll("p"),
      ]
        .map((row) => row.textContent)
        .slice(1);
    show(
      labelled(
        ["Approve USDC for Aave", "Supply USDC to Aave\npool(0x1)"],
        transactionSafety([["Exact amount", "only Aave"], []]),
      ),
    );
    expect(
      screen.getByRole("button", { name: "Simulation passed · Full coverage" }),
    ).toHaveAttribute("aria-expanded", "false");
    // A step no guard put into words is still covered: it says no more.
    expect(rows()).toEqual(["ApproveExact amount, only Aave", "Supply"]);
    cleanup();

    show(
      labelled(
        ["Send 1 USDC"],
        transactionSafety([[]], {
          coverage: "partial",
          limitations: [
            {
              code: "unexpected_recipient",
              operationIds: ["0"],
              message: "Goes to an address that is not this wallet",
            },
          ],
        }),
      ),
    );
    screen.getByRole("button", {
      name: "Simulation passed · Partial coverage",
    });
    expect(rows()).toEqual(["SendGoes to an address that is not this wallet"]);
    cleanup();

    show(
      labelled(
        ["0xdeadbeef"],
        transactionSafety([[]], {
          coverage: "generic",
          limitations: [
            {
              code: "unsupported_operation",
              operationIds: ["0"],
              message:
                "This deployment and operation has no supported guard profile",
            },
          ],
        }),
      ),
    );
    screen.getByRole("button", { name: "Simulation passed · No coverage" });
    expect(rows()).toEqual(["ContractNo package knows it"]);
    expect(
      screen.getByRole("button", { name: "Sign transaction" }),
    ).toBeEnabled();
  });

  it("names your own wallet when a send goes there", () => {
    walletRows.current = [
      { kind: "agent", family: "evm", address: SPENDER, label: "Test" },
    ];
    const request = {
      ...transactions(1),
      transactionSafety: transactionSafety([[]], {
        coverage: "partial",
        limitations: [
          {
            code: "unexpected_recipient",
            operationIds: ["0"],
            message: "Goes to an address that is not this wallet",
          },
        ],
      }),
    } as Extract<WalletActionRequest, { type: "execute_evm" }>;
    request.transactions[0]!.label = "Send 1 USDC";
    show(request, {
      review: {
        id: "review",
        revision: 1,
        request,
        details: [
          {
            label: "Recipient",
            chip: {
              kind: "address",
              chain: "eip155:8453",
              address: SPENDER,
              label: "0x2222…2222",
            },
          },
        ] as never,
      },
    });
    walletRows.current = [];
    expect(screen.getByText("To Test, your agent wallet")).toBeInTheDocument();
  });

  it("always names who gets the money, also when something small comes back", () => {
    const sends = (incoming: boolean) => {
      const request = transactions(1);
      const change = {
        account: request.transactions[0]!.from,
        asset: "native",
        amount: "1",
        symbol: "ETH",
        decimals: 18,
      };
      (request.simulation as { balanceChanges: unknown[] }).balanceChanges = [
        { ...change, direction: "out" },
        ...(incoming
          ? [
              {
                ...change,
                amount: "0.0001",
                asset: SPENDER,
                symbol: "USDC",
                direction: "in",
              },
            ]
          : []),
      ];
      show(request, {
        review: {
          id: "review",
          revision: 1,
          request,
          details: [
            {
              label: "Recipient",
              chip: {
                kind: "address",
                chain: "eip155:8453",
                address: SPENDER,
                label: "0x2222…2222",
              },
            },
          ] as never,
        },
      });
    };
    for (const incoming of [false, true]) {
      sends(incoming);
      expect(screen.getByText("To 0x2222…2222")).toBeVisible();
      cleanup();
    }
  });

  describe("a trade with a loan that is paid back at once", () => {
    const stranger = "0x9999999999999999999999999999999999999999";
    const loan = (rules: object = {}) => {
      const request = transactions(1);
      const change = (direction: string, amount: string) => ({
        asset: SPENDER,
        direction,
        amount,
        symbol: "USDC",
        decimals: 0,
      });
      const allow = (amount: string, spender: string) => ({
        standard: "erc20",
        kind: "allowance",
        asset: SPENDER,
        symbol: "USDC",
        decimals: 0,
        amount,
        spender,
      });
      Object.assign(request.simulation!, {
        balanceChanges: [change("in", "450"), change("out", "450")],
        approvals: [
          allow("450", SPENDER),
          allow("7", stranger),
          allow("0", SPENDER),
        ],
      });
      show(request, {
        rules: {
          verdict: "go",
          revision: 1,
          title: "Within your rules",
          coverage: "full",
          reasons: [],
          access: [],
          checks: [],
          loans: [{ text: "Flash loan: 450 USDC from Morpho" }],
          moves: [
            {
              deed: "spend",
              text: "445 USDC into Aave",
              symbol: "USDC",
              token: "u",
            },
            {
              deed: "borrow",
              text: "Borrow 450 USDC from Aave",
              symbol: "USDC",
              token: "u",
            },
            {
              deed: "send",
              text: "5 USDC to Rent",
              symbol: "USDC",
              token: "u",
              address: stranger,
              name: "Rent",
            },
            {
              deed: "send",
              text: "2 USDC to 0x9999…9999",
              symbol: "USDC",
              token: "u",
              address: stranger,
            },
          ],
          ...rules,
        } as never,
      });
    };

    it("starts with what the rules say, who gets money and what may still be spent", () => {
      loan();
      const lines = screen.getAllByTestId("result-line");
      expect(lines.map((line) => line.textContent)).toEqual([
        expect.stringContaining("Borrow 450 USDC from Aave"),
        expect.stringContaining("5 USDC to Rent0x9999…9999"),
        expect.stringMatching(/2 USDC to 0x9999…9999$/),
      ]);
      expect(screen.queryByTestId("asset-effect")).toBeNull();
      const [stays, ...gone] = screen.getAllByTestId("approval-effect");
      expect(stays).toHaveTextContent("0x9999…9999 can spend");
      expect(gone).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: "Every step" }));
      expect(screen.queryByTestId("result-line")).toBeNull();
      expect(
        screen.getByLabelText("Simulated wallet impact").dataset.changeCount,
      ).toBe("2");
      fireEvent.click(screen.getByRole("button", { name: "Result" }));
      expect(screen.getAllByTestId("result-line")).toHaveLength(3);
    });

    it("shows what is left of the amounts, and fixed permissions as one line", () => {
      const weth = `0x${"4".repeat(40)}`;
      const usdc = {
        asset: SPENDER,
        symbol: "USDC",
        decimals: 6,
        account: SIGNER,
      };
      const allow = (spender: string, more: object = {}) => ({
        ...usdc,
        standard: "erc20",
        kind: "allowance",
        amount: "100000000",
        chainId: 8453,
        spender,
        ...more,
      });
      const moved = (direction: string, amount: string, more: object = {}) => ({
        ...usdc,
        direction,
        amount,
        ...more,
      });
      const request = transactions(1);
      Object.assign(request.simulation!, {
        balanceChanges: [
          moved("in", "50000000"),
          moved("out", "100000000"),
          moved("in", "61764788648224854", {
            asset: weth,
            symbol: "WETH",
            decimals: 18,
          }),
          moved("in", "50000001", {
            asset: stranger,
            symbol: "USDC-debt",
            name: "Aave Base USDC debt",
            debt: true,
          }),
          moved("in", "50000001"),
          moved("out", "50000000"),
        ],
        approvals: [
          allow(SPENDER),
          allow(stranger, { amount: "61764788648224854", decimals: 18 }),
          allow(weth, { amount: undefined, unlimited: true }),
        ],
        positions: [
          {
            id: "pool",
            app: "aave",
            chain: "eip155:8453",
            side: "debt",
            asset: SPENDER,
            symbol: "USDC",
            decimals: 6,
            before: "0",
            after: "50000001",
          },
        ],
      });
      const named = (address: string, label: string) => ({
        label: "Spender",
        chip: { kind: "contract", chain: "eip155:8453", address, label },
      });
      show(request, {
        review: {
          id: "review",
          revision: 1,
          request,
          details: [
            named(SPENDER, "Uniswap SwapRouter02"),
            named(stranger, "Aave V3 pool"),
          ] as never,
        },
        rules: judged({
          access: [
            { app: "uniswap", name: "Uniswap access", allowed: true },
            { app: "aave", name: "Aave access", allowed: true },
          ],
          loans: [{ text: "Flash loan: 50 USDC from Morpho", from: "Morpho" }],
          moves: [
            { deed: "spend", text: "50 USDC into Aave or Uniswap" },
            { deed: "borrow", text: "Borrow 50.000001 USDC from Aave" },
          ],
        }),
      });
      expect(
        screen.getAllByTestId("asset-effect").map((row) => row.textContent),
      ).toEqual([
        expect.stringContaining("−50 USDC"),
        expect.stringContaining("+0.06176 WETH"),
        expect.stringMatching(/^USDCDebt in Aave.*50/),
      ]);
      expect(screen.queryByTestId("result-line")).toBeNull();
      expect(screen.queryByTestId("position-effect")).toBeNull();
      // A permission without a limit is never folded away.
      expect(screen.getAllByTestId("approval-effect")).toHaveLength(1);
      const fixed = screen.getByTestId("exact-permissions");
      expect(fixed).toHaveTextContent("2 permissionsUniswap, Aave");
      fireEvent.click(fixed);
      expect(screen.getAllByTestId("approval-effect")).toHaveLength(3);
    });

    it.each([
      ["the server doesn’t tell", { moves: undefined }],
      ["the rules don’t know all of it", { coverage: "partial" }],
      ["it has no loan", { loans: undefined }],
    ])("shows its steps when %s", (_, rules) => {
      loan(rules);
      expect(screen.queryByTestId("result-line")).toBeNull();
      expect(screen.queryByRole("button", { name: "Every step" })).toBeNull();
      expect(screen.getAllByTestId("approval-effect").length).toBeGreaterThan(
        1,
      );
    });
  });

  const aave = (asked: string, over: boolean) => ({
    limit: "aave",
    name: "Aave today",
    token: "usdc",
    symbol: "USDC",
    amount: "0.03",
    used: "0.01",
    asked,
    over,
    on_chain: false,
  });
  const safe = () =>
    ({
      ...transactions(1),
      transactionSafety: transactionSafety([[]]),
    }) as WalletActionRequest;

  it("says one thing for a request within the rules, and opens to its limits", () => {
    show(safe(), { rules: judged({ checks: [aave("0.01", false)] }) });
    expect(
      screen.getByRole("button", { name: "Within your rules · Full coverage" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/Simulation passed/)).toBeNull();
    expect(screen.getByLabelText("Rules").textContent).toBe(
      "Aave today0.02 / 0.03 USDC",
    );
    expect(
      screen.getByRole("button", { name: "Sign transaction" }),
    ).toBeEnabled();
  });

  it("shows one limit twice when Aomi and the chain both count it", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const aomi = aave("0.03", true);
    const chain = { ...aomi, name: "Base", on_chain: true };
    show(safe(), {
      rules: judged({ verdict: "owner", checks: [aomi, chain] }),
    });
    expect(screen.getByLabelText("Rules").children).toHaveLength(2);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it("offers nothing to open when the rules have nothing more to say", () => {
    show(safe(), { rules: judged() });
    const line = screen.getByRole("button", {
      name: "Within your rules · Full coverage",
    });
    expect(line).toBeDisabled();
    expect(line).not.toHaveAttribute("aria-expanded");
    expect(line.querySelectorAll("svg")).toHaveLength(1);
    cleanup();
    // Its only reason is the line itself.
    const title = "You sign every request";
    show(safe(), {
      rules: judged({
        verdict: "ask",
        title,
        reasons: [{ kind: "ask", text: title }] as never,
      }),
    });
    expect(screen.getByRole("button", { name: title })).toBeDisabled();
  });

  it("draws a limit's token with the logo the catalog names", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "Image",
      class {
        set src(url: string) {
          asked.push(url);
        }
      },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/rules/catalog")
          ? Response.json({
              apps: [],
              tokens: [
                {
                  id: "usdc",
                  symbol: "USDC",
                  name: "USD Coin",
                  icon: "token:usdc-r0123456789ab",
                  chains: [],
                },
              ],
              chains: [],
            })
          : new Response(null, { status: 404 }),
      ),
    );
    try {
      show(safe(), { rules: judged({ checks: [aave("0.03", true)] }) });
      // The token's plain id has no icon route.
      await waitFor(() =>
        expect(asked).toContain("/api/tokens/usdc-r0123456789ab/icon"),
      );
      expect(asked).not.toContain("/api/tokens/usdc/icon");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("opens by itself over a limit, and offers to raise it", () => {
    const onRaise = vi.fn();
    const onApprove = vi.fn();
    show(safe(), {
      rules: judged({
        verdict: "ask",
        title: "20 USDC over Aave limit",
        reasons: [
          {
            kind: "limit",
            needs: "tap",
            text: 'Over the limit "Spend 0.03 USDC a day" (Aave)',
            chain: null,
            limit: "aave",
            raise: { limit: "aave", amount: "0.04" },
          },
        ],
        access: [],
        checks: [
          { ...aave("0.03", false), limit: "all", name: "USDC", amount: "100" },
          aave("0.03", true),
        ],
      }),
      onApprove,
      onRaise,
    });
    expect(
      screen.getByRole("button", { name: "20 USDC over Aave limit" }),
    ).toHaveAttribute("aria-expanded", "true");
    // What it is over comes first.
    expect(
      within(screen.getByRole("list", { name: "Rules" }))
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual(["Aave today0.04 / 0.03 USDC", "USDC0.04 / 100 USDC"]);
    fireEvent.click(screen.getByRole("button", { name: "Sign once" }));
    expect(onApprove).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Raise limit" }));
    expect(onRaise).toHaveBeenCalledOnce();
  });

  it("signs once over two limits, which no one raise is enough for", () => {
    show(safe(), {
      rules: judged({
        verdict: "ask",
        title: "20 USDC over your limit",
        checks: [
          { ...aave("0.03", true), limit: "all", name: "Everywhere" },
          aave("0.03", true),
        ],
      }),
    });
    expect(screen.getByRole("button", { name: "Sign once" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Raise limit" })).toBeNull();
  });

  it("shows the apps and what the chain counts itself, each once", () => {
    const BASE = "eip155:8453";
    const base = { name: "Base", chain: BASE, on_chain: true };
    show(safe(), {
      rules: judged({
        verdict: "owner",
        title: "Over what the chain still allows",
        reasons: [
          {
            kind: "chain_limit",
            needs: "owner",
            text: "Over what the chain still allows on Base: 0.01 USDC left",
            chain: BASE,
          },
          {
            kind: "limit",
            needs: "tap",
            text: 'Over the limit "Spend 5 USDC a day" (Everywhere)',
            chain: null,
            limit: "other",
          },
        ],
        access: [
          { app: "aave", name: "Aave access", allowed: true, on_chain: true },
        ],
        // Base counts the same limit: one id, two rows.
        checks: [
          { ...aave("0.03", false), amount: "100" },
          { ...aave("0.03", true), ...base },
        ],
      }),
    });
    const rows = within(
      screen.getByRole("list", { name: "Rules" }),
    ).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      // Base's own row says the first reason, and hides no other.
      'Over the limit "Spend 5 USDC a day" (Everywhere)',
      "Aave accessAllowed",
      "Base0.04 / 0.03 USDC",
      "Aave today0.04 / 100 USDC",
    ]);
    expect(
      rows.map((row) => Boolean(row.querySelector("[data-shield=on]"))),
    ).toEqual([false, true, true, false]);
  });

  it("lists every reason to ask", () => {
    show(safe(), {
      rules: judged({
        verdict: "owner",
        coverage: "partial",
        title: "New address",
        reasons: [
          {
            kind: "address",
            needs: "owner",
            text: "0x4E27…0001 may not get money without asking on Base",
            chain: "eip155:8453",
          },
          {
            kind: "app_asks",
            needs: "tap",
            text: "Aave asks you first on Base",
            chain: "eip155:8453",
          },
        ],
      }),
    });
    screen.getByRole("button", {
      name: "New address · Partial coverage",
      expanded: true,
    });
    expect(
      within(screen.getByRole("list", { name: "Rules" }))
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual([
      "0x4E27…0001 may not get money without asking on Base",
      "Aave asks you first on Base",
    ]);
  });

  it("offers no signature for what the rules refuse", () => {
    show(safe(), {
      rules: judged({
        verdict: "refuse",
        title: "Wallet paused",
        reasons: [
          {
            kind: "paused",
            needs: "owner",
            text: "This wallet is paused",
            chain: null,
          },
        ],
      }),
    });
    expect(screen.getByText("This wallet is paused")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Sign/ })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Reject request" }),
    ).toBeEnabled();
  });
});

// jsdom has no layout, so this pins what keeps every label on one line
// (checked in a browser at 352 to 270 px rails, FX-U): the short forms a
// narrow card switches to, nowrap 36 px buttons, and no ellipsis on Send.
describe("TransactionReview labels stay on one line", () => {
  afterEach(cleanup);

  it("has a short form for each label and never lets a button wrap", () => {
    const { container } = show(transactions(3));
    const send = screen.getByRole("button", { name: "Sign 3 transactions" });
    expect(send).toHaveTextContent("Sign 3 transactionsSign 3");
    expect(send.className).toMatch(/(^|\s)h-9(\s|$)/);
    expect(send.className).toMatch(/\bwhitespace-nowrap\b/);
    expect(send.className).not.toMatch(/\bwhitespace-normal\b/);
    expect(
      container.querySelector("[data-testid] footer")?.className,
    ).toContain("grid-cols-[auto_minmax(0,1fr)]");
    // The review is the container the short forms answer to.
    expect(screen.getByTestId("aomi-tx-review").className).toContain(
      "@container/review",
    );
    const short = within(send).getByText("Sign 3");
    expect(short).toHaveAttribute("aria-hidden", "true");
    expect(short.className).toContain("@max-[14.5rem]/review:inline");
    // The meta line: the address short (6…4), then truncated.
    const signer = screen.getByLabelText(`Signing wallet ${SIGNER}`);
    expect(signer).toHaveTextContent("0x1111…1111");
    expect(signer).toHaveClass("truncate");
    expect(signer.closest("p")!.className).toMatch(/\bwhitespace-nowrap\b/);
    expect(signer.closest("p")!.className).not.toMatch(/\bflex-wrap\b/);
    expect(screen.queryByText(/signatures/)).toBeNull();
  });

  it("says Signing… while a send is out, whatever the caller calls it", () => {
    show(transactions(1), { approving: true });
    expect(screen.getByRole("button", { name: "Signing…" })).toBeDisabled();
  });

  it("splits into Sign 1 of 3 | Sign all, short form 1 of 3", () => {
    show(transactions(2), {
      onApproveAll: vi.fn(),
      batchProgress: { current: 1, total: 3 },
    });
    const one = screen.getByRole("button", { name: "Sign 1 of 3" });
    expect(within(one).getByText("1 of 3")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(screen.getByRole("button", { name: "Sign all" })).toBeEnabled();
  });

  it("names the checks in full and shows the short form when narrow", () => {
    show(transactions(1));
    const checks = screen.getByRole("button", {
      name: "Simulation passed · No coverage",
    });
    expect(checks).toHaveAttribute("title", "Simulation passed · No coverage");
    expect(checks.className).toMatch(/\bwhitespace-nowrap\b/);
    expect(within(checks).getByText("Passed")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(within(checks).getByText("None")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });
});

describe("TransactionReview signing wallet", () => {
  const row = (fields: Partial<WalletRow>) =>
    ({
      key: `evm:${SIGNER}`,
      family: "evm",
      address: SIGNER,
      kind: "external",
      state: "ready",
      ...fields,
    }) as WalletRow;
  const priced = {
    ...transactions(1),
    simulation: {
      ...simulation(),
      networkFee: "0.0000014 ETH",
      networkFeeUsd: "< $0.01",
    },
  } as WalletActionRequest;
  const line = () =>
    screen.getByLabelText(`Signing wallet ${SIGNER}`).closest("p")!;
  const mark = () => line().querySelector("[data-wallet-brand]");

  afterEach(() => {
    cleanup();
    walletRows.current = [];
    vi.restoreAllMocks();
  });

  it("shows the connected wallet's mark, its name, then the address", () => {
    walletRows.current = [row({ brand: "Rabby" })];
    show(priced);
    expect(mark()).toHaveAttribute("data-wallet-brand", "rabby");
    expect(line()).toHaveTextContent("Rabby0x1111…1111Network fee< $0.01");
    expect(screen.getByText("Rabby")).toHaveClass("truncate");
  });

  it("an agent wallet signs under its own name, with the Aomi mark", () => {
    walletRows.current = [row({ kind: "agent", label: "Trading bot" })];
    show(priced);
    expect(mark()).toHaveAttribute("data-wallet-brand", "agent");
    expect(line()).toHaveTextContent("Trading bot0x1111…1111");
  });

  it("an unknown wallet keeps the generic glyph and no name", () => {
    walletRows.current = [row({ brand: "Some Wallet" })];
    show(priced);
    expect(mark()).toBeNull();
    expect(line()).toHaveTextContent(/^0x1111…1111Network fee/);
    cleanup();
    walletRows.current = [];
    show(priced);
    expect(mark()).toBeNull();
    expect(line()).toHaveTextContent(/^0x1111…1111Network fee/);
  });

  it("names a Solana wallet too, its address shortened as the trace does", () => {
    const payer = "So11111111111111111111111111111111111111112";
    walletRows.current = [
      row({ family: "svm", address: payer, brand: "Phantom" }),
    ];
    show({
      type: "execute_svm",
      transactions: [
        {
          payer,
          cluster: "mainnet-beta",
          version: "legacy",
          instructions: [],
          description: "Send SOL",
          kind: "transfer",
        } as never,
      ],
      simulation: simulation(),
    } as WalletActionRequest);
    const signer = screen.getByLabelText(`Signing wallet ${payer}`);
    expect(signer).toHaveTextContent("So11…1112");
    expect(signer.parentElement).toHaveTextContent("Phantom");
    expect(
      signer.parentElement!.querySelector("[data-wallet-brand]"),
    ).toHaveAttribute("data-wallet-brand", "phantom");
  });

  it("a narrow line drops address characters, then cuts the name; the fee stays", () => {
    walletRows.current = [
      row({ brand: "Coinbase Wallet with a very long name" }),
    ];
    // Every name overflows: the address steps down to its shortest form.
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.classList.contains("font-medium") ? 200 : 0;
      },
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(80);
    show(priced);
    const address = screen.getByLabelText(`Signing wallet ${SIGNER}`);
    expect(address).toHaveTextContent(/^0x…1111$/);
    expect(address).toHaveClass("shrink-0");
    expect(
      screen.getByText("Coinbase Wallet with a very long name"),
    ).toHaveClass("min-w-0", "truncate");
    const fee = screen.getByTitle("Network fee ≈ 0.0000014 ETH (< $0.01)");
    expect(fee).toHaveClass("shrink-0");
    expect(fee.parentElement).toBe(line());
    expect(line().className).toMatch(/\bwhitespace-nowrap\b/);
  });
});
