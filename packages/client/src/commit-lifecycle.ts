import { serviceLocation } from "./service-location";
import { UserState } from "./user-state";
import type { ActionRequest } from "./agent/types";
import type {
  CommitRecoveryRecord,
  CommitSubmissionPhase,
  CommitView,
  MessageCommitReview,
  MessageActionReview,
  OnChainOutcome,
} from "./commits";
import type { components } from "./generated/agent-v1/types";

const WALLET_REFUSALS: Readonly<Record<string, string>> = {
  commit_wallet_paused: "This wallet is paused. Nothing was signed.",
  commit_wallet_archived: "This wallet is archived. Nothing was signed.",
  commit_wallet_no_access:
    "This connection can't use this wallet. Nothing was signed.",
};

/** Why Commit Service refused before anything was signed, when it is final.
 * A service action's code names no single cause. */
export function commitRefusal(code?: string | null): string | undefined {
  if (!code || code === "commit_managed_service_unavailable") return undefined;
  if (Object.hasOwn(WALLET_REFUSALS, code)) return WALLET_REFUSALS[code];
  return code.startsWith("commit_managed_") ||
    code === "commit_authority_revoked"
    ? "Your account, its permission or the market changed · nothing was signed"
    : undefined;
}

/** Why Aomi did not sign or send, for codes whose cause a person can act on
 * or at least understand. */
const REASONS: Readonly<Record<string, string>> = {
  commit_trade_simulation_failed: "It would fail now.",
  commit_send_reverted: "It would fail now.",
  commit_signed_would_fail: "It would fail now.",
  commit_trade_open_too_long: "It stays open too long.",
  commit_send_too_late: "Its time was over.",
  commit_trade_changes_control: "It would change who controls the wallet.",
  commit_wallet_control_change: "It would change who controls the wallet.",
  commit_trade_not_only_a_send: "It does more than send.",
  commit_safety_scope_stale: "It no longer does what was checked.",
  commit_safety_candidate_mismatch: "It no longer does what was checked.",
  commit_safety_envelope_mismatch: "It no longer does what was checked.",
  commit_wallet_transaction_changed: "It no longer does what was checked.",
  commit_dependency_failed: "The one before it didn’t go through.",
  commit_wallet_paused: "This wallet is paused.",
  commit_wallet_archived: "This wallet is archived.",
  commit_wallet_no_access: "This connection can’t use this wallet.",
  commit_wallet_key_missing: "This wallet’s key is missing.",
  commit_wallet_owner_changed: "Somebody else controls this wallet too.",
  commit_wallet_refused_by_protection: "The chain’s own rules refused it.",
  commit_wallet_network_unsupported:
    "This wallet doesn’t work on that network.",
  commit_wallet_transaction_unsupported: "This wallet can’t send that.",
  commit_wallet_message_unsupported: "This wallet can’t sign that message.",
  commit_wallet_trade_too_large: "It is too big for one transaction.",
  commit_wallet_sol_wrapped: "Part of this wallet’s SOL is wrapped.",
  commit_sol_too_little: "It sends less SOL than an address must hold.",
  commit_wallet_needs_sol: "The wallet has too little SOL.",
  commit_send_insufficient_funds: "The wallet can’t pay the network fee.",
  commit_wallet_gas_limit: "Aomi paid all the gas it does in a day.",
  commit_chain_changing: "The chain’s own rules are being changed.",
  commit_rpc_unavailable: "The network doesn’t answer.",
  commit_rpc_rejected: "The network doesn’t take it yet.",
  commit_signer_nonce_pending: "Something before it is still on its way.",
  commit_wallet_being_made: "The wallet is still being made there.",
};
/** Why a commit was not signed or sent, in one sentence; nothing for a code
 * that only says something to Aomi. */
export const commitReason = (code?: string | null): string | undefined =>
  code && Object.hasOwn(REASONS, code) ? REASONS[code] : undefined;

/** What the service did with a signed action. */
export type ServiceAnswer = {
  state: "pending" | "applied" | "rejected" | "not_sent" | "unknown";
  /** The service's own short words for an applied action. */
  label?: string;
  detail?: string;
};

/** Signing a service action and the service running it finish at different
 * times. Reads what it acknowledged for this confirmed commit. */
