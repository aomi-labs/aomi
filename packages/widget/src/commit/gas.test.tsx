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
import type { CommitController, CommitView, Event } from "@aomi-labs/client";
import { runtime, simulation } from "@/sidebar/activity/test-fixtures";
import { ActivitySidebar } from "@/sidebar/activity/activity-sidebar";

const signer = "0x1111111111111111111111111111111111111111";
const solana = "3vYpTzQ8mJkN2rLw5sXhBfGd7cVaRe9uKxPqWyZt4nPE";
const review = {
  type: "execute_evm" as const,
  transactions: [
    {
      chain_id: 1,
      from: signer,
      to: "0x2222222222222222222222222222222222222222",
      data: "0x",
      label: "Supply USDC",
      kind: "supply",
    },
  ],
  simulation: {
    ...simulation(),
    networkFeeUsd: "< $0.01",
    balanceChanges: [
      {
        account: signer,
        asset: "0x3333333333333333333333333333333333333333",
        symbol: "USDC",
        amount: "40000",
        decimals: 6,
        direction: "out" as const,
        chainId: 1,
      },
    ],
  },
};
const commit = (overrides: Partial<CommitView> = {}) =>
  ({
    version: 2,
    commit_id: "c-1",
    thread_id: "thread-1",
    stage_id: "evm:1",
    chain_family: "evm",
    chain_ref: "1",
    signer,
    broadcaster: "hosted",
    state: "awaiting_approval",
    transaction_id: null,
    failure_code: null,
    batch: null,
    review: { version: 2, revision: 1, digest: "d", request: review, legs: [] },
    wallet_attempt: null,
    action: null,
    signing_mode: "auto",
    approval: {
      state: "pending",
      client: "portal",
      expires_at: 4_000_000_000,
      approved_at: null,
      approved_by: null,
    },
    ...overrides,
  }) as unknown as CommitView;
const event = (sequence: number, payload: object) =>
  ({
    event_id: `e-${sequence}`,
    sequence,
    turn_id: "turn-1",
    occurred_at: sequence,
    ...payload,
  }) as Event;

let held: string;
const reject = vi.fn();
beforeEach(() => {
  held = "0";
  reject.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const { pathname } = new URL(String(input), "https://portal.test");
      if (pathname.endsWith("/agent-wallets"))
        return Response.json({
          pause_all: false,
          wallets: [
            {
              id: "g-1",
              name: "Test",
              addresses: [
                { family: "evm", address: signer, wallet_id: "w_1" },
                { family: "svm", address: solana, wallet_id: "w_2" },
              ],
              connections: [],
            },
          ],
        });
      if (pathname.endsWith("/balances"))
        return Response.json({
          networks: [
            {
              chain_id: 1,
              name: "Ethereum",
              usd_total: "0",
              error: false,
              assets: [
                {
                  token: "native",
                  symbol: "ETH",
                  decimals: 18,
                  amount: held,
                  usd: null,
                },
              ],
            },
          ],
        });
      return new Response(null, { status: 404 });
    }),
  );
  runtime.pendingActions = [];
  runtime.isRunning = false;
  runtime.commitController = {
    threadId: "thread-1",
    review: () => review,
    submissionPhase: () => undefined,
    canExecute: () => false,
    reject,
    refView: vi.fn(async () => ({})),
    refresh: vi.fn(),
  } as unknown as CommitController;
  runtime.events = [
    event(1, { type: "message", sender: "user", content: "Supply" }),
    event(2, {
      type: "message",
      sender: "agent",
      content: "",
      tool_name: "evm_stage_tx",
      tool_result: [
        "evm_stage_tx",
        JSON.stringify({
          pending_tx_id: 1,
          current_lifecycle: "queued",
          chain_id: 1,
          label: "Supply USDC",
          kind: "supply",
        }),
      ],
    }),
    event(3, { type: "turn_state_changed", state: "complete" }),
  ];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("an agent wallet that can't pay gas", () => {
  it("offers its address instead of Send", async () => {
    runtime.commits = [commit()];
    render(<ActivitySidebar />);
    expect(
      await screen.findByText("Needs ETH on Ethereum for gas"),
    ).toBeVisible();
    expect(screen.getByText("has 0")).toBeVisible();
    expect(screen.getByText("About $0.01 is enough.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add ETH" }));
    expect(
      within(await screen.findByRole("dialog")).getByText("To Test"),
    ).toBeVisible();
  });

  it("says nothing with gas in the wallet, or where Aomi pays", async () => {
    held = "0.01";
    runtime.commits = [commit()];
    const { unmount } = render(<ActivitySidebar />);
    expect(
      await screen.findByRole("button", { name: "Sign transaction" }),
    ).toBeEnabled();
    expect(screen.queryByText(/for gas/)).toBeNull();
    unmount();
    held = "0";
    runtime.commits = [commit({ chain_ref: "8453" })];
    render(<ActivitySidebar />);
    expect(
      await screen.findByRole("button", { name: "Sign transaction" }),
    ).toBeEnabled();
    expect(screen.queryByText(/for gas/)).toBeNull();
  });
});

