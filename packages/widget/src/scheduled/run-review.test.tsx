import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CommitHandle, WorkflowRun } from "@aomi-labs/client";
import { RunReview } from "./run-review";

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
  onLapsed?: (lapsed: boolean) => void,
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
  get.mockResolvedValue({ ...handle, members: [handle] });
  await act(async () => {
    render(<RunReview run={run} close={() => {}} onLapsed={onLapsed} />);
  });
  expect(screen.getByText("Approve")).toBeVisible();
  await act(async () => vi.advanceTimersByTime(61_000));
}

it("takes Approve away when the price expires", async () => {
  const onLapsed = vi.fn();
  await review(commit, onLapsed);
  expect(screen.queryByText("Approve")).toBeNull();
  expect(onLapsed).toHaveBeenLastCalledWith(true);
});

it("does not report expiry while the wallet attempt is unverified", async () => {
  const onLapsed = vi.fn();
  get.mockReturnValue(new Promise(() => {}));
  render(<RunReview run={run} close={() => {}} onLapsed={onLapsed} />);
  await act(async () => vi.advanceTimersByTime(61_000));
  expect(onLapsed).not.toHaveBeenCalledWith(true);
});

it.each([
  { wallet_attempt: { attempt_id: "a" } },
  { approval: { state: "approved" } },
])(
  "keeps the review after a wallet request or approval %j",
  async (attempt) => {
    const onLapsed = vi.fn();
    await review({ ...commit, ...attempt }, onLapsed);
    expect(screen.getByText("Approve")).toBeVisible();
    expect(onLapsed).not.toHaveBeenCalledWith(true);
  },
);

it("leaves a request that cannot be renewed as it is", async () => {
  await review();
  expect(screen.getByText("Approve")).toBeVisible();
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
    const onLapsed = vi.fn();
    await review(commit, onLapsed, record);
    expect(onLapsed).toHaveBeenLastCalledWith(lapsed);
    expect(!!screen.queryByText("Approve")).toBe(!lapsed);
  },
);