export function serviceAnswer(view: CommitView): ServiceAnswer {
  const receipt = view.service_receipt;
  if (receipt?.request_id !== view.commit_id) return { state: "pending" };
  if (receipt.status === "not_dispatched") return { state: "not_sent" };
  if (receipt.outcome === "pending" || receipt.outcome === "rejected")
    return { state: receipt.outcome };
  if (receipt.outcome !== "applied") return { state: "unknown" };
  const shown = receipt.presentation as Record<string, unknown> | undefined;
  const words = (value: unknown, most: number) =>
    typeof value === "string" && value.trim() && value.length <= most
      ? value.trim()
      : undefined;
  const filled = shown?.quantity as Record<string, unknown> | undefined;
  const amount = words(filled?.amount, 40);
  const symbol = words(filled?.symbol, 16);
  return {
    state: "applied",
    label: words(shown?.label, 32),
    detail:
      [amount && symbol && `${amount} ${symbol}`, words(shown?.detail, 80)]
        .filter(Boolean)
        .join(" · ") || undefined,
  };
}

export type CommitPresentation = {
  phase:
    | "ready"
    | "awaiting_approval"
    | "signing"
    | "waiting_predecessor"
    | "unavailable"
    | "preparing"
    | "switching_chain"
    | "awaiting_wallet"
    | "checking_submission"
    | "submitted"
    | "confirmed"
    | "rejected"
    | "failed"
    | "expired";
  label: string;
  transactionId?: string;
  /** Set when the chain's receipt, not Commit Service, supplies the label.
   * The phase stays `submitted`; Commit Service's terminal state replaces it. */
  onChain?: OnChainOutcome;
};

/** A message commit's review: a `sign` request for an `evm_message` or an
 * `svm_message`. */
export function isMessageReview(
  review: ActionRequest | undefined,
): review is MessageCommitReview {
  return (
    review?.type === "sign" &&
    (review.executionKind === "evm_message" ||
      review.executionKind === "svm_message")
  );
}

/**
 * A service action is authoritative only with the host's completed check.
 * `null` means a malformed or unverified action. `undefined` is a normal message.
 */
export function verifiedMessageAction(
  request: ActionRequest | undefined,
): MessageActionReview | null | undefined {
  if (!isMessageReview(request)) return;
  const rows = request.messageReview?.rows;
  if (
    rows !== undefined &&
    (!Array.isArray(rows) ||
      rows.some((row) => !row || typeof row.kind !== "string"))
  )
    return null;
  const guard = request.transactionSafety?.assessment.checks?.find(
    (check) => check.guardId === "managed_action",
  );
  if (!guard && !rows?.some((row) => row.kind === "action")) return;
  if (guard?.state !== "complete" || rows?.length !== 1) return null;
  const row = rows[0];
  if (
    row.kind !== "action" ||
    !serviceLocation(row.location) ||
    typeof row.action !== "string" ||
    !row.action.trim() ||
    (row.signer !== "owner" && row.signer !== "delegate") ||
    typeof row.owner !== "string" ||
    !row.owner.trim() ||
    !request.signer ||
    (row.signer === "owner" &&
      !UserState.sameAddress(
        { chain: request.chainFamily, address: row.owner },
        { chain: request.chainFamily, address: request.signer },
      )) ||
    typeof row.title !== "string" ||
    !row.title.trim() ||
    typeof row.terms !== "string" ||
    (row.account !== undefined && typeof row.account !== "string") ||
    !Array.isArray(row.effects) ||
    (!row.effects.length && !row.terms.trim()) ||
    !row.effects.every(
      (effect) =>
        effect &&
        ["position", "margin", "balance"].includes(effect.kind) &&
        typeof effect.asset === "string" &&
        typeof effect.symbol === "string" &&
        effect.symbol.trim() &&
        typeof effect.amount === "string" &&
        /^[+-]?\d+(?:\.\d+)?$/.test(effect.amount) &&
        typeof effect.label === "string" &&
        effect.label.trim() &&
        typeof effect.estimated === "boolean",
    )
  )
    return null;
  return row;
}

/** An off-chain message signature: nothing is sent, so a confirmed one has a
 * `signature` and no transaction. */
