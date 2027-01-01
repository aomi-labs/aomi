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
  commitReason,
  commitRefusal,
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
import { RaiseLimitSheet } from "@/account/rules/rule-sheet";
import { useShellAomi } from "@/account/transport";
import { useAomiWalletKit } from "@/wallet/context";
import { TransactionReview } from "@/sidebar/activity/transaction-review";
import { raiseOf } from "@/sidebar/activity/rules-check";
import { TroubleRow, type Trouble } from "@/sidebar/activity/check-line";
import { ClockIcon, KeyIcon, WarningCircleIcon } from "@/icons/ui-icons";
import { STATES } from "@/ui/aomi/states";
import { useApprovalAuthority } from "./approval-authority";
import { useGas } from "./gas";
import { useSignHref, useSignUrl } from "./sign-href";
import { ownerLeg, useOwnerSign, whatMoved } from "./use-owner-sign";

function approvalError(error: unknown): string {
  if (error instanceof CommitStaleError)
    return "This request changed. Review it again.";
  if (error instanceof CommitExpiredError)
    return "Expired · nothing was signed";
  if (error instanceof AomiApiError) {
    const why = commitReason(error.code);
    return (
      commitRefusal(error.code) ??
      (why
        ? `${why} Nothing was signed.`
        : "Couldn’t sign right now. Try again.")
    );
  }
  return error instanceof Error ? error.message : "The request failed";
}

