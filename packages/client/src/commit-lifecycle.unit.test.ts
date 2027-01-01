import { describe, expect, it } from "vitest";
import type { CommitView, MessageCommitReview } from "./commits";
import {
  projectCommitLifecycle,
  reviewEligibility,
  serviceAnswer,
  commitReason,
  signingTrouble,
  verifiedMessageAction,
} from "./commit-lifecycle";

const ready: CommitView = {
  version: 1,
  commit_id: "commit-1",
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
  review: null,
  wallet_attempt: null,
  action: {
    kind: "start_wallet_send",
    review_digest: "digest",
    payload: {
      kind: "evm_transaction",
      chain_id: 8453,
      signer: "0x1111111111111111111111111111111111111111",
      nonce: 1,
      transaction: {
        to: "0x2222222222222222222222222222222222222222",
        value: "0",
        data: "0x",
        gas_limit: 21000,
        max_fee_per_gas: "1",
        max_priority_fee_per_gas: "1",
      },
    },
  },
};

describe("what keeps an approved commit from going out", () => {
  const approved = (approved_at: number, patch: Partial<CommitView> = {}) =>
    ({
      ...ready,
      approval: { state: "approved", approved_at },
      ...patch,
    }) as CommitView;

  it.each([
    [undefined, "needs_signature", null],
    ["slow", "needs_signature", "commit_paymaster_data_unavailable"],
    ["no_key", "needs_signature", "commit_wallet_key_missing"],
    ["unsignable", "needs_signature", "commit_invalid_payload"],
    ["no_key", "failed", "commit_wallet_key_missing"],
    ["no_gas", "failed", "commit_send_insufficient_funds"],
    ["no_sol", "failed", "commit_wallet_needs_sol"],
    [undefined, "failed", "commit_sol_too_little"],
    [undefined, "failed", "execution_reverted"],
  ] as const)("is %s when %s with %s", (trouble, state, failure_code) => {
    expect(signingTrouble(approved(100, { state, failure_code }), 110)).toBe(
      trouble,
    );
  });

  it("is slow once signing takes longer than it should", () => {
    expect(signingTrouble(approved(100), 131)).toBe("slow");
  });

  const auto = (extra: Partial<CommitView>) =>
    ({ ...ready, action: null, signing_mode: "auto", ...extra }) as CommitView;

  it("says what Aomi tries again by itself is not for the person", () => {
    const view = auto({ failure_code: "commit_bundler_quote_unavailable" });
    expect(signingTrouble(view)).toBe("retrying");
    expect(projectCommitLifecycle(view)).toMatchObject({
      phase: "signing",
      label: "Trying again",
    });
  });

  it.each([
    auto({ state: "awaiting_broadcast" }),
    approved(100, { state: "awaiting_broadcast" }),
  ])("says it is tried again when the network didn't take it yet", (view) => {
    expect(signingTrouble(view)).toBeUndefined();
    expect(projectCommitLifecycle(view)).toMatchObject({ label: "Signing…" });
    const refused = {
      ...view,
      failure_code: "commit_send_insufficient_funds",
    };
    expect(signingTrouble(refused)).toBe("retrying");
    expect(projectCommitLifecycle(refused)).toMatchObject({
      phase: "signing",
      label: "Trying again",
    });
  });

  it.each(["failed", "expired"] as const)(
    "names why Aomi did not send one that %s",
    (state) => {
      const view = auto({ state, failure_code: "commit_wallet_gas_limit" });
      expect(signingTrouble(view)).toBe("refused");
      expect(commitReason(view.failure_code)).toBe(
        "Aomi paid all the gas it does in a day.",
      );
      expect(
        signingTrouble(auto({ state, failure_code: "commit_expired" })),
      ).toBeUndefined();
    },
  );

  it("is nothing for a commit the person signs", () => {
    expect(
      signingTrouble({ ...ready, failure_code: "commit_invalid_payload" }),
    ).toBeUndefined();
  });

  it("says a wallet without gas sent nothing", () => {
    expect(
      projectCommitLifecycle(
        approved(100, {
          state: "failed",
          failure_code: "commit_send_insufficient_funds",
        }),
      ).label,
    ).toBe("The wallet can’t pay the network fee · nothing was sent");
  });
});