export function isMessageCommit(view: CommitView): boolean {
  return (
    isMessageReview(view.review?.request) ||
    (view.action?.kind === "sign" &&
      (view.action.payload.kind === "evm_message" ||
        view.action.payload.kind === "svm_message")) ||
    typeof view.signature === "string"
  );
}

/** Consumes only eligibility facts already present in a review. The current
 * wire contract does not say whether simulation/guards were required when
 * `simulation` is absent; the client must leave that case to server admission
 * rather than invent an eligibility rule. An empty guard list is not a blocker.
 * `reason` says why a request isn't eligible, or what the checks leave out of
 * an eligible one that guards cover only generically or in part. */
export function reviewEligibility(
  request: ActionRequest | undefined,
):
  | { state: "eligible" | "blocked" | "unresolved"; reason?: string }
  | undefined {
  if (!request || request.type === "user_input") return undefined;
  if (verifiedMessageAction(request) === null)
    return { state: "blocked", reason: "Couldn’t verify this action." };
  if (request.transactionSafety) {
    const { assessment, decision, authority } = request.transactionSafety;
    // A decision that asks is the owner's to approve; only `blocked` refuses.
    const eligibility =
      authority.eligibility !== "eligible"
        ? authority.eligibility
        : decision.eligibility === "blocked"
          ? "blocked"
          : "eligible";
    return {
      state: eligibility,
      reason:
        eligibility === "eligible"
          ? coverageLimit(assessment)
          : authority.eligibility !== "eligible"
            ? authority.reasonCode
            : decision.reasonCode,
    };
  }
  if (!request || request.type === "sign" || !request.simulation)
    return undefined;
  const simulation = request.simulation;
  const failedGuard = simulation.guards.find(
    (guard) => guard.status === "failed",
  );
  if (failedGuard)
    return {
      state: "blocked",
      reason: failedGuard.message ?? `${failedGuard.name} blocked execution`,
    };
  if (simulation.status === "failed")
    return { state: "blocked", reason: "Simulation failed" };
  if (
    simulation.status !== "passed" ||
    simulation.guards.some(
      (guard) => !["passed", "warning"].includes(guard.status),
    )
  )
    return {
      state: "unresolved",
      reason: "Execution eligibility is unresolved",
    };
  return { state: "eligible" };
}

/** What a guard assessment leaves unchecked; nothing when coverage is full. */
function coverageLimit({
  coverage,
  limitations,
}: components["schemas"]["GuardAssessment"]): string | undefined {
  if (coverage === "supported") return undefined;
  const messages = [...new Set(limitations.map(({ message }) => message))];
  return (
    messages.join(" · ") ||
    (coverage === "generic"
      ? "Only generic checks cover this request"
      : "Guards cover only part of this request")
  );
}

/** The wallet couldn't pay the network fee. */
const NO_GAS = "commit_send_insufficient_funds";
/** The wallet has less SOL than its address and new token accounts must hold. */
const NO_SOL = "commit_wallet_needs_sol";

/** Codes no later try can change: the key is gone, or the signer or the chain
 * answered something nobody can act on (a 404 among them). */
const NO_KEY = "commit_wallet_key_missing";
const UNSIGNABLE = "commit_invalid_payload";

/** Aomi's own key signs and sends it: it runs by itself, or was approved. */
export const isAomiSigning = (view: CommitView): boolean =>
  (view.state === "needs_signature" || view.state === "awaiting_broadcast") &&
  (view.signing_mode === "auto" || view.approval?.state === "approved");

/** How long signing after an approval may take before the UI says so. */
const SLOW_SIGNING_SECONDS = 30;

/**
 * What keeps a commit Aomi signs from going out. `no_gas`, `no_sol` and
 * `refused`, whose `commitReason` says why, ended it. `no_key` and `unsignable`
 * never end well, so the UI stops waiting there and offers to drop it.
 * `retrying` runs by itself or is signed, was refused and is tried again;
 * `slow` is an approved one that is still being signed.
 */
export type SigningTrouble =
  | "no_gas"
  | "no_sol"
  | "no_key"
  | "unsignable"
  | "refused"
  | "retrying"
  | "slow";

