"use client";

/**
 * Approving a parked agent-wallet commit (`awaiting_approval`). Loaded lazily:
 * the sidebar card, the sign page and the scheduled-run strip only need it
 * once something is waiting.
 */
import { useEffect, useReducer, useState } from "react";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
import {
  AomiApiError,
  CommitApprovalForbiddenError,
  CommitExpiredError,
  CommitStaleError,
  isMessageCommit,
  signingTrouble,
  type AomiAgentWallet,
  type CommitHandle,
  type CommitReview,
  type CommitView,
  type SigningTrouble,
} from "@aomi-labs/client";
import { agentWalletsQuery } from "@/account/account-queries";
import { approveOwnChange } from "@/account/rules/rule-change-card";
import { rulesErrorCode, rulesFailure } from "@/account/rules/rules-format";
import { useShellAomi } from "@/account/transport";
import { useAomiWalletKit } from "@/wallet/context";
import { TransactionReview } from "@/sidebar/activity/transaction-review";
import { TroubleRow, type Trouble } from "@/sidebar/activity/check-line";
import { ClockIcon, KeyIcon, WarningCircleIcon } from "@/icons/ui-icons";
import { useApprovalAuthority } from "./approval-authority";
import { useGas } from "./gas";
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

/** Runs one approve or reject at a time and keeps its error line. */
export function useApprovalStep() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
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
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/** The agent wallet that signs `commit`, which names only its address. */
function useSignerWallet(commit: CommitView): AomiAgentWallet | undefined {
  const agents = useDisplayQuery(agentWalletsQuery(useShellAomi()));
  const signer = commit.signer.toLowerCase();
  return agents.data?.wallets.find((entry) =>
    entry.addresses.some(({ address }) => address.toLowerCase() === signer),
  );
}

/**
 * Saves the rule that lets `commit` go, for the agent wallet that signs it,
 * then runs `approve`. Only where that rule answers everything asked. One that
 * can't be saved says why and leaves the card open. Once the rules moved, the
 * review's own rule is no longer the one to save, so only `approve` is left.
 */
