import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CommitHandle, WorkflowRun } from "@aomi-labs/client";
import { RunReview, type ReviewExpiry } from "./run-review";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/account/transport", () => {
  const aomi = { commits: { get } };
  return { useShellAomi: () => aomi };
});
vi.mock("@/commit/commit-sign-panel", () => ({
  CommitSignPanel: () => <button>Approve</button>,
}));

const now = 1_767_000_000;
const commit = {
  commit_id: "c1",
  thread_id: "run-1",
  signer: "0x" + "ab".repeat(20),
  chain_family: "evm",
  chain_ref: "8453",
  version: 1,
  state: "needs_signature",
  wallet_attempt: null as unknown,
  approval: null as unknown,
};
const run = {
  thread_id: "run-1",
  source: "schedule",
  permission: "ask",
  status: "needs_signature",
  last_active_at: now,
  transactions: [
    {
      ref: "c1",
      batch: "c1",
      signer: commit.signer,
      family: "evm",
      chain: "8453",
      version: 1,
      state: "needs_signature",
      expires_at: now + 60,
    },
  ],
} as unknown as WorkflowRun;

beforeEach(() => {
  vi.useFakeTimers({ now: now * 1000 });
});
afterEach(() => vi.useRealTimers());

async function review(
  view = commit,
  onExpiry?: (expiry: ReviewExpiry) => void,
  recoveryRecord?: CommitHandle["recoveryRecord"],
) {
  const handle = {
    ref: "c1",
    recoveryRecord,
    view,
    batch: [view],
    settlement: { done: false },
    subscribe: () => () => {},
    close: () => {},
  };
  get.mockResolvedValue({ ...handle, next: handle, members: [handle] });
  await act(async () => {
    render(<RunReview run={run} close={() => {}} onExpiry={onExpiry} />);
  });
  expect(screen.getByText("Approve")).toBeVisible();
  await act(async () => vi.advanceTimersByTime(61_000));
}

it("takes Approve away when the price expires", async () => {
  const onExpiry = vi.fn();
  await review(commit, onExpiry);
  expect(screen.queryByText("Approve")).toBeNull();
  expect(onExpiry).toHaveBeenLastCalledWith("expired");
});

it("does not report expiry while the wallet attempt is unverified", async () => {
  const onExpiry = vi.fn();
  get.mockReturnValue(new Promise(() => {}));
  render(<RunReview run={run} close={() => {}} onExpiry={onExpiry} />);
  await act(async () => vi.advanceTimersByTime(61_000));
  expect(onExpiry).not.toHaveBeenCalledWith("expired");
});

it.each([
  { wallet_attempt: { attempt_id: "a" } },
  { approval: { state: "approved" } },
])(
  "keeps the review after a wallet request or approval %j",
  async (attempt) => {
    const onExpiry = vi.fn();
    await review({ ...commit, ...attempt }, onExpiry);
    expect(screen.getByText("Approve")).toBeVisible();
    expect(onExpiry).not.toHaveBeenCalledWith("expired");
  },
);

it("removes approval at expiry even without a renewal callback", async () => {
  await review();
  expect(screen.queryByText("Approve")).toBeNull();
  expect(screen.getByText("Request expired.")).toBeVisible();
});

it.each([
  [{ clientRequestId: "request" }, true],
  [{ clientRequestId: "request", attemptId: "attempt" }, false],
  [
    { clientRequestId: "request", attemptId: "attempt", transactionId: "hash" },
    false,
  ],
  [{ clientRequestId: "request", transactionId: "hash" }, false],
  [{ clientRequestId: "request", callsId: "bundle" }, false],
] as const)(
  "checks local recovery before expiring a lagging receipt %j",
  async (record, lapsed) => {
    const onExpiry = vi.fn();
    await review(commit, onExpiry, record);
    expect(onExpiry).toHaveBeenLastCalledWith(
      lapsed ? "expired" : "check_wallet",
    );
    expect(!!screen.queryByText("Approve")).toBe(!lapsed);
  },
);