export function signingTrouble(
  view: CommitView,
  now = Date.now() / 1000,
): SigningTrouble | undefined {
  const code = view.failure_code;
  const auto = view.signing_mode === "auto";
  if (view.state === "failed")
    return code === NO_GAS
      ? "no_gas"
      : code === NO_SOL
        ? "no_sol"
        : code === NO_KEY
          ? "no_key"
          : auto && !view.transaction_id && commitReason(code)
            ? "refused"
            : undefined;
  // Tried until its time was over: the last reason stays on it.
  if (view.state === "expired")
    return auto && !view.transaction_id && commitReason(code)
      ? "refused"
      : undefined;
  if (!isAomiSigning(view)) return undefined;
  // Signed already; what didn't take it may still.
  if (view.state === "awaiting_broadcast") return code ? "retrying" : undefined;
  // What nobody approved, the service ends by itself when it can't work.
  if (view.approval?.state === "approved") {
    if (code === NO_KEY) return "no_key";
    if (code === UNSIGNABLE) return "unsignable";
  }
  const approvedAt = view.approval?.approved_at;
  if (code && view.approval?.state !== "approved") return "retrying";
  return code || (approvedAt && now - approvedAt > SLOW_SIGNING_SECONDS)
    ? "slow"
    : undefined;
}

/** The wallet was asked and its answer never came back (the page reloaded,
 * say): no hash and no accepted batch, so the owner may still reject it. */
export function isWalletAttemptUnanswered(
  view: CommitView,
  recovery?: CommitRecoveryRecord,
): boolean {
  const attempt = view.wallet_attempt;
  return Boolean(
    view.state === "needs_signature" &&
    attempt?.state === "awaiting_wallet" &&
    !attempt.transaction_id &&
    !recovery?.callsId &&
    !recovery?.transactionId &&
    !recovery?.transactionIds?.length,
  );
}

/** One semantic projection for transcript, review, and activity surfaces.
 * `awaiting_wallet` in a durable record means the attempt exists; after a
 * reload it does not prove that a provider prompt is still open. */
