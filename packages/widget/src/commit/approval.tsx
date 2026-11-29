"use client";

/**
 * Approving a parked agent-wallet commit (`awaiting_approval`). Loaded lazily:
 * the sidebar card, the sign page and the scheduled-run strip only need it
 * once something is waiting.
 */
import { useEffect, useState } from "react";
import { useAomiRuntime } from "@aomi-labs/react";
import {
  AomiApiError,
  CommitApprovalForbiddenError,
  CommitExpiredError,
  CommitStaleError,
  isMessageCommit,
  type AomiPolicyChangeRequest,
  type CommitHandle,
  type CommitView,
} from "@aomi-labs/client";
import { requestSettingsOpen } from "@/account/settings-events";
import { useShellAomi } from "@/account/transport";
import { useAomiWalletKit } from "@/wallet/context";
import { TransactionReview } from "@/sidebar/activity/transaction-review";
import { useApprovalAuthority } from "./approval-authority";

const APPROVAL_NOTE = "Aomi signs with your agent wallet after you approve.";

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

function approveLabel(commit: CommitView): string {
  if (isMessageCommit(commit)) return "Approve message";
  const legs = commit.batch?.ordered_commit_ids.length ?? 1;
  return legs > 1 ? `Approve ${legs} transactions` : "Approve transaction";
}

/** Why the agent wallet may not sign; Settings changes it. */
const REFUSALS: Record<string, string> = {
  commit_wallet_paused: "This wallet is paused. Nothing was signed.",
  commit_wallet_archived: "This wallet is archived. Nothing was signed.",
  commit_wallet_no_access:
    "This connection can't use this wallet. Nothing was signed.",
};

/** A wallet policy refused the commit; `details.rule.message` says which and why. */
const isPolicyRefusal = (error: unknown): error is AomiApiError =>
  error instanceof AomiApiError && error.code.startsWith("commit_rule_");

function policyMessage(error: AomiApiError): string {
  const rule = (error.details as { rule?: { message?: unknown } } | undefined)
    ?.rule;
  return typeof rule?.message === "string" && rule.message
    ? rule.message
    : "A wallet policy refused this. Nothing was signed.";
}

/** The change a policy refusal says would let this exact trade through. */
type PolicyAllow = { walletId: string; change: AomiPolicyChangeRequest };

function policyAllow(error: unknown): PolicyAllow | undefined {
  if (!isPolicyRefusal(error)) return undefined;
  const details = error.details as
    | { agent_wallet_id?: unknown; rule?: { allow?: AomiPolicyChangeRequest } }
    | undefined;
  const walletId = details?.agent_wallet_id;
  const change = details?.rule?.allow;
  return typeof walletId === "string" && change?.rules
    ? { walletId, change }
    : undefined;
}

function approvalError(error: unknown): string {
  if (error instanceof CommitStaleError)
    return "This request changed. Review it again.";
  if (error instanceof CommitExpiredError)
    return "Expired · nothing was signed";
  if (isPolicyRefusal(error)) return policyMessage(error);
  if (error instanceof AomiApiError)
    return REFUSALS[error.code] ?? "Couldn't approve right now. Try again.";
  return error instanceof Error ? error.message : "The request failed";
}

/** Runs one approve or reject at a time and keeps its error line. */
function useApprovalStep() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // A policy refused it: approving again cannot work until the policies change.
  const [refusedByPolicy, setRefusedByPolicy] = useState(false);
  const [allow, setAllow] = useState<PolicyAllow>();
  const run = async (
    step: () => Promise<unknown>,
    onError?: (caught: unknown) => boolean | void,
  ) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await step();
    } catch (caught) {
      if (onError?.(caught)) return;
      setError(approvalError(caught));
      setRefusedByPolicy(isPolicyRefusal(caught));
      setAllow(policyAllow(caught));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, refusedByPolicy, allow, run };
}

/** The commit's sign page URL, fetched while `enabled`. */
function useSignUrl(ref: string, enabled: boolean) {
  const { commitController } = useAomiRuntime();
  const [signUrl, setSignUrl] = useState<string>();
  useEffect(() => {
    if (!enabled || !commitController) return;
    let live = true;
    commitController
      .refView(ref)
      .then((view) => live && setSignUrl(view.sign_url))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [commitController, enabled, ref]);
  return signUrl;
}

/**
 * The sidebar card for a parked commit: Approve (once for a whole batch) and
 * Reject. Where this session cannot approve (an embed), Approve opens the
 * commit's sign page on Aomi instead.
 */
export function ParkedReview({ commit }: { commit: CommitView }) {
  const { commitController } = useAomiRuntime();
  const { supportedChains } = useAomiWalletKit();
  const aomi = useShellAomi();
  const authority = useApprovalAuthority();
  const [forbidden, setForbidden] = useState(false);
  const { busy, error, refusedByPolicy, allow, run } = useApprovalStep();
  const id = commit.commit_id;
  const linkOnly = !authority || forbidden;
  const signUrl = useSignUrl(id, linkOnly);
  const request = commitController?.review(id);
  if (!commitController || !request) return null;
  return (
    <TransactionReview
      review={{
        id,
        revision: commit.review?.revision ?? commit.version,
        request,
      }}
      supportedChains={supportedChains}
      approving={busy}
      approveLabel={linkOnly ? "Approve on Aomi" : approveLabel(commit)}
      approveHref={linkOnly ? signUrl : undefined}
      approveDisabled={linkOnly}
      approveHidden={refusedByPolicy}
      note={refusedByPolicy ? undefined : APPROVAL_NOTE}
      notices={accountChangeNotices(commit)}
      status={error}
      statusIsError={Boolean(error)}
      statusAction={
        allow
          ? {
              // Files the change for the owner to approve in Settings.
              label: "Allow this",
              onClick: () =>
                void run(async () => {
                  await aomi.account.policy.change(
                    allow.walletId,
                    allow.change,
                  );
                  requestSettingsOpen("account");
                }),
            }
          : refusedByPolicy
            ? {
                label: "Open wallet settings",
                onClick: () => requestSettingsOpen("account"),
              }
            : undefined
      }
      onApprove={() =>
        void run(
          () =>
            commitController.approve(id, {
              expectedVersion: commit.version,
              expectedReviewDigest: commit.review?.digest ?? "",
            }),
          (caught) => {
            if (caught instanceof CommitApprovalForbiddenError) {
              setForbidden(true);
              return true;
            }
            if (caught instanceof CommitStaleError)
              void commitController.refresh(id).catch(() => undefined);
          },
        )
      }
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
  const signUrl = useSignUrl(ref, !authority);
  const href = authority ? `/sign/${encodeURIComponent(ref)}` : signUrl;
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
  const { busy, error, refusedByPolicy, run } = useApprovalStep();
  const view = handle.view;
  const review = handle.review;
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
      }}
      supportedChains={supportedChains}
      approving={busy || signing}
      pendingLabel={retrying ? "Retrying…" : pendingLabel}
      approveLabel={approveLabel(view)}
      approveHidden={refusedByPolicy}
      note={refusedByPolicy ? undefined : retrying ? retryNote : APPROVAL_NOTE}
      notices={accountChangeNotices(view)}
      status={error}
      statusIsError={Boolean(error)}
      onApprove={() => void run(() => handle.approve(view), refresh)}
      onReject={() => void run(() => handle.reject(), refresh)}
    />
  );
}
