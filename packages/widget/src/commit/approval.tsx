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
import { approveOwnChange } from "@/account/rules/rule-change-card";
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
import { shortAddress } from "@/lib/format";

/**
 * The operation also points the agent wallet's own account at new code
 * (EIP-7702). The wallet runs that contract from then on, so say so first.
 */
export function accountChangeNotices(commit: CommitView): string[] {
  const change = commit.account_change;
  if (!change) return [];
  return [
    change.from
      ? `This also changes your agent wallet's account code (EIP-7702) from ${shortAddress(change.from)} to ${shortAddress(change.delegate)}. The wallet runs the new contract from now on.`
      : `This also turns your agent wallet into a smart account (EIP-7702) running ${shortAddress(change.delegate)}. The wallet runs that contract from now on.`,
  ];
}

/** The approve button's words where they are not the plain `Send transaction`. */
export function approveLabel(commit: CommitView): string | undefined {
  // Over a rule: approving lets this one through and changes no rule.
  if (commit.rules?.asks.length) return "Approve once";
  return isMessageCommit(commit) ? "Approve message" : undefined;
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
 * Saves the rule that lets `commit` go, for the agent wallet that signs it,
 * then runs `approve`. Only where that rule answers everything asked. One that
 * can't be saved says why and leaves the card open. Once the rules moved, the
 * review's own rule is no longer the one to save, so only `approve` is left.
 */
function useAllow(commit: CommitView, approve: () => Promise<unknown>) {
  const aomi = useShellAomi();
  const agents = useDisplayQuery(agentWalletsQuery(aomi));
  const [moved, setMoved] = useState(false);
  const { asks = [], limits = [] } = commit.rules ?? {};
  const allow = asks.length === 1 ? asks[0]!.allow : undefined;
  // A commit names its signer, not its agent wallet.
  const signer = commit.signer.toLowerCase();
  const wallet = agents.data?.wallets.find((entry) =>
    entry.addresses.some(({ address }) => address.toLowerCase() === signer),
  );
  if (!allow || !wallet || moved || commit.state !== "awaiting_approval")
    return undefined;
  return async () => {
    try {
      const { status, rules } = await aomi.account.rules.allow(
        wallet.id,
        allow,
        limits,
      );
      if (status === "waiting" && rules.pending)
        await approveOwnChange(aomi, rules.pending);
    } catch (caught) {
      const code = rulesErrorCode(caught);
      if (code === "login_stale") throw caught;
      if (code === "rules_changed") {
        setMoved(true);
        throw new Error(
          "Your rules changed since this was checked. Nothing was saved.",
        );
      }
      throw new Error(
        rulesFailure(caught, "Couldn't save the rule. Try again."),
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
