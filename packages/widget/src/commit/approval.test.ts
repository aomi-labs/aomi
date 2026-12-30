import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  AomiApiError,
  projectCommitLifecycle,
  type CommitView,
} from "@aomi-labs/client";
import { accountChangeNotices, useApprovalStep } from "./approval";

const commit = (account_change?: CommitView["account_change"]) =>
  ({ commit_id: "c-1", account_change }) as CommitView;

describe("accountChangeNotices", () => {
  it("says nothing when the account keeps its code", () => {
    expect(accountChangeNotices(commit())).toEqual([]);
  });

  it("names the old and new contract when the account moves delegates", () => {
    expect(
      accountChangeNotices(
        commit({
          delegate: "0x88EEbDc227c360CC78B8E481A2A87B863716605A",
          from: "0xe6Cae83BdE06E4c305530e199D7217f42808555B",
        }),
      ),
    ).toEqual([
      "This also changes your agent wallet's account code (EIP-7702) from 0xe6Ca…555B to 0x88EE…605A. The wallet runs the new contract from now on.",
    ]);
  });

  it("says a plain address becomes a smart account", () => {
    expect(
      accountChangeNotices(
        commit({
          delegate: "0x88EEbDc227c360CC78B8E481A2A87B863716605A",
          from: null,
        }),
      ),
    ).toEqual([
      "This also turns your agent wallet into a smart account (EIP-7702) running 0x88EE…605A. The wallet runs that contract from now on.",
    ]);
  });
});

describe("an approve the service couldn't check", () => {
  it("keeps the generic line, stays retryable and leaves the action waiting", async () => {
    const unavailable = new AomiApiError(
      503,
      "commit_managed_service_unavailable",
      "unavailable",
    );
    const { result } = renderHook(() => useApprovalStep());
    await act(() => result.current.run(() => Promise.reject(unavailable)));
    expect(unavailable.retryable).toBe(true);
    expect(result.current.error).toBe("Couldn't approve right now. Try again.");
    expect(result.current.refusedByPolicy).toBe(false);
    const waiting = { state: "awaiting_approval" } as CommitView;
    expect(projectCommitLifecycle(waiting).phase).toBe("awaiting_approval");
  });

  it("says a final refusal is over instead of asking to try again", async () => {
    const stale = new AomiApiError(409, "commit_managed_authority_stale", "x");
    const { result } = renderHook(() => useApprovalStep());
    await act(() => result.current.run(() => Promise.reject(stale)));
    expect(result.current.error).toBe(
      "Your account, its permission or the market changed · nothing was signed",
    );
  });
});