export function projectCommitLifecycle(
  view: CommitView,
  phase?: CommitSubmissionPhase,
  recovery?: CommitRecoveryRecord,
  onChain?: OnChainOutcome,
): CommitPresentation {
  if (isMessageCommit(view)) return projectMessageLifecycle(view, phase);
  const transactionId =
    view.transaction_id ??
    view.wallet_attempt?.transaction_id ??
    recovery?.transactionId ??
    recovery?.transactionIds?.at(-1) ??
    undefined;
  if (view.state === "confirmed")
    return { phase: "confirmed", label: "Confirmed", transactionId };
  if (view.state === "rejected") {
    const rejectionPhase = view.wallet_attempt?.phase;
    const label =
      view.wallet_attempt?.reason_category === "user_rejected"
        ? rejectionPhase === "chain_switch"
          ? "Wallet rejected the network switch"
          : rejectionPhase === "transaction_request"
            ? "Wallet rejected the transaction request"
            : "Wallet rejected the request"
        : view.wallet_attempt
          ? "Wallet request rejected"
          : view.approval?.state === "cancelled"
            ? "Cancelled · nothing was signed"
            : "Request rejected";
    return { phase: "rejected", label, transactionId };
  }
  if (view.state === "failed")
    return {
      phase: "failed",
      label:
        view.failure_code === "wallet_not_submitted" ||
        view.failure_code === "wallet_calls_offchain_failure_400"
          ? "Your wallet refused the request · nothing was sent"
          : signingTrouble(view) === "no_gas"
            ? "The wallet can’t pay the network fee · nothing was sent"
            : signingTrouble(view) === "no_sol"
              ? "The wallet has too little SOL · nothing was sent"
              : !view.transaction_id && commitReason(view.failure_code)
                ? `${commitReason(view.failure_code)} Nothing was sent.`
                : view.failure_code
                  ? `Transaction failed: ${view.failure_code}`
                  : "Transaction failed",
      transactionId,
    };
  if (view.state === "expired")
    return {
      phase: "expired",
      label:
        view.approval?.state === "expired"
          ? "Expired · nothing was signed"
          : view.wallet_attempt
            ? "Expired · wallet outcome unknown"
            : "Request expired",
      transactionId,
    };
  if (view.state === "awaiting_approval")
    return { phase: "awaiting_approval", label: "Waiting for your approval" };
  // The chain's receipt, until Commit Service settles. It never outranks a
  // terminal state above, and a mismatched attempt drops it.
  if (onChain && view.wallet_attempt?.state !== "mismatched")
    return {
      phase: "submitted",
      label: onChain === "success" ? "Confirmed on chain" : "Failed on chain",
      transactionId,
      onChain,
    };
  if (view.state === "submitted")
    return {
      phase: "submitted",
      label: "Submitted; confirming",
      transactionId,
    };
  if (view.wallet_attempt?.state === "mismatched")
    return {
      phase: "failed",
      label: "Submitted transaction did not match the reviewed request",
      transactionId,
    };
  if (
    view.wallet_attempt?.state === "reported" ||
    view.wallet_attempt?.state === "observing"
  )
    return {
      phase: "submitted",
      label: "Submitted; confirming",
      transactionId,
    };
  if (phase === "switching_chain")
    return { phase, label: "Switch network in your wallet", transactionId };
  if (phase === "awaiting_wallet" || phase === "one_by_one")
    return {
      phase: "awaiting_wallet",
      label:
        phase === "one_by_one"
          ? "Your wallet can't batch these. Approve each one in your wallet"
          : "Approve in your wallet",
      transactionId,
    };
  if (phase === "submitting")
    return {
      phase: "preparing",
      label: "Submitting transaction",
      transactionId,
    };
  if (phase === "preparing")
    return { phase, label: "Preparing wallet request", transactionId };
  if (view.wallet_attempt || recovery?.attemptId)
    return {
      phase: "checking_submission",
      label: "Wallet outcome unknown; check status before submitting again",
      transactionId,
    };
  // Aomi signs with the agent wallet; nothing for the browser to do.
  if (signingTrouble(view) === "retrying")
    return { phase: "signing", label: "Trying again" };
  if (
    isAomiSigning(view) &&
    (view.approval?.state === "approved" || view.state === "awaiting_broadcast")
  )
    return { phase: "signing", label: "Signing…" };
  // The service only admits reviews carrying the guard scope (v3+).
  // Older reviews cannot unlock after a predecessor confirms.
  if (
    !view.action &&
    view.state === "needs_signature" &&
    view.signing_mode !== "auto" &&
    (!view.review || view.review.version < 3)
  )
    return { phase: "unavailable", label: "Review unavailable" };
  if (
    !view.action &&
    view.state === "needs_signature" &&
    view.signing_mode !== "auto" &&
    !view.atomic &&
    !view.transaction_id &&
    view.batch?.predecessor_commit_id
  )
    return {
      phase: "waiting_predecessor",
      label: "Waiting for previous transaction",
    };
  if (!view.action)
    return { phase: "unavailable", label: "Transaction not ready" };
  return { phase: "ready", label: "Ready to submit" };
}

/** A message has no wallet attempt, broadcast or transaction: it is signed
 * (by Aomi, or the wallet through `sign`) or it is not. */
function projectMessageLifecycle(
  view: CommitView,
  phase?: CommitSubmissionPhase,
): CommitPresentation {
  switch (view.state) {
    case "confirmed":
      return { phase: "confirmed", label: "Signed" };
    case "rejected":
      return {
        phase: "rejected",
        label:
          view.approval?.state === "cancelled"
            ? "Cancelled · nothing was signed"
            : "Request rejected",
      };
    case "failed":
      return {
        phase: "failed",
        label:
          (!view.signature && commitRefusal(view.failure_code)) ||
          (!view.signature && commitReason(view.failure_code)) ||
          (view.failure_code
            ? `Signature failed: ${view.failure_code}`
            : "Signature failed"),
      };
    case "expired":
      return { phase: "expired", label: "Expired · nothing was signed" };
    case "awaiting_approval":
      return { phase: "awaiting_approval", label: "Waiting for your approval" };
  }
  // The only local step is the wallet's own signature prompt.
  if (phase) return { phase: "awaiting_wallet", label: "Sign in your wallet" };
  if (signingTrouble(view) === "retrying")
    return { phase: "signing", label: "Trying again" };
  if (view.approval?.state === "approved" || !view.action)
    return { phase: "signing", label: "Signing…" };
  return { phase: "ready", label: "Ready to sign" };
}
