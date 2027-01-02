import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testIds } from "@/test-ids";
import {
  CommitApprovalForbiddenError,
  CommitController,
  type CommitView,
  type Event,
  type GroupPlan,
  type CommitRecoveryStore,
} from "@aomi-labs/client";
import { ApprovalAuthorityContext } from "@/commit/approval-authority";
import { action, runtime, simulation } from "./test-fixtures";
import { ActivitySidebar } from "./activity-sidebar";
import { WalletReview } from "./wallet-review";

describe("WalletReview", () => {
  beforeEach(() => {
    runtime.isRunning = false;
    runtime.pendingActions = [];
    runtime.events = [];
    runtime.commits = [];
    runtime.commitController = undefined;
    runtime.turnState = undefined;
    runtime.executeAction.mockReset().mockResolvedValue(undefined);
    runtime.rejectAction.mockReset().mockResolvedValue(undefined);
    runtime.showNotification.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("renders one whole-operation review from durable commits", async () => {
    const request = {
      type: "execute_evm" as const,
      transactions: [
        {
          chain_id: 8453,
          from: "0x1111111111111111111111111111111111111111",
          to: "0x2222222222222222222222222222222222222222",
          data: "0x01",
          label: "Approve USDC for Aave",
          kind: "approval",
        },
        {
          chain_id: 8453,
          from: "0x1111111111111111111111111111111111111111",
          to: "0x3333333333333333333333333333333333333333",
          data: "0x02",
          label: "Supply 100 USDC to Aave",
          kind: "supply",
        },
      ],
      simulation: {
        ...simulation(),
        balanceChanges: [
          {
            account: "0x1111111111111111111111111111111111111111",
            asset: "0x4444444444444444444444444444444444444444",
            amount: "100000000",
            direction: "out" as const,
            standard: "erc20" as const,
            name: "USD Coin",
            symbol: "USDC",
            decimals: 6,
            chainId: 8453,
          },
          {
            account: "0x1111111111111111111111111111111111111111",
            asset: "0x5555555555555555555555555555555555555555",
            amount: "100000118",
            direction: "in" as const,
            standard: "erc20" as const,
            name: "Aave Base USDC",
            symbol: "aBasUSDC",
            decimals: 6,
            chainId: 8453,
          },
        ],
      },
    };
    const commit = (sourceId: number, index: number): CommitView => ({
      version: 1,
      commit_id: `commit-${sourceId}`,
      thread_id: "thread-1",
      stage_id: `evm:${sourceId}`,
      chain_family: "evm",
      chain_ref: "8453",
      signer: "0x1111111111111111111111111111111111111111",
      broadcaster: "wallet",
      state: "needs_signature",
      supported_transports: ["sign_and_broadcast", "browser_send"],
      transaction_id: null,
      failure_code: null,
      batch: {
        batch_id: "batch-1",
        index,
        ordered_stage_ids: ["evm:1", "evm:2"],
        ordered_commit_ids: ["commit-1", "commit-2"],
        sources: [
          {
            thread_id: "thread-1",
            chain_family: "evm",
            chain_ref: "8453",
            stage_id: `evm:${sourceId}`,
            source_id: sourceId,
          },
        ],
        predecessor_commit_id: index ? "commit-1" : null,
        review_digest: "review-1",
      },
      review: {
        version: 3,
        revision: 1,
        digest: "review-1",
        request,
        legs: [],
      },
      wallet_attempt: null,
      action:
        index === 0
          ? {
              kind: "sign",
              payload: {
                kind: "evm_transaction",
                chain_id: 8453,
                signer: "0x1111111111111111111111111111111111111111",
                nonce: 7,
                transaction: {
                  to: request.transactions[0].to,
                  value: "0",
                  data: request.transactions[0].data,
                  gas_limit: 50_000,
                  max_fee_per_gas: "2",
                  max_priority_fee_per_gas: "1",
                },
              },
            }
          : null,
    });
    runtime.events = [1, 2].map(
      (sourceId) =>
        ({
          type: "message",
          event_id: `event-${sourceId}`,
          sequence: sourceId,
          turn_id: "turn-1",
          occurred_at: sourceId,
          sender: "agent",
          content: "",
          tool_name: "evm_stage_tx",
          tool_result: [
            "evm_stage_tx",
            JSON.stringify({
              ...request.transactions[sourceId - 1],
              pending_tx_id: sourceId,
              current_lifecycle: "queued",
            }),
          ],
        }) satisfies Event,
    );
    runtime.commits = [commit(1, 0), commit(2, 1)];
    runtime.pendingActions = [action(request)];
    const execute = vi.fn().mockResolvedValue(undefined);
    runtime.commitController = {
      threadId: "thread-1",
      review: (id: string) =>
        runtime.commits.find((candidate) => candidate.commit_id === id)?.review
          ?.request,
      canExecute: (view: CommitView) => view.action != null,
      execute,
      reject: vi.fn(),
    } as unknown as CommitController;

    const { rerender } = render(<ActivitySidebar />);

    expect(screen.getAllByTestId("activity-transaction")).toHaveLength(2);
    const [active, queued] = screen.getAllByTestId("activity-transaction");
    expect(within(active!).getByText("Commit")).toBeInTheDocument();
    expect(within(queued!).getByText("Queued")).toBeInTheDocument();
    expect(
      within(queued!).getByTitle("Waiting for previous transaction"),
    ).toBeInTheDocument();
    expect(queued!.querySelector("[data-active-phase]")).toBeNull();
    expect(queued!).not.toHaveAttribute("aria-description");
    expect(
      within(queued!).getByRole("list", {
        name: /signing: not signed.*Waiting for previous transaction/,
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId("asset-effect")[0]).toHaveTextContent("−100");
    expect(screen.getAllByTestId("asset-effect")[1]).toHaveTextContent(
      "+100.0001",
    );
    expect(screen.getAllByTestId(testIds.txReview)).toHaveLength(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    );
    await waitFor(() => expect(execute).toHaveBeenCalledWith("commit-1"));
    expect(runtime.executeAction).not.toHaveBeenCalled();

    runtime.commits = [
      {
        ...runtime.commits[0],
        action: null,
        wallet_attempt: {
          attempt_id: "attempt-1",
          transport: "browser_send",
          state: "reported",
          transaction_id: "0xdeadbeef",
          failure_code: null,
        },
      },
      runtime.commits[1],
    ];
    rerender(<ActivitySidebar />);
    expect(screen.queryByText("Submitted; confirming")).not.toBeInTheDocument();
    expect(screen.queryByText(/0xdeadbeef/)).not.toBeInTheDocument();

    runtime.commits = runtime.commits.map((view) => ({
      ...view,
      state: "expired",
      action: null,
    }));
    rerender(<ActivitySidebar />);

    expect(
      screen.queryByRole("button", { name: /Sign/ }),
    ).not.toBeInTheDocument();

    runtime.pendingActions = [
      action(request),
      {
        ...action(request),
        id: "action-2",
        sequence: 2,
      },
    ];
    rerender(<ActivitySidebar />);
    fireEvent.click(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    );
    await waitFor(() =>
      expect(runtime.executeAction).toHaveBeenCalledWith("action-2"),
    );

    cleanup();
    runtime.pendingActions = [action(request)];
    runtime.commits = [
      {
        ...runtime.commits[0],
        state: "needs_signature",
        action: null,
        wallet_attempt: {
          attempt_id: "attempt-1",
          transport: "browser_send",
          state: "mismatched",
          transaction_id: "0xdeadbeef",
          failure_code: "transaction_mismatch",
        },
      },
      { ...runtime.commits[1], state: "needs_signature" },
    ];
    render(<ActivitySidebar />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The submitted transaction did not match the reviewed request.",
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent("0xdeadbeef");
  });

  it("retries a saved wallet outcome without sending the transaction twice", async () => {
    const request = {
      type: "execute_evm" as const,
      transactions: [
        {
          chain_id: 8453,
          from: "0x1111111111111111111111111111111111111111",
          to: "0x2222222222222222222222222222222222222222",
          data: "0x01",
          label: "Supply USDC",
          kind: "supply",
        },
      ],
      simulation: simulation(),
    };
    const initial: CommitView = {
      version: 1,
      commit_id: "commit-recovery",
      thread_id: "thread-1",
      stage_id: "evm:1",
      chain_family: "evm",
      chain_ref: "8453",
      signer: request.transactions[0].from,
      broadcaster: "wallet",
      state: "needs_signature",
      supported_transports: ["sign_and_broadcast", "browser_send"],
      transaction_id: null,
      failure_code: null,
      batch: null,
      review: {
        version: 1,
        revision: 1,
        digest: "review-1",
        request,
        legs: [],
      },
      wallet_attempt: null,
      action: {
        kind: "sign",
        payload: {
          kind: "evm_transaction",
          chain_id: 8453,
          signer: request.transactions[0].from,
          nonce: 7,
          transaction: {
            to: request.transactions[0].to,
            value: "0",
            data: request.transactions[0].data,
            gas_limit: 50_000,
            max_fee_per_gas: "2",
            max_priority_fee_per_gas: "1",
          },
        },
      },
    };
    const walletAttempt = {
      attempt_id: "attempt-1",
      transport: "browser_send" as const,
      state: "awaiting_wallet" as const,
      transaction_id: null,
      failure_code: null,
    };
    const awaiting: CommitView = {
      ...initial,
      version: 2,
      action: null,
      wallet_attempt: walletAttempt,
    };
    const submitted: CommitView = {
      ...awaiting,
      version: 3,
      state: "submitted",
      transaction_id: "0xtransaction",
      wallet_attempt: {
        ...walletAttempt,
        state: "reported",
        transaction_id: "0xtransaction",
      },
    };
    const saved = new Map<
      string,
      {
        clientRequestId: string;
        attemptId?: string;
        transactionId?: string;
      }
    >();
    const recovery = {
      load: (_threadId: string, commitId: string) => saved.get(commitId),
      save: (
        _threadId: string,
        commitId: string,
        record: {
          clientRequestId: string;
          attemptId?: string;
          transactionId?: string;
        },
      ) => saved.set(commitId, record),
      remove: (_threadId: string, commitId: string) => saved.delete(commitId),
    };
    let reports = 0;
    const requestApi = vi.fn(async (method: string, path: string) => {
      if (method === "GET") return initial;
      if (path.endsWith("/wallet-attempts"))
        return {
          attempt_id: "attempt-1",
          transport: "browser_send",
          commit_id: initial.commit_id,
          state: "awaiting_wallet",
          request:
            initial.action?.kind === "sign" ? initial.action.payload : null,
          may_invoke_wallet: true,
        };
      reports += 1;
      if (reports === 1) throw new Error("report transport failed");
      return submitted;
    });
    const walletSend = vi.fn().mockResolvedValue("0xtransaction");
    const controller = new CommitController(
      { request: requestApi } as never,
      initial.thread_id,
      { recovery, walletSend, walletSendPreflight: vi.fn() },
    );
    controller.ingest(initial);
    runtime.commitController = controller;
    runtime.commits = [initial];

    const view = render(<ActivitySidebar />);
    fireEvent.click(screen.getByRole("button", { name: "Sign transaction" }));
    await waitFor(() =>
      expect(runtime.showNotification).toHaveBeenCalledWith(
        expect.objectContaining({ title: "report transport failed" }),
      ),
    );

    runtime.commits = [awaiting];
    controller.ingest(awaiting);
    view.rerender(<ActivitySidebar />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Wallet outcome unknown; check status before submitting again",
    );
    const retry = screen.getByRole("button", { name: "Check status" });
    expect(retry).toBeEnabled();
    fireEvent.click(retry);

    await waitFor(() => expect(reports).toBe(2));
    expect(walletSend).toHaveBeenCalledTimes(1);
    controller.close();

    saved.set(initial.commit_id, {
      clientRequestId: "request-1",
      attemptId: "attempt-1",
      transactionId: "0xtransaction",
    });
    const mismatched: CommitView = {
      ...awaiting,
      version: 4,
      wallet_attempt: {
        ...walletAttempt,
        state: "mismatched",
        transaction_id: "0xtransaction",
        failure_code: "commit_wallet_transaction_nonce_mismatch",
      },
    };
    const mismatchController = new CommitController(
      { request: requestApi } as never,
      initial.thread_id,
      { recovery, walletSend, walletSendPreflight: vi.fn() },
    );
    mismatchController.ingest(mismatched);
    runtime.commitController = mismatchController;
    runtime.commits = [mismatched];
    view.rerender(<ActivitySidebar />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The wallet used a different nonce from the prepared transaction.",
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent("0xtransaction");
    // Every action is held (the details toggle only shows facts).
    for (const button of within(
      screen.getByTestId(testIds.txReview).querySelector("footer")!,
    ).getAllByRole("button"))
      expect(button).toBeDisabled();
    await mismatchController.execute(mismatched.commit_id);
    expect(reports).toBe(2);
    expect(walletSend).toHaveBeenCalledTimes(1);
    mismatchController.close();
  });

  it.each([
    ["rejects a request whose wallet prompt lost its answer", undefined],
    ["only hides a request whose batch the wallet accepted", "0xbatch"],
  ])("%s, without another send", async (_name, callsId) => {
    const commit = {
      version: 2,
      commit_id: "uncertain-commit",
      thread_id: "thread-1",
      stage_id: "evm:1",
      chain_family: "evm",
      chain_ref: "8453",
      signer: "0x1111111111111111111111111111111111111111",
      broadcaster: "wallet",
      state: "needs_signature",
      transaction_id: null,
      failure_code: null,
      batch: null,
      review: {
        version: 1,
        revision: 1,
        digest: "review-1",
        request: {
          type: "execute_evm",
          transactions: [
            {
              chain_id: 8453,
              from: "0x1111111111111111111111111111111111111111",
              to: "0x2222222222222222222222222222222222222222",
              data: "0x01",
              label: "Transfer USDC",
              kind: "transfer",
            },
          ],
          simulation: simulation(),
        },
        legs: [],
      },
      wallet_attempt: {
        attempt_id: "attempt-1",
        transport: "browser_send",
        state: "awaiting_wallet",
        transaction_id: null,
        failure_code: null,
      },
      action: null,
    } satisfies CommitView;
    const request = vi.fn(async (method: string) =>
      method === "POST" ? { ...commit, version: 3, state: "rejected" } : commit,
    );
    const recovery: CommitRecoveryStore = {
      load: () => ({
        clientRequestId: "request-1",
        attemptId: "attempt-1",
        callsId,
      }),
      save: vi.fn(),
      remove: vi.fn(),
    };
    const walletSend = vi.fn();
    const controller = new CommitController(
      { request } as never,
      commit.thread_id,
      { walletSend, walletSendPreflight: vi.fn(), recovery },
    );
    controller.ingest(commit);
    controller.ingestReview(commit.commit_id, commit.review.request);
    const execute = vi.spyOn(controller, "execute");
    runtime.commitController = controller;
    runtime.commits = [commit];
    const reject = vi.spyOn(controller, "reject");
    render(<ActivitySidebar />);

    const checkStatus = screen.getByRole("button", { name: "Check status" });
    expect(checkStatus).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Wallet outcome unknown; check status before submitting again",
    );
    const requestsBeforeClick = request.mock.calls.length;
    fireEvent.click(checkStatus);
    await waitFor(() =>
      expect(request.mock.calls.length).toBeGreaterThan(requestsBeforeClick),
    );
    expect(execute).not.toHaveBeenCalled();
    expect(walletSend).not.toHaveBeenCalled();
    if (!callsId) {
      const rejectButton = screen.getByRole("button", { name: "Reject" });
      await waitFor(() => expect(rejectButton).toBeEnabled());
      fireEvent.click(rejectButton);
      await waitFor(() =>
        expect(request).toHaveBeenCalledWith(
          "POST",
          expect.stringContaining("/wallet-attempts/attempt-1/report"),
          expect.objectContaining({ body: { kind: "rejected" } }),
        ),
      );
      controller.close();
      return;
    }
    const dismiss = screen.getByRole("button", { name: "Dismiss" });
    await waitFor(() => expect(dismiss).toBeEnabled());
    fireEvent.click(dismiss);
    await waitFor(() =>
      expect(screen.queryByTestId(testIds.txReview)).toBeNull(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Show unresolved wallet requests" }),
    );
    expect(
      await screen.findByRole("button", { name: "Check status" }),
    ).toBeEnabled();
    expect(reject).not.toHaveBeenCalled();
    controller.close();
  });

  it("follows Commit Service, not the wallet's receipt, once a transaction is out", () => {
    const signer = "0x1111111111111111111111111111111111111111";
    const commit = {
      version: 3,
      commit_id: "sent-commit",
      thread_id: "thread-1",
      stage_id: "evm:1",
      chain_family: "evm",
      chain_ref: "8453",
      signer,
      broadcaster: "wallet",
      state: "needs_signature",
      transaction_id: null,
      failure_code: null,
      batch: null,
      review: {
        version: 1,
        revision: 1,
        digest: "review-1",
        request: {
          type: "execute_evm",
          transactions: [
            {
              chain_id: 8453,
              from: signer,
              to: "0x2222222222222222222222222222222222222222",
              data: "0x",
              label: "Send ETH",
              kind: "transfer",
            },
          ],
          simulation: simulation(),
        },
        legs: [],
      },
      wallet_attempt: {
        attempt_id: "attempt-1",
        transport: "browser_send",
        state: "observing",
        transaction_id: `0x${"cd".repeat(32)}`,
        failure_code: null,
      },
      action: null,
    } satisfies CommitView;
    const controller = new CommitController(
      { request: vi.fn(async () => commit) } as never,
      commit.thread_id,
      { walletSend: vi.fn(), walletSendPreflight: vi.fn() },
    );
    controller.ingest(commit);
    controller.ingestReview(commit.commit_id, commit.review.request);
    // The browser wallet saw a receipt on its own network.
    vi.spyOn(controller, "onChainOutcome").mockReturnValue("success");
    runtime.commitController = controller;
    runtime.commits = [commit];
    render(<ActivitySidebar />);

    expect(screen.getByRole("button", { name: "Signing…" })).toBeDisabled();
    expect(screen.queryByText(/Confirmed on chain/)).toBeNull();
    expect(screen.queryByTitle(/Confirmed on chain/)).toBeNull();
    // The row agrees: signed, still in To sign, not a confirmed History line.
    expect(screen.getByLabelText(/signing: signed/)).toBeInTheDocument();
    expect(screen.queryByTestId("activity-history-row")).toBeNull();
    controller.close();
  });

  it("requires explicit approval before executing an EVM Action", async () => {
    runtime.pendingActions = [
      action({
        type: "execute_evm",
        simulation: simulation(),
        transactions: [
          {
            chain_id: 1,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x2222222222222222222222222222222222222222",
            data: "0x",
            label: "Transfer",
            kind: "transfer",
          },
        ],
      }),
    ];
    runtime.events = runtime.pendingActions;
    runtime.turnState = "awaiting_action";

    render(<ActivitySidebar />);

    expect(runtime.executeAction).not.toHaveBeenCalled();
    expect(screen.getByTestId(testIds.txReview)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sign transaction" }));
    await waitFor(() =>
      expect(runtime.executeAction).toHaveBeenCalledWith("action-1"),
    );
  });

  it("keeps wallet failures local instead of reporting user rejection", async () => {
    runtime.executeAction.mockRejectedValue(new Error("wallet unavailable"));
    runtime.pendingActions = [
      action({
        type: "execute_evm",
        simulation: simulation(),
        transactions: [
          {
            chain_id: 1,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x2222222222222222222222222222222222222222",
            data: "0x",
            label: "Transfer",
            kind: "transfer",
          },
        ],
      }),
    ];

    render(<ActivitySidebar />);

    fireEvent.click(screen.getByRole("button", { name: "Sign transaction" }));

    await waitFor(() =>
      expect(runtime.showNotification).toHaveBeenCalledWith(
        expect.objectContaining({ title: "wallet unavailable" }),
      ),
    );
    expect(runtime.rejectAction).not.toHaveBeenCalled();
  });

  it("requires explicit approval for attended signing Actions", async () => {
    runtime.pendingActions = [
      action({
        type: "sign",
        requestId: "sign-1",
        chainFamily: "evm",
        executionKind: "erc4337",
        broadcaster: "hosted",
        signer: "0x1111111111111111111111111111111111111111",
        chainId: 1,
        description: "Authorize account execution",
        payloads: [{ kind: "evm_personal", message: "0x01" }],
      }),
    ];

    render(<ActivitySidebar />);
    expect(runtime.executeAction).not.toHaveBeenCalled();
    expect(screen.queryByText("Simulate")).not.toBeInTheDocument();
    for (const label of ["Stage", "Commit", "Signed"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText("hosted")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sign message" }));

    await waitFor(() =>
      expect(runtime.executeAction).toHaveBeenCalledWith("action-1"),
    );
  });

  it("explains the ordinary manual signature limitation before opening the wallet", () => {
    runtime.pendingActions = [
      action({
        type: "sign",
        requestId: "ordinary-sign",
        chainFamily: "evm",
        executionKind: "message",
        signer: "0x1111111111111111111111111111111111111111",
        chainId: 1,
        description: "Sign permit",
        payloads: [{ kind: "evm_personal", message: "0x01" }],
      }),
    ];
    render(<ActivitySidebar />);
    expect(
      screen.getByText(/fresh safety admission cannot be claimed/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign message" })).toBeDisabled();
    expect(runtime.executeAction).not.toHaveBeenCalled();
  });

  it("renders the canonical simulation nested in an Action request", () => {
    runtime.pendingActions = [
      action({
        type: "execute_evm",
        transactions: [
          {
            chain_id: 1,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x2222222222222222222222222222222222222222",
            data: "0x",
            label: "Transfer",
            kind: "transfer",
          },
        ],
        simulation: {
          status: "passed",
          balanceChanges: [
            {
              account: "0x1111111111111111111111111111111111111111",
              asset: "native",
              amount: "1",
              direction: "out",
              symbol: "ETH",
              standard: "native",
            },
          ],
          approvals: [],
          fees: [],
          gas: { units: "21000", priceWei: null, nativeCost: null },
          logs: [],
          warnings: [],
          guards: [],
        },
      }),
    ];

    render(<ActivitySidebar />);

    expect(screen.queryByTestId("action-simulation")).not.toBeInTheDocument();
    expect(screen.getByTestId(testIds.txReview)).toHaveTextContent(
      "Gas21,000 units",
    );
    // Dust keeps its exact amount behind a tap, which may take two lines.
    const dust = screen.getByRole("button", { name: "−<0.00000001" });
    expect(dust).not.toHaveClass("whitespace-nowrap");
    fireEvent.click(dust);
    expect(dust).toHaveTextContent("−0.000000000000000001");
    expect(
      screen
        .getByTestId("asset-effect")
        .querySelector('[data-asset-icon="default"]'),
    ).toBeTruthy();
    expect(
      screen.getByRole("region", { name: "Simulated wallet impact" }),
    ).not.toHaveClass("sm:grid-cols-2");
  });

  it("pairs token names and tickers with exact decimal display amounts", () => {
    runtime.pendingActions = [
      action({
        type: "execute_evm",
        transactions: [
          {
            chain_id: 8453,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x2222222222222222222222222222222222222222",
            data: "0x01",
            label: "Withdraw USDC",
            kind: "withdraw",
          },
        ],
        simulation: {
          ...simulation(),
          balanceChanges: [
            {
              account: "0x1111111111111111111111111111111111111111",
              asset: "0x3333333333333333333333333333333333333333",
              amount: "100000",
              direction: "out",
              standard: "erc20",
              name: "Aave Base USDC",
              symbol: "aBasUSDC",
              decimals: 6,
              chainId: 8453,
            },
            {
              account: "0x1111111111111111111111111111111111111111",
              asset: "0x4444444444444444444444444444444444444444",
              amount: "100000",
              direction: "in",
              standard: "erc20",
              name: "USD Coin",
              symbol: "USDC",
              decimals: 6,
              chainId: 8453,
            },
          ],
        },
      }),
    ];

    render(<ActivitySidebar />);

    expect(screen.getByLabelText("−0.1 aBasUSDC")).toBeInTheDocument();
    expect(screen.getByLabelText("+0.1 USDC")).toBeInTheDocument();
    const effects = screen.getAllByTestId("asset-effect");
    expect(effects[0]).toHaveTextContent("Aave Base USDC");
    expect(effects[1]).toHaveTextContent("USD Coin");
    expect(
      effects.every((effect) =>
        Boolean(effect.querySelector('[data-asset-icon="default"]')),
      ),
    ).toBe(true);
  });

  it("shows the full batch in the sidebar with inspectable request details", () => {
    runtime.pendingActions = [
      action({
        type: "execute_evm",
        simulation: simulation(),
        transactions: [
          {
            chain_id: 8453,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x2222222222222222222222222222222222222222",
            data: "0x01",
            label: "Approve USDC",
            kind: "approval",
            protocol: "LI.FI",
          },
          {
            chain_id: 8453,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x3333333333333333333333333333333333333333",
            data: "0x02",
            label: "Swap USDC to ETH",
            kind: "swap",
            protocol: "LI.FI",
          },
          {
            chain_id: 8453,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x4444444444444444444444444444444444444444",
            data: "0x03",
            label: "Send ETH",
            kind: "transfer",
          },
        ],
      }),
    ];

    render(<ActivitySidebar />);

    expect(screen.getAllByText("Approve USDC")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Swap USDC to ETH")[0]).toBeInTheDocument();
    const rows = screen.getAllByTestId("activity-transaction");
    expect(rows).toHaveLength(3);
    expect(rows.some((row) => row.textContent?.includes("Approve USDC"))).toBe(
      true,
    );
    expect(
      rows.some((row) => row.textContent?.includes("Swap USDC to ETH")),
    ).toBe(true);
    expect(rows.some((row) => row.textContent?.includes("Send ETH"))).toBe(
      true,
    );
    expect(screen.queryByText("Transaction details")).not.toBeInTheDocument();
  });

  it("shows each step's host label as given, its first line as the title", () => {
    runtime.pendingActions = [
      action({
        type: "execute_evm",
        simulation: simulation(),
        transactions: [
          {
            chain_id: 8453,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x2222222222222222222222222222222222222222",
            data: "0x01",
            label: "Approve USDC for swap\nSpender LI.FI Diamond",
            kind: "erc20_approve",
            protocol: "lifi",
          },
          {
            chain_id: 8453,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x3333333333333333333333333333333333333333",
            data: "0x02",
            label: "Swap USDC to ETH",
            kind: "lifi_swap",
            protocol: "lifi",
          },
        ],
      }),
    ];

    render(<ActivitySidebar />);

    const cards = screen.getAllByTestId("activity-transaction");
    expect(cards[0]).toHaveTextContent("Approve USDC for swap");
    expect(cards[0]).not.toHaveTextContent("Spender LI.FI Diamond");
    expect(
      within(cards[0]!)
        .getByText("Approve USDC for swap")
        .closest("[data-card-title]"),
    ).toHaveAttribute("title", "Approve USDC for swap\nSpender LI.FI Diamond");
    expect(cards[1]).toHaveTextContent("Swap USDC to ETH");
  });

  it("shows exact, unlimited, and revoked token permissions explicitly", () => {
    runtime.pendingActions = [
      action({
        type: "execute_evm",
        transactions: [
          {
            chain_id: 8453,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x2222222222222222222222222222222222222222",
            data: "0x01",
            label: "Update token permissions",
            kind: "approval",
          },
        ],
        simulation: {
          ...simulation(),
          approvals: [
            {
              account: "0x1111111111111111111111111111111111111111",
              spender: "0x2222222222222222222222222222222222222222",
              asset: "0x3333333333333333333333333333333333333333",
              kind: "allowance",
              amount: "7500",
              approved: true,
              unlimited: false,
              standard: "erc20",
              symbol: "USDC",
              decimals: 6,
              chainId: 8453,
            },
            {
              account: "0x1111111111111111111111111111111111111111",
              spender: "0x2222222222222222222222222222222222222222",
              asset: "0x4444444444444444444444444444444444444444",
              kind: "allowance",
              amount: "1000000000000000000000000000000000000000",
              approved: true,
              unlimited: true,
              standard: "erc20",
              symbol: "WETH",
              decimals: 18,
              chainId: 8453,
            },
            {
              account: "0x1111111111111111111111111111111111111111",
              spender: "0x2222222222222222222222222222222222222222",
              asset: "0x5555555555555555555555555555555555555555",
              kind: "allowance",
              amount: "0",
              approved: false,
              unlimited: false,
              standard: "erc20",
              symbol: "DAI",
              decimals: 18,
              chainId: 8453,
            },
          ],
        },
      }),
    ];

    render(<ActivitySidebar />);

    const [exact, unlimited, revoked, ...rest] =
      screen.getAllByTestId("approval-effect");
    expect(exact).toHaveTextContent(/^USDC.*0\.0075$/);
    expect(unlimited).toHaveTextContent(/^WETH.*No limit$/);
    expect(revoked).toHaveTextContent(/^DAI.*Revoked$/);
    expect(rest).toHaveLength(0);
  });

  it("describes NFT minting and collection-wide access", () => {
    runtime.pendingActions = [
      action({
        type: "execute_evm",
        transactions: [
          {
            chain_id: 8453,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x2222222222222222222222222222222222222222",
            data: "0x01",
            label: "Mint collectible",
            kind: "mint",
          },
        ],
        simulation: {
          ...simulation(),
          balanceChanges: [
            {
              account: "0x1111111111111111111111111111111111111111",
              asset: "0x2222222222222222222222222222222222222222",
              amount: "1",
              direction: "in",
              standard: "erc721",
              name: "Aomi Founders",
              tokenId: "42",
              counterparty: "0x0000000000000000000000000000000000000000",
              chainId: 8453,
            },
            {
              account: "0x1111111111111111111111111111111111111111",
              asset: "0x3333333333333333333333333333333333333333",
              amount: "3",
              direction: "in",
              standard: "erc1155",
              name: "Aomi Pass",
              tokenId: "7",
              counterparty: "0x0000000000000000000000000000000000000000",
              chainId: 8453,
            },
          ],
          approvals: [
            {
              account: "0x1111111111111111111111111111111111111111",
              spender: "0x4444444444444444444444444444444444444444",
              asset: "0x3333333333333333333333333333333333333333",
              kind: "operator",
              approved: true,
              standard: "erc1155",
              name: "Aomi Pass",
              chainId: 8453,
            },
          ],
        },
      }),
    ];

    render(<ActivitySidebar />);

    expect(screen.getByText("Expected NFT mint")).toBeInTheDocument();
    expect(screen.getByText("Aomi Founders #42")).toBeInTheDocument();
    expect(screen.getByText("Expected collectible mint")).toBeInTheDocument();
    expect(screen.getByText("+3 × Aomi Pass #7")).toBeInTheDocument();
    expect(screen.getByTestId("approval-effect")).toHaveTextContent(
      /^Aomi Pass.* can move the whole collection.*Allowed$/,
    );
  });

  it("does not show a stale failure warning beside a passed verdict", () => {
    runtime.pendingActions = [
      action({
        type: "execute_evm",
        transactions: [
          {
            chain_id: 1,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x2222222222222222222222222222222222222222",
            data: "0x",
            label: "Transfer",
            kind: "transfer",
          },
        ],
        simulation: {
          ...simulation(),
          warnings: ["Simulation did not pass"],
        },
      }),
    ];

    render(<ActivitySidebar />);

    expect(screen.queryByTestId("action-simulation")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Simulation did not pass"),
    ).not.toBeInTheDocument();
  });

  it("blocks approval when simulation failed", () => {
    runtime.pendingActions = [
      action({
        type: "execute_evm",
        transactions: [
          {
            chain_id: 1,
            from: "0x1111111111111111111111111111111111111111",
            to: "0x2222222222222222222222222222222222222222",
            data: "0x",
            label: "Transfer",
            kind: "transfer",
          },
        ],
        simulation: {
          ...simulation(),
          status: "failed",
          warnings: ["Execution reverted"],
        },
      }),
    ];

    render(<ActivitySidebar />);

    expect(
      screen.queryByRole("button", { name: /Sign/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Reject request" }),
    ).toBeEnabled();
    expect(screen.getByText("Execution reverted")).toBeInTheDocument();
    expect(screen.queryByText("Transaction details")).not.toBeInTheDocument();
    expect(screen.queryByText("Simulation details")).not.toBeInTheDocument();
  });
});

describe("ordered batch submission", () => {
  const request = {
    type: "execute_evm" as const,
    transactions: [1, 2].map((index) => ({
      chain_id: 8453,
      from: "0x1111111111111111111111111111111111111111",
      to: "0x2222222222222222222222222222222222222222",
      data: `0x0${index}`,
      label: `Transaction ${index}`,
      kind: "transfer",
    })),
    simulation: simulation(),
  };
  const commit = (
    index: number,
    state: CommitView["state"] = "needs_signature",
  ): CommitView => ({
    version: 1,
    commit_id: `commit-${index + 1}`,
    thread_id: "thread-1",
    stage_id: `evm:${index + 1}`,
    chain_family: "evm",
    chain_ref: "8453",
    signer: request.transactions[index].from,
    broadcaster: "wallet",
    state,
    supported_transports: ["sign_and_broadcast"],
    transaction_id: null,
    failure_code: null,
    batch: {
      batch_id: "batch-1",
      index,
      ordered_stage_ids: ["evm:1", "evm:2"],
      ordered_commit_ids: ["commit-1", "commit-2"],
      sources: [],
      predecessor_commit_id: index ? "commit-1" : null,
      review_digest: "digest-1",
    },
    review: {
      version: 3,
      revision: 1,
      digest: "digest-1",
      request,
      legs: [],
    },
    wallet_attempt: null,
    action: {
      kind: "sign",
      payload: {
        kind: "evm_transaction",
        chain_id: 8453,
        signer: request.transactions[index].from,
        nonce: index + 1,
        transaction: {
          to: request.transactions[index].to,
          value: "0",
          data: request.transactions[index].data,
          gas_limit: 50_000,
          max_fee_per_gas: "2",
          max_priority_fee_per_gas: "1",
        },
      },
    },
  });

  beforeEach(() => {
    runtime.pendingActions = [];
    runtime.events = [];
    runtime.commits = [commit(0), commit(1)];
    runtime.showNotification.mockReset();
  });
  afterEach(cleanup);

  // Each batch here goes out one prompt per member (browser_send).
  function controller(
    execute: ReturnType<typeof vi.fn>,
    plan: GroupPlan = { transport: "browser_send", prompts: 2, atomic: false },
  ) {
    runtime.commitController = {
      threadId: "thread-1",
      review: () => request,
      plan: () => plan,
      canExecute: (view: CommitView) => view.action != null,
      execute,
      reject: vi.fn(),
    } as unknown as CommitController;
  }
  const echo = () =>
    vi.fn((id: string) =>
      Promise.resolve(runtime.commits.find((view) => view.commit_id === id)!),
    );
  /** A batch of one on another chain: its own group. */
  const lone = (id: string, chainRef: string, digest: string): CommitView => ({
    ...commit(0),
    commit_id: id,
    stage_id: `evm:${id}`,
    chain_ref: chainRef,
    batch: {
      ...commit(0).batch!,
      batch_id: `batch-${id}`,
      ordered_stage_ids: [`evm:${id}`],
      ordered_commit_ids: [id],
      review_digest: digest,
    },
    review: { ...commit(0).review!, digest },
  });

  it("never reports a send while a rejection is pending", async () => {
    const execute = echo();
    controller(execute);
    render(<WalletReview />);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(screen.getByRole("button", { name: "Rejecting…" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    ).toBeDisabled();
    expect(screen.queryByText("Signing…")).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled(),
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it("sends a group's members in order with one click, one label", async () => {
    const execute = echo();
    controller(execute);
    const { rerender } = render(<WalletReview />);
    expect(screen.queryByRole("button", { name: "Sign all" })).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    );
    await waitFor(() => expect(execute).toHaveBeenCalledWith("commit-1"));
    expect(execute).toHaveBeenCalledTimes(1);

    runtime.commits = [
      { ...runtime.commits[0], state: "submitted" },
      runtime.commits[1],
    ];
    rerender(<WalletReview />);
    expect(execute).toHaveBeenCalledTimes(1);
    // One button, one label while the group is in flight.
    expect(screen.getByRole("button", { name: "Signing…" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Submit/ })).toBeNull();

    runtime.commits = [
      { ...runtime.commits[0], state: "confirmed" },
      runtime.commits[1],
    ];
    rerender(<WalletReview />);
    await waitFor(() => expect(execute).toHaveBeenNthCalledWith(2, "commit-2"));

    runtime.commits = [
      runtime.commits[0],
      { ...runtime.commits[1], state: "confirmed" },
    ];
    rerender(<WalletReview />);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("says nothing about signatures when the group bundles", () => {
    controller(vi.fn(), { transport: "send_calls", prompts: 1, atomic: true });
    render(<WalletReview />);
    expect(screen.queryByText(/Your wallet asks for/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    ).toBeEnabled();
  });

  it("carries Submit all across groups on other chains, in order", async () => {
    const otherChain = lone("commit-arb", "42161", "digest-2");
    runtime.commits = [commit(0), commit(1), otherChain];
    const execute = echo();
    controller(execute);
    const { rerender } = render(<WalletReview />);
    // The queue counts groups, not transactions.
    expect(screen.getByRole("button", { name: "Sign 1 of 2" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Sign all" }));
    await waitFor(() => expect(execute).toHaveBeenCalledWith("commit-1"));

    // The other chain's group must not cut in while leg 2 waits.
    runtime.commits = [
      { ...commit(0), state: "submitted" },
      { ...commit(1), action: null },
      otherChain,
    ];
    rerender(<WalletReview />);
    expect(screen.getByRole("button", { name: "Signing…" })).toBeDisabled();
    expect(execute).toHaveBeenCalledTimes(1);

    runtime.commits = [commit(0, "confirmed"), commit(1), otherChain];
    rerender(<WalletReview />);
    await waitFor(() => expect(execute).toHaveBeenNthCalledWith(2, "commit-2"));

    runtime.commits = [
      commit(0, "confirmed"),
      commit(1, "confirmed"),
      otherChain,
    ];
    rerender(<WalletReview />);
    await waitFor(() =>
      expect(execute).toHaveBeenNthCalledWith(3, "commit-arb"),
    );
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it("says why Submit waits in the button, not a status line", () => {
    controller(vi.fn());
    runtime.commits = [
      { ...commit(0), state: "submitted" },
      { ...commit(1), action: null },
    ];
    render(<WalletReview />);
    expect(screen.getByRole("button", { name: /Waiting…/ })).toBeDisabled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Waiting for previous transaction"),
    ).not.toBeInTheDocument();
  });

  it.each([1, 2])(
    "can reject an unavailable v%i review before an unrelated request",
    async (version) => {
      const execute = vi.fn();
      controller(execute);
      const next = commit(1);
      runtime.commits = [
        { ...commit(0), state: "submitted" },
        { ...next, action: null, review: { ...next.review!, version } },
        lone("later", "42161", "other-digest"),
      ];
      const { rerender } = render(<WalletReview />);
      expect(screen.getByRole("status")).toHaveTextContent(
        "Review unavailable",
      );
      expect(screen.queryByRole("button", { name: /Waiting…/ })).toBeNull();
      for (const send of screen.getAllByRole("button", { name: /Sign/ })) {
        expect(send).toBeDisabled();
        fireEvent.click(send);
      }
      fireEvent.click(screen.getByRole("button", { name: "Reject" }));
      await waitFor(() =>
        expect(runtime.commitController?.reject).toHaveBeenCalledWith(
          next.commit_id,
        ),
      );
      expect(execute).not.toHaveBeenCalled();
      runtime.commits = runtime.commits.map((view) =>
        view.commit_id === next.commit_id
          ? { ...view, state: "rejected" }
          : view,
      );
      rerender(<WalletReview />);
      expect(screen.queryByText(/Review unavailable/)).toBeNull();
      await waitFor(() =>
        expect(screen.getByRole("button", { name: /Sign/ })).toBeEnabled(),
      );
    },
  );

  it("shows no transient wallet prompt line while the wallet is open", () => {
    controller(vi.fn());
    runtime.commitController = {
      ...runtime.commitController,
      submissionPhase: () => "awaiting_wallet",
    } as unknown as CommitController;
    render(<WalletReview />);
    expect(screen.getByRole("button", { name: "Signing…" })).toBeDisabled();
    expect(
      screen.queryByText("Approve in your wallet"),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("keeps a group's send scoped to that group", async () => {
    runtime.commits = [
      lone("commit-a", "8453", "digest-a"),
      lone("commit-b", "42161", "digest-b"),
    ];
    const execute = echo();
    controller(execute, { transport: "send_calls", prompts: 1, atomic: true });
    const { rerender } = render(<WalletReview />);
    fireEvent.click(screen.getByRole("button", { name: "Sign 1 of 2" }));
    await waitFor(() => expect(execute).toHaveBeenCalledWith("commit-a"));

    runtime.commits = [
      { ...runtime.commits[0], state: "confirmed" },
      runtime.commits[1],
    ];
    rerender(<WalletReview />);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Sign all" }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    );
    await waitFor(() => expect(execute).toHaveBeenNthCalledWith(2, "commit-b"));
  });

  it("stops the group after a wallet mismatch", async () => {
    const execute = echo();
    controller(execute);
    const { rerender } = render(<WalletReview />);
    fireEvent.click(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    );
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));

    runtime.commits = [
      { ...runtime.commits[0], state: "submitted" },
      {
        ...runtime.commits[1],
        wallet_attempt: {
          attempt_id: "attempt-2",
          transport: "browser_send",
          state: "mismatched",
          transaction_id: "0xdeadbeef",
          failure_code: "transaction_mismatch",
        },
      },
    ];
    rerender(<WalletReview />);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Sign 2 transactions" }),
      ).toBeEnabled(),
    );
    runtime.commits = [
      { ...runtime.commits[0], state: "confirmed" },
      {
        ...runtime.commits[1],
        wallet_attempt: null,
      },
    ];
    rerender(<WalletReview />);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["on Aomi", true, "/sign/cmt_older"],
    ["in an embed", false, "https://aomi.example/sign/cmt_older"],
  ])(
    "links the earlier review a signature waits for, until the next try (%s)",
    async (_where, authority, href) => {
      const execute = vi
        .fn()
        .mockRejectedValueOnce(
          new Error(
            'HTTP 409: Conflict\n{"code":"commit_older_review_first","message":"…","older_commit_ref":"cmt_older"}',
          ),
        )
        .mockRejectedValueOnce(new Error("User rejected"));
      controller(execute);
      (runtime.commitController as unknown as Record<string, unknown>).refView =
        vi.fn(async (ref: string) => ({
          sign_url: `https://aomi.example/sign/${ref}`,
        }));
      render(
        <ApprovalAuthorityContext.Provider value={authority}>
          <WalletReview />
        </ApprovalAuthorityContext.Provider>,
      );
      const send = () =>
        fireEvent.click(
          screen.getByRole("button", { name: "Sign 2 transactions" }),
        );
      send();
      const link = await screen.findByRole("link", {
        name: "Open the earlier review",
      });
      expect(link).toHaveAttribute("href", href);
      expect(screen.getByRole("alert")).toHaveTextContent(
        "An earlier review is still waiting. Sign or reject it first.",
      );
      expect(runtime.showNotification).not.toHaveBeenCalled();
      expect(execute).toHaveBeenCalledTimes(1);

      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Sign 2 transactions" }),
        ).toBeEnabled(),
      );
      send();
      await waitFor(() =>
        expect(runtime.showNotification).toHaveBeenCalledOnce(),
      );
      expect(screen.queryByRole("link")).toBeNull();
    },
  );

  it("stops after the wallet rejects a commit", async () => {
    const execute = vi.fn((id: string) =>
      Promise.resolve({
        ...runtime.commits.find((view) => view.commit_id === id)!,
        state: "rejected" as const,
      }),
    );
    controller(execute);
    const { rerender } = render(<WalletReview />);
    fireEvent.click(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    );
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Sign 2 transactions" }),
      ).toBeEnabled(),
    );

    runtime.commits = [
      { ...runtime.commits[0], state: "confirmed" },
      runtime.commits[1],
    ];
    rerender(<WalletReview />);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("does not resume after switching away from and back to the controller", async () => {
    let finishFirst: (view: CommitView) => void = () => undefined;
    const execute = vi.fn(
      () =>
        new Promise<CommitView>((resolve) => {
          finishFirst = resolve;
        }),
    );
    controller(execute);
    const original = runtime.commitController;
    const { rerender } = render(<WalletReview />);
    fireEvent.click(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    );
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));

    controller(vi.fn());
    rerender(<WalletReview />);
    runtime.commitController = original;
    rerender(<WalletReview />);
    await act(async () => finishFirst(runtime.commits[0]));
    runtime.commits = [
      { ...runtime.commits[0], state: "confirmed" },
      runtime.commits[1],
    ];
    rerender(<WalletReview />);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Sign 2 transactions" }),
      ).toBeEnabled(),
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("requires fresh consent after the review closes", async () => {
    const execute = echo();
    controller(execute);
    const { rerender } = render(<WalletReview />);
    fireEvent.click(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    );
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));

    const remaining = runtime.commits[1];
    runtime.commits = [];
    rerender(<WalletReview />);
    await waitFor(() =>
      expect(screen.queryByTestId(testIds.txReview)).toBeNull(),
    );

    runtime.commits = [commit(0, "confirmed"), remaining];
    rerender(<WalletReview />);
    expect(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    ).toBeEnabled();
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("cancels when a group outside the consent becomes the visible review", async () => {
    const execute = echo();
    controller(execute);
    const { rerender } = render(<WalletReview />);
    fireEvent.click(
      screen.getByRole("button", { name: "Sign 2 transactions" }),
    );
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));

    const unrelated = lone("other-commit", "8453", "digest-1");
    runtime.commits = [
      unrelated,
      { ...runtime.commits[0], state: "submitted" },
      runtime.commits[1],
    ];
    rerender(<WalletReview />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Sign 1 of 2" })).toBeEnabled(),
    );

    runtime.commits = [
      { ...runtime.commits[1], state: "confirmed" },
      runtime.commits[2],
    ];
    rerender(<WalletReview />);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe("approvals (agent wallet commits parked for the user)", () => {
  const REF = "5f0c2a1e-8d4b-4c3a-9e7f-1b2c3d4e5f60";
  const SIGN_URL = `https://portal.example/sign/${REF}`;
  const request = {
    type: "execute_evm" as const,
    transactions: [1, 2].map((index) => ({
      chain_id: 8453,
      from: "0x7a3f00000000000000000000000000000000c41e",
      to: "0x2222222222222222222222222222222222222222",
      data: `0x0${index}`,
      label: `Swap ${index}`,
      kind: "swap",
    })),
    simulation: simulation(),
  };
  const parked = (
    index: number,
    legs = 2,
    overrides: Partial<CommitView> = {},
  ): CommitView => ({
    version: 2,
    commit_id: index ? `leg-${index}` : REF,
    thread_id: "thread-1",
    stage_id: `evm:${index + 1}`,
    chain_family: "evm",
    chain_ref: "8453",
    signer: request.transactions[0].from,
    broadcaster: "hosted",
    state: "awaiting_approval",
    transaction_id: null,
    failure_code: null,
    batch:
      legs > 1
        ? {
            batch_id: "batch-1",
            index,
            ordered_stage_ids: ["evm:1", "evm:2"],
            ordered_commit_ids: [REF, "leg-1"],
            sources: [],
            predecessor_commit_id: index ? REF : null,
            review_digest: "digest-2",
          }
        : null,
    review: {
      version: 2,
      revision: 1,
      digest: "digest-2",
      request,
      legs: [],
    },
    wallet_attempt: null,
    action: null,
    signing_mode: "auto",
    approval: {
      state: "pending",
      client: "portal",
      expires_at: 1_760_530_200,
      approved_at: null,
      approved_by: null,
    },
    ...overrides,
  });

  const approve = vi.fn();
  const reject = vi.fn();
  const execute = vi.fn();
  const refView = vi.fn(async () => ({ sign_url: SIGN_URL }));
  beforeEach(() => {
    runtime.pendingActions = [];
    runtime.events = [];
    runtime.commits = [parked(0), parked(1)];
    runtime.isRunning = false;
    runtime.sendMessage.mockReset().mockResolvedValue(undefined);
    runtime.getThreadMetadata.mockReset().mockReturnValue(undefined);
    approve.mockReset().mockResolvedValue(parked(0));
    reject.mockReset().mockResolvedValue(parked(0));
    execute.mockReset();
    refView.mockClear();
    runtime.commitController = {
      threadId: "thread-1",
      review: () => request,
      canExecute: () => false,
      execute,
      approve,
      reject,
      refView,
      refresh: vi.fn(async () => parked(0)),
    } as unknown as CommitController;
  });
  afterEach(cleanup);

  it("approves a whole parked batch with one call, never through the wallet", async () => {
    render(<WalletReview />);
    const button = await screen.findByRole("button", {
      name: "Sign 2 transactions",
    });
    expect(screen.queryByText(/Submit/)).toBeNull();
    expect(screen.queryByText(/Your wallet asks for/)).toBeNull();

    await act(async () => fireEvent.click(button));

    expect(approve).toHaveBeenCalledExactlyOnceWith(REF, {
      expectedVersion: 2,
      expectedReviewDigest: "digest-2",
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it("labels a single parked commit Sign transaction and rejects it", async () => {
    runtime.commits = [parked(0, 1)];
    runtime.commitController!.review = () => ({
      ...request,
      transactions: request.transactions.slice(0, 1),
    });
    render(<WalletReview />);
    expect(
      await screen.findByRole("button", { name: "Sign transaction" }),
    ).toBeEnabled();
    const rejectButton = screen.getByRole("button", { name: "Reject" });
    expect(rejectButton).toBeEnabled();
    await act(async () => fireEvent.click(rejectButton));
    expect(reject).toHaveBeenCalledExactlyOnceWith(REF);
  });

  it("links an embed to Sign on Aomi instead of approving", async () => {
    render(
      <ApprovalAuthorityContext.Provider value={false}>
        <WalletReview />
      </ApprovalAuthorityContext.Provider>,
    );
    const link = await screen.findByRole("link", { name: "Sign on Aomi" });
    expect(link).toHaveAttribute("href", SIGN_URL);
    expect(link).toHaveAttribute("target", "_blank");
    expect(refView).toHaveBeenCalledWith(REF);
    expect(approve).not.toHaveBeenCalled();
  });

  it("falls back to the link when the server refuses this session", async () => {
    approve.mockRejectedValueOnce(
      new CommitApprovalForbiddenError("HTTP 403: commit_approval_forbidden"),
    );
    render(<WalletReview />);
    await act(async () =>
      fireEvent.click(
        await screen.findByRole("button", { name: "Sign 2 transactions" }),
      ),
    );
    expect(
      await screen.findByRole("link", { name: "Sign on Aomi" }),
    ).toHaveAttribute("href", SIGN_URL);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows nothing once the approval window ends; the chat says it expired", async () => {
    runtime.commits = [
      parked(0, 1, {
        state: "expired",
        approval: {
          state: "expired",
          client: null,
          expires_at: 1,
          approved_at: null,
          approved_by: null,
        },
      }),
    ];
    const { container } = render(<WalletReview />);
    await act(async () => undefined);
    expect(screen.queryByText("Expired · nothing was signed")).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it("points at a scheduled run's parked commit from the parent chat", async () => {
    runtime.commits = [];
    runtime.getThreadMetadata.mockReturnValue({ awaitingApproval: [REF] });
    render(<ActivitySidebar />);
    expect(
      await screen.findByText("A scheduled run is waiting for your signature"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review" })).toHaveAttribute(
      "href",
      `/sign/${REF}`,
    );
  });
});