it("reads only this commit's own answer from a service", () => {
  const answer = (receipt?: object) =>
    serviceAnswer({
      ...ready,
      state: "confirmed",
      service_receipt: receipt && { request_id: "commit-1", ...receipt },
    } as CommitView);
  const filled = {
    outcome: "applied",
    presentation: { label: "Filled", detail: "x".repeat(81) },
  };
  expect(answer()).toEqual({ state: "pending" });
  expect(answer({ ...filled, request_id: "other" }).state).toBe("pending");
  expect(answer({ status: "not_dispatched" }).state).toBe("not_sent");
  expect(answer({ outcome: "unknown" }).state).toBe("unknown");
  expect(answer(filled)).toEqual({ state: "applied", label: "Filled" });
  const partial = {
    label: "Partly filled, rest cancelled",
    quantity: { amount: "0.4", symbol: "ETH" },
    detail: "$1,450.10 average",
  };
  expect(answer({ outcome: "applied", presentation: partial }).detail).toBe(
    "0.4 ETH · $1,450.10 average",
  );
});

describe("service action review", () => {
  const change = {
    kind: "balance",
    asset: "eth",
    symbol: "ETH",
    amount: "-0.012345678901234567",
    label: "Transfer",
    estimated: false,
  };
  const action = {
    kind: "action",
    title: "Send ETH",
    terms: "To account 007",
    location: {
      package: "example/service",
      name: "Example",
      network: "sandbox",
    },
    signer: "delegate",
    owner: "account-holder",
    action: "transfer",
    effects: [change],
  };
  function request(
    rows: unknown[],
    checks: unknown[] = [{ guardId: "managed_action", state: "complete" }],
  ) {
    return {
      type: "sign",
      executionKind: "evm_message",
      chainFamily: "evm",
      signer: "agent-key",
      messageReview: { kind: "generic", rows },
      transactionSafety: {
        assessment: { coverage: "supported", limitations: [], checks },
        authority: { eligibility: "eligible" },
        decision: { eligibility: "eligible" },
      },
    } as MessageCommitReview;
  }
  it("uses the checked action without rounding its amounts or inferring the asset", () => {
    const review = request([action]);
    expect(verifiedMessageAction(review)).toEqual(action);
    expect(reviewEligibility(review)?.state).toBe("eligible");
  });
  it("blocks malformed, mixed, and unverified actions but leaves ordinary messages alone", () => {
    const text = { kind: "text", text: "Send ETH" };
    for (const review of [
      request([action], []),
      request([null]),
      request([{ ...action, signer: "owner" }]),
      request([action], [{ guardId: "managed_action", state: "failed" }]),
      request([text]),
      request([text, action]),
      request([{ ...action, signer: "unknown" }]),
      request([{ ...action, location: {} }]),
      request([{ ...action, action: 42 }]),
      request([{ ...action, effects: [], terms: "" }]),
      request([{ ...action, effects: [{ ...change, kind: "future" }] }]),
      request([{ ...action, effects: [{ ...change, amount: "1e6" }] }]),
    ]) {
      expect(verifiedMessageAction(review)).toBeNull();
      expect(reviewEligibility(review)?.state).toBe("blocked");
    }
    const regular = request([text], []);
    expect(verifiedMessageAction(regular)).toBeUndefined();
    expect(reviewEligibility(regular)?.state).toBe("eligible");
  });
});

