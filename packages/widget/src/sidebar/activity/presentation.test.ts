import { AomiApiError } from "@aomi-labs/client";
import { describe, expect, it } from "vitest";
import {
  approvalLimit,
  approvalScope,
  olderReviewRef,
  reviewErrorTitle,
} from "./presentation";

describe("reviewErrorTitle", () => {
  it.each([
    new Error('HTTP 500: {"code":"commit_internal_error"}'),
    new AomiApiError(500, "commit_internal_error", "HTTP 500"),
  ])("avoids suggesting another send when status is unknown", (error) => {
    expect(reviewErrorTitle(error)).toBe(
      "Couldn’t verify the transaction. Check your wallet before trying again.",
    );
  });

  it("keeps the network's reason for a refused send, not its logs", () => {
    const error = new Error(
      'Simulation failed. Message: Transaction simulation failed: Error processing Instruction 6: Computational budget exceeded. Logs: [ "Program L2TE invoke [1]" ]. Catch the `SendTransactionError` and call `getLogs()` on it for full details.',
    );
    expect(reviewErrorTitle(error)).toBe(
      "The network refused the transaction: Computational budget exceeded.",
    );
    expect(reviewErrorTitle(new Error("User rejected"))).toBe("User rejected");
    expect(reviewErrorTitle(new Error("commit_signed_out_of_compute"))).toMatch(
      /ran out of compute, so nothing was sent/,
    );
    expect(reviewErrorTitle(new Error("commit_signed_would_fail"))).toMatch(
      /would fail now, so nothing was sent/,
    );
    expect(
      reviewErrorTitle(
        new Error('HTTP 422: {"code":"commit_envelope_mismatch"}'),
      ),
    ).toMatch(
      /changed the transaction beyond what it may, so nothing was sent/,
    );
    expect(
      reviewErrorTitle(
        new AomiApiError(422, "commit_signed_would_fail", "HTTP 422: Refused"),
      ),
    ).toMatch(/would fail now, so nothing was sent/);
    expect(reviewErrorTitle("nope")).toBe("Action response failed");
  });
});

describe("a signature that waits for an earlier review", () => {
  const body = {
    code: "commit_older_review_first",
    message: "An earlier review is still waiting. Sign or reject it first.",
    older_commit_ref: "cmt_older",
  };
  it.each([
    ["thread route", new Error(`HTTP 409: Conflict\n${JSON.stringify(body)}`)],
    [
      "ref route",
      new AomiApiError(
        409,
        body.code,
        `HTTP 409: ${body.message}`,
        false,
        undefined,
        body,
      ),
    ],
  ])("says so and names it (%s)", (_route, error) => {
    expect(reviewErrorTitle(error)).toBe(body.message);
    expect(olderReviewRef(error)).toBe("cmt_older");
  });
  it("asks for a fresh one when the earlier was rejected", () => {
    const error = new Error('HTTP 409: {"code":"commit_restage_needed"}');
    expect(reviewErrorTitle(error)).toMatch(/Ask again to prepare it fresh/);
    expect(olderReviewRef(error)).toBeUndefined();
  });
});

describe("approvalLimit", () => {
  it("reads unlimited only from the backend, never from a huge finite cap", () => {
    const approval = {
      kind: "allowance",
      asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      spender: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
      amount: "1461501637330902918203684832716283019655932542975",
      unlimited: false,
      decimals: 6,
    } as Parameters<typeof approvalLimit>[0];
    expect(approvalLimit(approval)).toBe(
      "1,461,501,637,330,902,918,203,684,832,717T",
    );
    expect(approvalScope(approval)).toBe("Spending limit");
    expect(approvalLimit({ ...approval, unlimited: true })).toBe("Unlimited");
    expect(approvalLimit({ ...approval, amount: "0" })).toBe("Revoked");
  });
});