/** Runs one approve or reject at a time and keeps its error line. */
export function useApprovalStep() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (
    step: () => Promise<unknown>,
    /** True when it is dealt with, or its own words for it. */
    onError?: (
      caught: unknown,
    ) => boolean | string | void | Promise<boolean | string | void>,
  ) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await step();
    } catch (caught) {
      const said = await onError?.(caught);
      if (said === true) return;
      setError(said || approvalError(caught));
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
 * Over one Aomi limit, `commit` can be signed once, or the limit raised. That
 * opens the limit's own form with the amount it needs; the trade waits, and
 * `refresh` reads how the new rules judge it.
 */
function useRaise(
  commit: CommitView,
  wallet: AomiAgentWallet | undefined,
  refresh: () => Promise<unknown>,
) {
  const [open, setOpen] = useState(false);
  const raise = raiseOf(commit.rules);
  if (!raise || !wallet || commit.state !== "awaiting_approval")
    return { open: undefined, sheet: null };
  return {
    open: () => setOpen(true),
    sheet: open ? (
      <RaiseLimitSheet
        walletId={wallet.id}
        raise={raise}
        onClose={() => setOpen(false)}
        onSaved={() => {
          setOpen(false);
          void refresh().catch(() => undefined);
        }}
      />
    ) : null,
  };
}

/** The most the network may take, or `null` while that waits to be measured.
 * Only an EVM wallet's trade has one; a message costs nothing. */
const shownMaxFee = (commit: CommitView) =>
  commit.max_network_fee ??
  (commit.state === "awaiting_approval" &&
  commit.chain_family === "evm" &&
  !isMessageCommit(commit)
    ? null
    : undefined);

/** Nothing in the rules stops it: only Ask makes it wait for a tap. */
const askedByChoice = ({ rules, state }: CommitView) =>
  state === "awaiting_approval" && rules?.verdict === "go";

/** Only the owner can let it go, and Aomi has nothing for them to sign: a tap
 * is never enough then. */
const needsOwner = (
  { rules, state }: CommitView,
  owner: ReturnType<typeof useOwnerSign>,
) => state === "awaiting_approval" && rules?.verdict === "owner" && !owner;

/**
 * The sidebar card for a parked commit: Sign (once for a whole batch) and
 * Reject. Where this session cannot sign (an embed), it opens the commit's
 * sign page on Aomi instead.
 */
export function ParkedReview({ commit }: { commit: CommitView }) {
  const { commitController, commits = [] } = useAomiRuntime();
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
  const onApproveError = async (caught: unknown) => {
    if (caught instanceof CommitApprovalForbiddenError) {
      setForbidden(true);
      return true;
    }
    if (caught instanceof CommitStaleError)
      return whatMoved(
        commit,
        await commitController?.refresh(id).catch(() => undefined),
      );
  };
  const wallet = useSignerWallet(commit);
  const raise = useRaise(commit, wallet, async () =>
    commitController?.refresh(id),
  );
  const gas = useGas(commit, request, wallet);
  const ids = commit.batch?.ordered_commit_ids ?? [id];
  const batch = ids.flatMap(
    (one) => commits.find(({ commit_id }) => commit_id === one) ?? [],
  );
  const leg = ownerLeg({ batch: batch.length ? batch : [commit] });
  const owner = useOwnerSign(linkOnly ? undefined : commit, async () => {
    // One signature moves all of an EVM batch.
    const views = await Promise.all(
      ids.map((one) => commitController?.refresh(one)),
    );
    return views[ids.indexOf(id)];
  });
  if (!commitController || !request) return null;
  return (
    <>
      <TransactionReview
        review={{
          id,
          revision: commit.review?.revision ?? commit.version,
          request,
          details: commit.display?.details,
          chips: commit.display?.chips,
        }}
        supportedChains={supportedChains}
        approving={busy || owner?.signing || (owner && leg.waits)}
        pendingLabel={owner && leg.waits ? STATES.confirming.label : undefined}
        approveLabel={
          linkOnly ? "Sign on Aomi" : owner && (owner.label ?? leg.label)
        }
        approveHref={linkOnly ? signUrl : undefined}
        approveDisabled={
          linkOnly || needsOwner(commit, owner) || Boolean(owner?.note)
        }
        signWith={owner?.brand}
        note={owner?.note}
        status={owner?.error ?? error ?? owner?.status}
        statusIsError={Boolean(owner?.error ?? error)}
        rules={commit.rules}
        asked={askedByChoice(commit)}
        maxFee={shownMaxFee(commit)}
        agent={wallet?.name}
        onRaise={linkOnly ? undefined : raise.open}
        trouble={gas.trouble}
        connect={gas.add ?? owner?.switchTo}
        onApprove={() =>
          void (owner ? owner.sign() : run(approve, onApproveError))
        }
        onReject={() => void run(() => commitController.reject(id))}
      />
      {gas.sheet}
      {raise.sheet}
    </>
  );
}

/** Why an approved commit will not go out, in words the owner can act on. */
function stopped(
  trouble: SigningTrouble,
  wallet: string,
  code?: string | null,
): Omit<Trouble, "detail"> | undefined {
  if (trouble === "refused")
    return {
      icon: WarningCircleIcon,
      tone: "danger",
      title: commitReason(code)!,
    };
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
 * An approved commit that came to nothing: why it was not sent, and what fixes
 * that. What it would have changed is not shown: nothing did. Dismiss drops one still being tried.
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
  trouble: Exclude<SigningTrouble, "slow" | "retrying">;
  /** An earlier step of its batch went out. */
  partly?: boolean;
  onReject: () => Promise<unknown>;
  onDismiss?: () => void;
}) {
  const { supportedChains } = useAomiWalletKit();
  const wallet = useSignerWallet(commit);
  const { busy, error, run } = useApprovalStep();
  const gas = useGas(commit, request, wallet);
  const trouble =
    stopped(reason, wallet?.name ?? "This wallet", commit.failure_code) ??
    gas.ended;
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
          chips: commit.display?.chips,
        }}
        supportedChains={supportedChains}
        // It ended: neither its quote nor its check decides anything now.
        recoveringExistingAttempt
        unsent
        rules={commit.rules}
        maxFee={commit.max_network_fee}
        agent={wallet?.name}
        trouble={{
          ...trouble,
          detail:
            reason === "no_key" ? `${unsent} Use another wallet.` : unsent,
        }}
        connect={
          reason === "no_gas" || reason === "no_sol" ? gas.add : undefined
        }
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