describe("commit lifecycle projection", () => {
  it("keeps terminal chain outcome separate from assistant recovery", () => {
    const confirmed: CommitView = {
      ...ready,
      state: "confirmed",
      transaction_id: "0xhash",
      action: null,
      continuation: {
        version: 1,
        state: "assistant_recovery_required",
        attempts: 2,
        reason_code: "effect_reconciliation_required",
      },
    };
    expect(projectCommitLifecycle(confirmed)).toMatchObject({
      phase: "confirmed",
      label: "Confirmed",
    });
  });

  describe("chain receipt ahead of Commit Service", () => {
    const submittedView: CommitView = {
      ...ready,
      state: "submitted",
      action: null,
      transaction_id: "0xhash",
    };
    it("labels a successful receipt while Commit Service is still submitted", () => {
      expect(
        projectCommitLifecycle(submittedView, undefined, undefined, "success"),
      ).toMatchObject({
        phase: "submitted",
        label: "Confirmed on chain",
        onChain: "success",
      });
    });
    it("labels a reverted receipt as failed on chain", () => {
      expect(
        projectCommitLifecycle(submittedView, undefined, undefined, "reverted"),
      ).toMatchObject({ label: "Failed on chain", onChain: "reverted" });
    });
    it("prefers every Commit Service terminal state", () => {
      for (const [state, phase] of [
        ["confirmed", "confirmed"],
        ["failed", "failed"],
        ["rejected", "rejected"],
        ["expired", "expired"],
      ] as const) {
        const presentation = projectCommitLifecycle(
          { ...submittedView, state },
          undefined,
          undefined,
          "success",
        );
        expect(presentation.phase).toBe(phase);
        expect(presentation.onChain).toBeUndefined();
      }
    });
    it("drops the receipt label when Commit Service mismatches the attempt", () => {
      const presentation = projectCommitLifecycle(
        {
          ...submittedView,
          state: "needs_signature",
          wallet_attempt: {
            attempt_id: "attempt-1",
            transport: "browser_send",
            state: "mismatched",
            transaction_id: "0xhash",
            failure_code: "mismatch",
          },
        },
        undefined,
        undefined,
        "success",
      );
      expect(presentation).toMatchObject({ phase: "failed" });
      expect(presentation.onChain).toBeUndefined();
    });
  });

  it("claims wallet approval only after the provider invocation begins", () => {
    expect(projectCommitLifecycle(ready).phase).toBe("ready");
    expect(projectCommitLifecycle(ready, "preparing").label).toBe(
      "Preparing wallet request",
    );
    expect(projectCommitLifecycle(ready, "switching_chain").label).toBe(
      "Switch network in your wallet",
    );
    expect(projectCommitLifecycle(ready, "awaiting_wallet").label).toBe(
      "Approve in your wallet",
    );
    expect(
      projectCommitLifecycle({
        ...ready,
        wallet_attempt: {
          attempt_id: "attempt-1",
          transport: "browser_send",
          state: "awaiting_wallet",
          transaction_id: null,
          failure_code: null,
        },
      }),
    ).toMatchObject({
      phase: "checking_submission",
      label: "Wallet outcome unknown; check status before submitting again",
    });
  });

  it("treats a saved request ID without an admitted attempt as ready", () => {
    expect(
      projectCommitLifecycle(ready, undefined, { clientRequestId: "request" }),
    ).toMatchObject({ phase: "ready" });
    expect(
      projectCommitLifecycle(ready, undefined, {
        clientRequestId: "request",
        attemptId: "attempt-1",
      }),
    ).toMatchObject({ phase: "checking_submission" });
  });

  it("distinguishes manual rejection from wallet switch and transaction refusals", () => {
    expect(
      projectCommitLifecycle({ ...ready, state: "rejected", action: null }),
    ).toMatchObject({ label: "Request rejected" });
    for (const [phase, label] of [
      ["chain_switch", "Wallet rejected the network switch"],
      ["transaction_request", "Wallet rejected the transaction request"],
    ] as const) {
      expect(
        projectCommitLifecycle({
          ...ready,
          state: "rejected",
          action: null,
          wallet_attempt: {
            attempt_id: "attempt-1",
            transport: "browser_send",
            state: "awaiting_wallet",
            transaction_id: null,
            failure_code: null,
            phase,
            provider_code: "4001",
            reason_category: "user_rejected",
          },
        }),
      ).toMatchObject({ phase: "rejected", label });
    }
  });

  it("keeps known chain outcomes ahead of transient local phases", () => {
    expect(
      projectCommitLifecycle(
        { ...ready, state: "confirmed", transaction_id: "0xhash" },
        "awaiting_wallet",
      ),
    ).toEqual({
      phase: "confirmed",
      label: "Confirmed",
      transactionId: "0xhash",
    });
  });

  it("names a predecessor only for a pending member with a current review", () => {
    const review = {
      version: 3,
      revision: 1,
      digest: "digest",
      legs: [],
      request: { type: "execute_evm" as const, transactions: [] },
    } as NonNullable<CommitView["review"]>;
    const member: CommitView = {
      ...ready,
      action: null,
      review,
      batch: {
        batch_id: "batch",
        index: 1,
        ordered_stage_ids: ["evm:0", "evm:1"],
        ordered_commit_ids: ["first", "commit-1"],
        sources: [],
        predecessor_commit_id: "first",
        review_digest: "digest",
      },
    };
    expect(projectCommitLifecycle(member)).toMatchObject({
      phase: "waiting_predecessor",
      label: "Waiting for previous transaction",
    });
    for (const later of [
      null,
      { ...review, version: 1 },
      { ...review, version: 2 },
    ]) {
      expect(
        projectCommitLifecycle({ ...member, review: later }),
      ).toMatchObject({
        phase: "unavailable",
        label: "Review unavailable",
      });
    }
    for (const other of [
      { batch: null },
      { atomic: true },
      { signing_mode: "auto" as const },
    ]) {
      expect(projectCommitLifecycle({ ...member, ...other })).toMatchObject({
        phase: "unavailable",
        label: "Transaction not ready",
      });
    }
    expect(
      projectCommitLifecycle({ ...member, review: null, state: "confirmed" })
        .phase,
    ).toBe("confirmed");
    expect(
      projectCommitLifecycle({ ...member, action: ready.action }).phase,
    ).toBe("ready");
  });

  it("treats explicit failed guards as blockers even after simulation passed", () => {
    const request = {
      type: "execute_evm" as const,
      transactions: [],
      simulation: {
        status: "passed" as const,
        balanceChanges: [],
        approvals: [],
        fees: [],
        gas: null,
        guards: [
          { name: "funding", status: "failed" as const, message: "Blocked" },
        ],
        logs: [],
        warnings: [],
      },
    };
    expect(reviewEligibility(request)).toEqual({
      state: "blocked",
      reason: "Blocked",
    });
  });

  it("leaves guard applicability to server admission when no simulation is present", () => {
    expect(
      reviewEligibility({ type: "execute_evm", transactions: [] } as Parameters<
        typeof reviewEligibility
      >[0]),
    ).toBeUndefined();
  });
});