function useAllow(
  commit: CommitView,
  wallet: AomiAgentWallet | undefined,
  approve: () => Promise<unknown>,
) {
  const aomi = useShellAomi();
  const [moved, setMoved] = useState(false);
  const { asks = [], limits = [] } = commit.rules ?? {};
  const allow = asks.length === 1 ? asks[0]!.allow : undefined;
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
      if (rulesErrorCode(caught) === "rules_changed") {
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
  const { busy, error, run } = useApprovalStep();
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
  const wallet = useSignerWallet(commit);
  const allow = useAllow(commit, wallet, approve);
  const gas = useGas(commit, request, wallet);
  if (!commitController || !request) return null;
  return (
    <>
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
        rules={commit.rules}
        onAllow={
          allow && !linkOnly ? () => void run(allow, onApproveError) : undefined
        }
        trouble={gas.trouble}
        connect={gas.add}
        onApprove={() => void run(approve, onApproveError)}
        onReject={() => void run(() => commitController.reject(id))}
      />
      {gas.sheet}
    </>
  );
}

/** Why an approved commit will not go out, in words the owner can act on. */
function stopped(
  trouble: SigningTrouble,
  wallet: string,
): Omit<Trouble, "detail"> | undefined {
  if (trouble === "no_key")
    return {
      icon: KeyIcon,
      tone: "danger",
      title: `${wallet}’s key is missing`,
    };
  if (trouble === "unsignable")
    return {
      icon: WarningCircleIcon,
      tone: "danger",
      title: `Aomi can’t sign with ${wallet} right now`,
    };
  return undefined;
}

/**
 * An approved commit that came to nothing: what it would have changed, why it
 * was not sent, and what fixes that. Dismiss drops one still being tried.
 */
export function StoppedReview({
  commit,
  request,
  trouble: reason,
  partly = false,
  onReject,
  onDismiss,
}: {
  commit: CommitView;
  request: CommitReview;
  trouble: Exclude<SigningTrouble, "slow">;
  /** An earlier step of its batch went out. */
  partly?: boolean;
  onReject: () => Promise<unknown>;
  onDismiss?: () => void;
}) {
  const { supportedChains } = useAomiWalletKit();
  const wallet = useSignerWallet(commit);
  const { busy, error, run } = useApprovalStep();
  const gas = useGas(commit, request, wallet);
  const trouble = stopped(reason, wallet?.name ?? "This wallet") ?? gas.ended;
  const held =
    request.type === "sign"
      ? undefined
      : request.simulation.balanceChanges.find(
          ({ direction, asset }) => direction === "out" && asset !== "native",
        )?.symbol;
  const unsent = partly
    ? "The rest was not sent."
    : held
      ? `Nothing was sent. Your ${held} is still in the wallet.`
      : "Nothing was sent.";
  return (
    <>
      <TransactionReview
        review={{
          id: commit.commit_id,
          revision: commit.review?.revision ?? commit.version,
          request,
          details: commit.display?.details,
        }}
        supportedChains={supportedChains}
        // It ended: neither its quote nor its check decides anything now.
        recoveringExistingAttempt
        rules={commit.rules && { ...commit.rules, asks: [] }}
        trouble={{
          ...trouble,
          detail:
            reason === "no_key" ? `${unsent} Use another wallet.` : unsent,
        }}
        connect={reason === "no_gas" ? gas.add : undefined}
        status={error}
        statusIsError={Boolean(error)}
        approving={busy}
        onApprove={() => undefined}
        onReject={() => undefined}
        onDismiss={() =>
          void run(async () => {
            if (commit.state === "needs_signature") await onReject();
            onDismiss?.();
          })
        }
      />
      {gas.sheet}
    </>
  );
}

/** Signing after an approval takes long: say so, and that it goes on. Shows
 * nothing until then. */
export function SlowSigning({ commit }: { commit: CommitView }) {
  const [, tick] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const timer = window.setInterval(tick, 5_000);
    return () => window.clearInterval(timer);
  }, []);
  return signingTrouble(commit) === "slow" ? (
    <div className="type-meta mt-3">
      <TroubleRow
        icon={ClockIcon}
        tone="warning"
        title="Signing is slower than usual"
        detail="Aomi keeps trying."
      />
    </div>
  ) : null;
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
  const { busy, error, run } = useApprovalStep();
  const view = handle.view;
  const review = handle.review;
  const wallet = useSignerWallet(view);
  const allow = useAllow(view, wallet, () => handle.approve(view));
  const gas = useGas(view, review, wallet);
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
  const trouble = signingTrouble(view);
  if (trouble && trouble !== "slow")
    return (
      <StoppedReview
        commit={view}
        request={review}
        trouble={trouble}
        onReject={() => handle.reject()}
      />
    );
  const refresh = (caught: unknown) => {
    if (
      caught instanceof CommitStaleError ||
      caught instanceof CommitExpiredError
    )
      void handle.refresh().catch(() => undefined);
  };
  return (
    <>
      <TransactionReview
        review={{
          id: view.commit_id,
          revision: view.review?.revision ?? view.version,
          request: review,
          details: view.display?.details,
        }}
        supportedChains={supportedChains}
        approving={busy || signing}
        pendingLabel={pendingLabel}
        approveLabel={approveLabel(view)}
        notices={accountChangeNotices(view)}
        status={error}
        statusIsError={Boolean(error)}
        rules={view.rules}
        onAllow={allow ? () => void run(allow, refresh) : undefined}
        trouble={gas.trouble}
        connect={gas.add}
        onApprove={() => void run(() => handle.approve(view), refresh)}
        onReject={() => void run(() => handle.reject(), refresh)}
      />
      <SlowSigning commit={view} />
      {gas.sheet}
    </>
  );
}