/** Aomi was refused and tries again by itself, or its signing takes long: say
 * so. Shows nothing until then. */
export function SlowSigning({ commit }: { commit: CommitView }) {
  const [, tick] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const timer = window.setInterval(tick, 5_000);
    return () => window.clearInterval(timer);
  }, []);
  const trouble = signingTrouble(commit);
  if (trouble !== "slow" && trouble !== "retrying") return null;
  const why = commitReason(commit.failure_code);
  return (
    <div role="status" className="type-meta mt-3">
      <TroubleRow
        icon={ClockIcon}
        tone="warning"
        title={
          trouble === "slow"
            ? "Signing is slower than usual"
            : (why ?? "It did not go out yet.")
        }
        detail={
          trouble === "slow" ? "Aomi keeps trying." : "Nothing was sent yet."
        }
      />
    </div>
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
        A scheduled run is waiting for your signature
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
 * The sign page for a parked commit: no wallet to connect, only Sign
 * (Aomi signs with the agent wallet) or Reject. While Aomi signs (`signing`),
 * the button keeps spinning in place.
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
  const raise = useRaise(view, wallet, () => handle.refresh());
  const gas = useGas(view, review, wallet);
  const leg = ownerLeg(handle);
  const owner = useOwnerSign(leg.commit, async () => {
    await handle.refresh();
    return handle.batch.find(
      ({ commit_id }) => commit_id === leg.commit?.commit_id,
    );
  });
  // Nobody approves what only the owner's wallet can sign.
  if (!view.can_approve && !leg.commit && !signing)
    return (
      <p role="status" className="type-meta text-aomi-muted mt-3">
        Sign in on Aomi to sign this.
      </p>
    );
  if (!review)
    return (
      <p role="status" className="type-meta text-aomi-muted mt-3">
        This request has no review to show yet.
      </p>
    );
  const trouble = signingTrouble(view);
  if (trouble && trouble !== "slow" && trouble !== "retrying")
    return (
      <StoppedReview
        commit={view}
        request={review}
        trouble={trouble}
        onReject={() => handle.reject()}
      />
    );
  const refresh = async (caught: unknown) => {
    if (
      !(caught instanceof CommitStaleError) &&
      !(caught instanceof CommitExpiredError)
    )
      return undefined;
    await handle.refresh().catch(() => undefined);
    return caught instanceof CommitStaleError
      ? whatMoved(view, handle.view)
      : undefined;
  };
  return (
    <>
      <TransactionReview
        review={{
          id: view.commit_id,
          revision: view.review?.revision ?? view.version,
          request: review,
          details: view.display?.details,
          chips: view.display?.chips,
        }}
        supportedChains={supportedChains}
        approving={busy || signing || owner?.signing || leg.waits}
        approveLabel={owner && (owner.label ?? leg.label)}
        approveDisabled={needsOwner(view, owner) || Boolean(owner?.note)}
        pendingLabel={
          leg.waits
            ? STATES.confirming.label
            : trouble === "retrying"
              ? STATES.retrying.label
              : pendingLabel
        }
        signWith={owner?.brand}
        note={owner?.note}
        status={owner?.error ?? error ?? owner?.status}
        statusIsError={Boolean(owner?.error ?? error)}
        rules={view.rules}
        asked={askedByChoice(view)}
        maxFee={shownMaxFee(view)}
        agent={wallet?.name}
        onRaise={raise.open}
        trouble={gas.trouble}
        connect={gas.add ?? owner?.switchTo}
        onApprove={() =>
          void (owner ? owner.sign() : run(() => handle.approve(view), refresh))
        }
        onReject={() => void run(() => handle.reject(), refresh)}
      />
      <SlowSigning commit={view} />
      {gas.sheet}
      {raise.sheet}
    </>
  );
}
