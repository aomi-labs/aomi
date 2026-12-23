"use client";

/**
 * Approving a parked agent-wallet commit (`awaiting_approval`). Loaded lazily:
 * the sidebar card, the sign page and the scheduled-run strip only need it
 * once something is waiting.
 */
import { useState } from "react";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
import {
  AomiApiError,
  CommitApprovalForbiddenError,
  CommitExpiredError,
  CommitStaleError,
  isMessageCommit,
  type CommitHandle,
  type CommitView,
} from "@aomi-labs/client";
import { agentWalletsQuery } from "@/account/account-queries";
import { approveRuleChange } from "@/account/rules/rule-change-card";
import { rulesErrorCode, rulesFailure } from "@/account/rules/rules-format";
import { useShellAomi } from "@/account/transport";
import { signOutAndDisconnect } from "@/wallet/account/sign-out";
import { useAomiWalletKit } from "@/wallet/context";
import {
  TransactionReview,
  type StatusAction,
} from "@/sidebar/activity/transaction-review";
import { useApprovalAuthority } from "./approval-authority";
import { useSignHref, useSignUrl } from "./sign-href";

/**
 * The operation also points the agent wallet's own account at new code
 * (EIP-7702). The wallet runs that contract from then on, so say so first.
 */
export function accountChangeNotices(commit: CommitView): string[] {
  const change = commit.account_change;
  if (!change) return [];
  const short = (address: string) =>
    `${address.slice(0, 6)}…${address.slice(-4)}`;
  return [
    change.from
      ? `This also changes your agent wallet's account code (EIP-7702) from ${short(change.from)} to ${short(change.delegate)}. The wallet runs the new contract from now on.`
      : `This also turns your agent wallet into a smart account (EIP-7702) running ${short(change.delegate)}. The wallet runs that contract from now on.`,
  ];
}

export function approveLabel(commit: CommitView): string {
  // Over a rule: approving lets this one through and changes no rule.
  if (commit.rules?.asks.length) return "Approve once";
  if (isMessageCommit(commit)) return "Approve message";
  const legs = commit.batch?.ordered_commit_ids.length ?? 1;
  return legs > 1 ? `Approve ${legs} transactions` : "Approve transaction";
}

/** Why an approval was refused, in the words of what fixes it. */
const REFUSALS: Record<string, string> = {
  commit_wallet_paused: "This wallet is paused. Nothing was signed.",
  commit_wallet_archived: "This wallet is archived. Nothing was signed.",
  commit_wallet_no_access:
    "This connection can't use this wallet. Nothing was signed.",
  login_stale: "Saving a rule needs a recent sign-in.",
};

function approvalError(error: unknown): string {
  if (error instanceof CommitStaleError)
    return "This request changed. Review it again.";
  if (error instanceof CommitExpiredError)
    return "Expired · nothing was signed";
  if (error instanceof AomiApiError)
    return REFUSALS[error.code] ?? "Couldn't approve right now. Try again.";
  return error instanceof Error ? error.message : "The request failed";
}

/**
 * Runs one approve or reject at a time and keeps its error line, with a
 * sign-in button (`action`) when the login is too old for the step.
 */
export function useApprovalStep() {
  const kit = useAomiWalletKit();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [action, setAction] = useState<StatusAction>();
  const run = async (
    step: () => Promise<unknown>,
    onError?: (caught: unknown) => boolean | void,
  ) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setAction(undefined);
    try {
      await step();
    } catch (caught) {
      if (onError?.(caught)) return;
      setError(approvalError(caught));
      if (rulesErrorCode(caught) === "login_stale")
        setAction({
          label: "Sign in again",
          onClick: () => void signOutAndDisconnect(kit).catch(() => undefined),
        });
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, action, run };
}

/**
 * The first ask's `allow`, saved for the agent wallet that signs `commit`:
 * the rule goes in by its id, a change that waits for the owner is approved
 * here (signed in the admin wallet when one must sign), then `approve` runs.
 * A rule left waiting says so and leaves the card open.
 */
function useAllow(commit: CommitView, approve: () => Promise<unknown>) {
  const aomi = useShellAomi();
  const kit = useAomiWalletKit();
  const agents = useDisplayQuery(agentWalletsQuery(aomi));
  const allow = commit.rules?.asks[0]?.allow;
  // A commit names its signer, not its agent wallet.
  const signer = commit.signer.toLowerCase();
  const wallet = agents.data?.wallets.find((entry) =>
    entry.addresses.some(({ address }) => address.toLowerCase() === signer),
  );
  if (!allow || !wallet) return undefined;
  return async () => {
    const saved = await aomi.account.rules
      .save(wallet.id, allow)
      .catch((caught: unknown) => {
        throw new Error(
          rulesFailure(caught, "Couldn't save the rule. Try again."),
        );
      });
    if (saved.status === "waiting" && saved.rules.pending)
      try {
        await approveRuleChange(aomi, saved.rules.pending, kit);
      } catch (caught) {
        if (rulesErrorCode(caught) === "login_stale") throw caught;
        throw new Error(
          `The rule still needs your approval. ${rulesFailure(caught, "Approve it in Settings › Rules.")}`,
        );
      }
    await approve();
  };
}

