import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  AomiApiError,
  projectCommitLifecycle,
  type CommitView,
} from "@aomi-labs/client";
import { useApprovalStep } from "./approval";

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
    expect(result.current.error).toBe("Couldn’t sign right now. Try again.");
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