describe("an approved request that was not sent", () => {
  const approval = {
    state: "approved",
    approved_at: Math.floor(Date.now() / 1000),
  } as CommitView["approval"];

  it("offers the address when it holds too little SOL", async () => {
    runtime.events = [
      event(1, { type: "message", sender: "user", content: "Send" }),
      event(2, {
        type: "message",
        sender: "agent",
        content: "",
        tool_name: "svm_stage_ix",
        tool_result: [
          "svm_stage_ix",
          JSON.stringify({
            ix_ids: [1],
            instructions: [
              {
                payer: solana,
                cluster: "mainnet-beta",
                description: "Transfer SOL",
                pending_ix_id: 1,
                current_lifecycle: "queued",
              },
            ],
          }),
        ],
      }),
    ];
    runtime.commits = [
      commit({
        chain_family: "svm",
        chain_ref: "mainnet-beta",
        stage_id: "svm:1",
        signer: solana,
        state: "failed",
        failure_code: "commit_wallet_needs_sol",
        approval,
      }),
    ];
    render(<ActivitySidebar />);
    expect(
      await screen.findByText("Test needs more SOL on Solana"),
    ).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Add SOL" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent(/3vYpT/);
  });

  it("stays under Not sent with the reason until dismissed", async () => {
    runtime.commits = [
      commit({
        state: "failed",
        failure_code: "commit_send_insufficient_funds",
        approval,
      }),
    ];
    render(<ActivitySidebar />);
    expect(
      await screen.findByText("Test has no ETH on Ethereum"),
    ).toBeVisible();
    expect(
      screen.getByText("Nothing was sent. Your USDC is still in the wallet."),
    ).toBeVisible();
    expect(screen.getByRole("heading", { name: /Not sent/ })).toBeVisible();
    // Nothing changed hands, so there is no change to show.
    expect(screen.queryByTestId("asset-effect")).toBeNull();
    expect(screen.getByRole("button", { name: "Add ETH" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() =>
      expect(screen.queryByText("Test has no ETH on Ethereum")).toBeNull(),
    );
    expect(reject).not.toHaveBeenCalled();
  });

  it("doesn’t ask for gas where Aomi pays it", async () => {
    runtime.events = (runtime.events as Event[]).map((entry) =>
      "tool_result" in entry
        ? ({
            ...entry,
            tool_result: [
              "evm_stage_tx",
              JSON.stringify({
                pending_tx_id: 1,
                current_lifecycle: "queued",
                chain_id: 8453,
                label: "Supply USDC",
                kind: "supply",
              }),
            ],
          } as Event)
        : entry,
    );
    runtime.commits = [
      commit({
        chain_ref: "8453",
        state: "failed",
        failure_code: "commit_send_insufficient_funds",
        approval,
      }),
    ];
    render(<ActivitySidebar />);
    expect(
      await screen.findByText("Aomi can’t send on Base right now"),
    ).toBeVisible();
    expect(screen.queryByText(/has no ETH|needs more/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Add ETH" })).toBeNull();
  });

  it("drops one Aomi has no key for when dismissed", async () => {
    runtime.commits = [
      commit({
        state: "needs_signature",
        failure_code: "commit_wallet_key_missing",
        approval,
      }),
    ];
    render(<ActivitySidebar />);
    expect(await screen.findByText("Test’s key is missing")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Add ETH" })).toBeNull();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Dismiss" })),
    );
    expect(reject).toHaveBeenCalledExactlyOnceWith("c-1");
  });
});
