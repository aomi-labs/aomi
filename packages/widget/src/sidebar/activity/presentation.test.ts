import { AomiApiError } from "@aomi-labs/client";
import { describe, expect, it } from "vitest";
import {
  approvalValue,
  approvalScope,
  olderReviewRef,
  reviewErrorTitle,
  shownAssetAmount,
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

  it("never shows a server failure's raw body", () => {
    expect(
      reviewErrorTitle(new Error('HTTP 500: \n{"error":"internal_error"}')),
    ).toBe(
      "Something went wrong on our side. Check the status before trying again.",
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
      /timed out\. Nothing was sent/,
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

describe("approvalValue", () => {
  it("reads unlimited only from the backend, never from a huge finite cap", () => {
    const approval = {
      kind: "allowance",
      standard: "erc20",
      account: "Owner",
      asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      spender: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
      amount: "1461501637330902918203684832716283019655932542975",
      unlimited: false,
      decimals: 6,
    } as const;
    expect(approvalValue(approval).limit).toBe(
      "1,461,501,637,330,902,918,203,684,832,716,283,019,655,932.542975",
    );
    for (const amount of [null, "", "-1", "1e10", "0x12"]) {
      expect(approvalValue({ ...approval, amount }).limit).toBeUndefined();
    }
    expect(approvalValue({ ...approval, decimals: -1 }).limit).toBeUndefined();
    expect(
      approvalValue({ ...approval, amount: "42000", decimals: null }).limit,
    ).toBe("42,000 raw units");
    expect(approvalScope(approval, approvalValue(approval), "Router")).toBe(
      "Router can spend",
    );
    expect(approvalValue({ ...approval, unlimited: true })).toEqual({
      limit: "No limit",
      warning: true,
    });
    expect(approvalValue({ ...approval, amount: "0" }).limit).toBe("Revoked");
  });

  it("distinguishes a zero delegate limit from a revoked delegation", () => {
    const change = {
      account: "Owner",
      spender: "Delegate",
      asset: "Mint",
      standard: "spl_token",
      kind: "allowance",
      amount: "0",
    } as const;
    expect(approvalValue({ ...change, approved: true })).toEqual({
      limit: "0",
    });
    expect(approvalValue({ ...change, approved: false })).toEqual({
      limit: "Revoked",
      revoked: true,
    });
    expect(
      approvalValue({ ...change, approved: true, unlimited: true }),
    ).toEqual({});
    expect(approvalValue({ ...change, approved: false, amount: "1" })).toEqual(
      {},
    );
  });

  it("requires a coherent verdict for operator and one-token permissions", () => {
    const operator = {
      account: "Owner",
      spender: "Operator",
      asset: "Collection",
      standard: "erc721_or_erc1155",
      kind: "operator",
    } as const;
    expect(approvalValue(operator)).toEqual({});
    expect(approvalValue({ ...operator, approved: true })).toEqual({
      limit: "Allowed",
      warning: true,
    });
    expect(approvalValue({ ...operator, approved: false }).revoked).toBe(true);
    for (const extra of [
      { approved: true, amount: "0" },
      { approved: false, unlimited: true },
      { approved: false, standard: "spl_token" },
      { approved: true, standard: "erc20" },
    ] as const)
      expect(approvalValue({ ...operator, ...extra })).toEqual({});
    const nft = {
      ...operator,
      standard: "erc721",
      kind: "token",
      tokenId: "0",
      spender: "0x" + "0".repeat(40),
    } as const;
    expect(approvalValue({ ...nft, approved: false }).revoked).toBe(true);
    expect(approvalValue({ ...nft, approved: true })).toEqual({});
    expect(approvalValue({ ...nft, spender: "Other", approved: null })).toEqual(
      {},
    );
  });
});

it("scales a decimal quantity without losing low digits to a float", () => {
  const change = { amount: "9007199254740993", uiMultiplier: "1.001" };
  expect(shownAssetAmount(change, 0)).toEqual({
    shown: "9,016,206,453,995,733.993",
    raw: "9007199254740993 raw × 1.001 display multiplier",
  });
  expect(shownAssetAmount({ ...change, uiMultiplier: "invalid" }, 0)).toEqual({
    shown: "9,007,199,254,740,993 unscaled",
  });
});

it.each([
  ["1", "<0.00000001", "0.000000000000000001"],
  ["9999999999", "<0.00000001", "0.000000009999999999"],
  ["12345678901", "0.00000001235", "0.000000012345678901"],
  ["1000000000000", "0.000001", undefined],
])("shows %s wei as %s", (amount, shown, raw) => {
  expect(shownAssetAmount({ amount }, 18)).toEqual(
    raw ? { shown, raw } : { shown },
  );
});