describe("a message refused before signing", () => {
  const CHANGED =
    "Your account, its permission or the market changed · nothing was signed";
  const failed = (failure_code: string | null, signature?: string) =>
    ({
      ...ready,
      state: "failed",
      failure_code,
      signature,
      action: {
        kind: "sign",
        review_digest: "digest",
        payload: { kind: "evm_message" },
      },
    }) as unknown as CommitView;

  it.each([
    ["commit_managed_authority_stale", undefined, CHANGED],
    ["commit_managed_action_changed", undefined, CHANGED],
    ["commit_authority_revoked", undefined, CHANGED],
    [
      "commit_wallet_paused",
      undefined,
      "This wallet is paused. Nothing was signed.",
    ],
    [
      "commit_wallet_no_access",
      undefined,
      "This connection can't use this wallet. Nothing was signed.",
    ],
    [
      "commit_managed_authority_stale",
      "0xsig",
      "Signature failed: commit_managed_authority_stale",
    ],
    ["commit_wallet_paused", "0xsig", "Signature failed: commit_wallet_paused"],
    ["some_new_code", undefined, "Signature failed: some_new_code"],
    [null, undefined, "Signature failed"],
  ])("%s (signature %s) reads %j", (code, signature, label) => {
    expect(projectCommitLifecycle(failed(code, signature))).toEqual({
      phase: "failed",
      label,
    });
  });
});