/**
 * The sidebar card for a parked commit: Approve (once for a whole batch) and
 * Reject. Where this session cannot approve (an embed), Approve opens the
 * commit's sign page on Aomi instead.
 */
export function ParkedReview({ commit }: { commit: CommitView }) {
  const { commitController } = useAomiRuntime();
  const { supportedChains } = useAomiWalletKit();
  const authority = useApprovalAuthority();
  const [forbidden, setForbidden] = useState(false);
  const { busy, error, action, run } = useApprovalStep();
  const id = commit.commit_id;
  const linkOnly = !authority || forbidden;
  const signUrl = useSignUrl(linkOnly ? id : undefined);
  const request = commitController?.review(id);
  const approve = () =>
    commitController!.approve(id, {
      expectedVersion: commit.version,
      expectedReviewDigest: commit.review?.digest ?? "",
    });
  const onApproveError = (caught: unknown) => {
    if (caught instanceof CommitApprovalForbiddenError) {
      setForbidden(true);
      return true;
    }
    if (caught instanceof CommitStaleError)
      void commitController?.refresh(id).catch(() => undefined);
  };
  const allow = useAllow(commit, approve);
  if (!commitController || !request) return null;
  return (
    <TransactionReview
      review={{
        id,
        revision: commit.review?.revision ?? commit.version,
        request,
        details: commit.display?.details,
      }}
      supportedChains={supportedChains}
      approving={busy}
      approveLabel={linkOnly ? "Approve on Aomi" : approveLabel(commit)}
      approveHref={linkOnly ? signUrl : undefined}
      approveDisabled={linkOnly}
      notices={accountChangeNotices(commit)}
      status={error}
      statusIsError={Boolean(error)}
      statusAction={action}
      rules={commit.rules}
      onAllow={
        allow && !linkOnly ? () => void run(allow, onApproveError) : undefined
      }
      allowing={busy}
      onApprove={() => void run(approve, onApproveError)}
      onReject={() => void run(() => commitController.reject(id))}
    />
  );
}

/**
 * A scheduled run of this chat parked a commit on its own hidden thread.
 * Review opens its sign page: in place on Aomi, in a new tab from an embed.
 */
export function ScheduledApproval({ refs }: { refs: readonly string[] }) {
  const authority = useApprovalAuthority();
  const ref = refs[0]!;
  const href = useSignHref(ref);
  return (
    <p
      role="status"
      className="border-aomi-border bg-aomi-raised rounded-card type-meta mt-3 flex items-center justify-between gap-3 border p-3"
    >
      <span className="text-aomi-muted">
        A scheduled run is waiting for your approval
      </span>
      {href ? (
        <a
          href={href}
          {...(authority ? {} : { target: "_blank", rel: "noreferrer" })}
          className="text-aomi-fg font-medium hover:underline"
        >
          Review
        </a>
      ) : null}
    </p>
  );
}

/**
 * The sign page for a parked commit: no wallet to connect, only Approve
 * (Aomi then signs with the agent wallet) or Reject. While Aomi signs after
 * the approval (`signing`), Approve keeps spinning in place.
 */
export function CommitApprovePanel({
  handle,
  signing = false,
  pendingLabel,
}: {
  handle: CommitHandle;
  signing?: boolean;
  pendingLabel?: string;
}) {
  const { supportedChains } = useAomiWalletKit();
  const { busy, error, action, run } = useApprovalStep();
  const view = handle.view;
  const review = handle.review;
  const allow = useAllow(view, () => handle.approve(view));
  if (!view.can_approve && !signing)
    return (
      <p role="status" className="type-meta text-aomi-muted mt-3">
        Sign in on Aomi to approve.
      </p>
    );
  if (!review)
    return (
      <p role="status" className="type-meta text-aomi-muted mt-3">
        This request has no review to show yet.
      </p>
    );
  const retrying =
    signing && view.state === "needs_signature" && !!view.failure_code;
  const retryNote = view.failure_code?.startsWith("commit_paymaster_")
    ? "Gas sponsorship is unavailable. Aomi will retry this approved request."
    : "Hosted signing is unavailable. Aomi will retry this approved request.";
  const refresh = (caught: unknown) => {
    if (
      caught instanceof CommitStaleError ||
      caught instanceof CommitExpiredError
    )
      void handle.refresh().catch(() => undefined);
  };
  return (
    <TransactionReview
      review={{
        id: view.commit_id,
        revision: view.review?.revision ?? view.version,
        request: review,
        details: view.display?.details,
      }}
      supportedChains={supportedChains}
      approving={busy || signing}
      pendingLabel={retrying ? "Retrying…" : pendingLabel}
      approveLabel={approveLabel(view)}
      note={retrying ? retryNote : undefined}
      notices={accountChangeNotices(view)}
      status={error}
      statusIsError={Boolean(error)}
      statusAction={action}
      rules={view.rules}
      onAllow={allow ? () => void run(allow, refresh) : undefined}
      allowing={busy}
      onApprove={() => void run(() => handle.approve(view), refresh)}
      onReject={() => void run(() => handle.reject(), refresh)}
    />
  );
}
