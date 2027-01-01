"use client";

import {
  lazy,
  Suspense,
  useEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { PaperPlaneTiltIcon, WalletIcon } from "@/icons/ui-icons";
import {
  CommitStaleError,
  isAomiError,
  isMessageCommit,
  isTerminalCommit,
  isWalletAttemptUnanswered,
  normalizeSolanaCluster,
  commitReason,
  isAomiSigning,
  projectCommitLifecycle,
  verifiedMessageAction,
  type AomiAccountConnection,
  type CommitHandle,
  type CommitRefView,
  type ThreadOrigin,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { AomiButton, aomiButton } from "@/ui/aomi/button";
import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { SwitchTo } from "@/sidebar/activity/signer-switch";
import { useAomiWalletKit } from "@/wallet/context";
import { walletKey } from "@/wallet/wallet-utils";
import { useCommitCapabilities } from "@/wallet/use-action-capabilities";
import { useExpiry } from "./use-expiry";
import { useShellAomi } from "@/account/transport";
import { connectionsQuery } from "@/account/account-queries";
import {
  olderReviewLink,
  TransactionReview,
} from "@/sidebar/activity/transaction-review";
import {
  commitSent,
  olderReviewRef,
  refusedSigned,
  reviewErrorTitle,
  SaidNetwork,
} from "@/sidebar/activity/presentation";
import { StatusPill } from "@/ui/aomi/status-pill";
import { CommitTransactions, commitTransactions } from "./commit-transactions";
import {
  networkFee,
  noTokensMoved,
  reverted,
  Settlement,
  walletAsked,
} from "./settlement";
import { sharedNetwork, signingState } from "@/sidebar/activity/transactions";
import { SectionHeader } from "@/ui/aomi/section-header";
import { ago, plural } from "@/lib/format";
import { STATES } from "@/ui/aomi/states";

const CommitApprovePanel = lazy(() =>
  import("./approval").then((module) => ({
    default: module.CommitApprovePanel,
  })),
);

const ORIGIN_LABELS: Record<ThreadOrigin, string> = {
  portal: "Portal",
  widget: "Widget",
  cli: "CLI",
  sdk: "SDK",
  mcp: "MCP",
  api: "API",
  telegram: "Telegram",
  cron: "Schedule",
};

/** The connection that asked, from the commit's `notify` (else `initiator`) key. */
function sourceOf(
  view: CommitRefView,
  connections: readonly AomiAccountConnection[] | undefined,
) {
  const key = view.notify || view.initiator;
  return connections?.find(
    (row) => key === row.key || key.startsWith(`${row.key}:`),
  );
}

/** A condition's expired request gets its new price on the run's own page. */
function RenewRequest({ run, fallback }: { run: string; fallback: ReactNode }) {
  const { workflows } = useShellAomi();
  const { data } = useDisplayQuery({
    resource: "scheduled",
    parameters: ["run", run],
    staleTime: 0,
    fetcher: (signal) => workflows.runs.get(run, { signal }),
  });
  if (!data?.request?.can_renew || data.request.check_wallet) return fallback;
  return (
    <a
      href={`/workflows/runs/${encodeURIComponent(run)}`}
      data-variant="primary"
      className={`${aomiButton({ variant: "primary", size: "lg" })} w-full`}
    >
      Get a new price
    </a>
  );
}

export type CommitSignPanelProps = {
  /** The commit, opened with `aomi.commits.get(ref)`. */
  handle: CommitHandle;
  /** The header's close button. */
  onClose: () => void;
};

/**
 * The sign page's sheet for one commit: the review, then a tick, an expiry
 * or a refusal. Asks for exactly the commit's signer, then signs through the
 * handle; an agent-wallet commit only needs its owner's yes.
 */
export function CommitSignPanel({
  handle,
  onClose,
  embedded,
  checkWallet = false,
  expired = false,
  syncing = false,
}: CommitSignPanelProps & {
  embedded?: boolean;
  /** Its time is over: only what the wallet did still counts. */
  expired?: boolean;
  checkWallet?: boolean;
  syncing?: boolean;
}) {
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useEffect(() => handle.subscribe(rerender), [handle]);
  const wallet = useAomiWalletKit();
  const capabilities = useCommitCapabilities();
  const aomi = useShellAomi();
  const connections = useDisplayQuery(connectionsQuery(aomi));
  // A sequential batch moves on to its next member, signed against that
  // member's own review and version.
  const leg = handle.next;
  const view = leg.view;
  // A message is signed, never sent: no transaction or explorer link.
  const message = isMessageCommit(view);
  const parkedOrSigning = view.signing_mode === "auto";
  const [pending, setPending] = useState<"reject" | "proceed">();
  const busy = pending !== undefined;
  const [error, setError] = useState<string>();
  const [olderRef, setOlderRef] = useState<string>();
  const review = leg.review;
  // Commit Service's state only: the browser wallet's receipt (`leg.onChain`)
  // is left out, so the page never says "confirmed" before Commit Service.
  const lifecycle = projectCommitLifecycle(
    view,
    leg.submissionPhase,
    leg.recoveryRecord,
  );
  const expiry = useExpiry(
    !embedded && view.state === "awaiting_approval"
      ? view.approval?.expires_at
      : undefined,
  );
  const family = view.chain_family === "evm" ? "evm" : "svm";
  const signer = walletKey(family, view.signer);
  const identityAddress =
    family === "evm" ? wallet.identity.address : wallet.identity.svmAddress;
  const connected =
    !!identityAddress && walletKey(family, identityAddress) === signer;
  // A batch (a two-asset withdraw, an ordered cohort) is done only when every
  // member is; until then a finished first member still reads as in flight.
  // The result is the batch's: its first failed member, else its last.
  const settled = handle.settlement;
  const terminal = settled.done;
  const outcome = projectCommitLifecycle(settled.failed ?? settled.last);
  const inFlight =
    !terminal &&
    (view.state === "submitted" ||
      isTerminalCommit(view) ||
      lifecycle.phase === "signing" ||
      lifecycle.phase === "submitted");
  // The leg is out and Commit Service has not confirmed it yet.
  const pendingLabel =
    !terminal && !message && commitSent(view)
      ? STATES.confirming.label
      : undefined;
  // Every member is out (or finished): nothing is left to sign here, so the
  // page drops the review for one "sent" screen. A batch still sending its
  // later members keeps the review, its button saying where it stands.
  const allSent =
    !terminal &&
    !message &&
    !parkedOrSigning &&
    handle.members.every(
      (member) => isTerminalCommit(member.view) || commitSent(member.view),
    );
  const awaitingWallet = Boolean(view.action) && !terminal && !parkedOrSigning;
  const canSign = connected && leg.canSign(capabilities);
  const recovering = checkWallet || walletAsked(leg);
  const checking =
    lifecycle.phase === "checking_submission" ||
    (view.state === "needs_signature" && !view.wallet_attempt && recovering);
  const unavailable =
    !parkedOrSigning &&
    !terminal &&
    view.state === "needs_signature" &&
    !checking &&
    !view.action &&
    !view.review &&
    lifecycle.phase === "unavailable";
  const signerRow = wallet.wallets.find(
    (row) => walletKey(row.family, row.address) === signer,
  );
  const source = sourceOf(view, connections.data?.connections);
  const from = source?.name ?? ORIGIN_LABELS[view.origin] ?? view.origin;

  const run = async (
    step: () => Promise<unknown>,
    action: "reject" | "proceed" = "proceed",
  ) => {
    if (busy || syncing) return false;
    setPending(action);
    setError(undefined);
    setOlderRef(undefined);
    try {
      await step();
      return true;
    } catch (caught) {
      if (caught instanceof CommitStaleError) {
        setError("This request changed. Review it again before signing.");
        await handle.refresh().catch(() => undefined);
      } else {
        setError(reviewErrorTitle(caught));
        setOlderRef(olderReviewRef(caught));
        // This refusal ended the commit.
        if (isAomiError(caught, "commit_restage_needed"))
          await handle.refresh().catch(() => undefined);
      }
      return false;
    } finally {
      setPending(undefined);
    }
  };

  // One click covers the whole batch, as in the sidebar: each later member
  // goes out once the one before it lands, against its own version and the
  // review digest it had at that click. A member whose review is
  // missing or changed stops the batch for another click.
  const [sending, setSending] = useState(false);
  const sent = useRef(new Set<string>());
  const approved = useRef(new Map<string, string | undefined>());
  const step = `${leg.ref}@${view.version}`;
  const sign = (member: CommitHandle) =>
    member.sign(capabilities, {
      expectedVersion: member.view.version,
      expectedReviewDigest: member.view.review?.digest,
    });
  const approve = () => {
    if (checking) {
      void run(() =>
        canSign && view.wallet_attempt ? sign(leg) : handle.refresh(),
      );
      return;
    }
    approved.current = new Map(
      handle.members.map((member) => [member.ref, member.view.review?.digest]),
    );
    send(leg);
  };
  const send = (next: CommitHandle) => {
    sent.current.add(`${next.ref}@${next.view.version}`);
    setSending(true);
    void run(() => sign(next)).then((ok) => {
      if (!ok) setSending(false);
    });
  };
  useEffect(() => {
    if (syncing || checking || !sending || busy || !awaitingWallet || !canSign)
      return;
    if (sent.current.has(step)) return;
    const digest = view.review?.digest;
    if (digest && digest === approved.current.get(leg.ref)) send(leg);
    else setSending(false);
  });
  // A wallet that can't take the next step (switched away) gets its button back.
  const sendingBatch =
    sending && !checking && !terminal && (!awaitingWallet || canSign);

  const remaining = handle.batch.filter(
    (member) => !isTerminalCommit(member) && !commitSent(member),
  ).length;
  const toSign = review ? commitTransactions(handle.view, review) : [];
  const request = (
    <SaidNetwork.Provider value={sharedNetwork(toSign)}>
      <section
        aria-label={
          unavailable
            ? "Wallet request"
            : message
              ? "Signature request"
              : "Transaction request"
        }
        data-commit-ref={leg.ref}
        data-commit-state={view.state}
        className={
          embedded
            ? "flex flex-col"
            : "flex min-h-0 flex-col overflow-y-auto px-5 pb-5"
        }
      >
        {review && !unavailable ? (
          <>
            <SectionHeader
              title={
                checking
                  ? "Wallet status"
                  : (isAomiSigning(view) && view.approval?.state !== "approved"
                      ? signingState([{ commit: view }])
                      : STATES.toSign
                    ).label
              }
              count={toSign.length}
              className="mb-2.5"
            />
            <CommitTransactions handle={handle} review={review} />
          </>
        ) : null}
        {pendingLabel && !review && (
          <p role="status" className="type-meta mt-2">
            {pendingLabel}
          </p>
        )}
        {parkedOrSigning ? (
          <Suspense fallback={null}>
            <CommitApprovePanel handle={handle} signing={inFlight} />
          </Suspense>
        ) : null}
        {!parkedOrSigning && !unavailable && review ? (
          <TransactionReview
            // The batch's review: it stays put while its members go out.
            review={{
              id: handle.ref,
              revision: handle.view.review?.revision ?? handle.view.version,
              request: review,
              details: handle.view.display?.details,
              chips: handle.view.display?.chips,
            }}
            supportedChains={wallet.supportedChains}
            approving={
              busy ||
              sendingBatch ||
              inFlight ||
              ["preparing", "switching_chain", "awaiting_wallet"].includes(
                lifecycle.phase,
              )
            }
            approveDisabled={(!canSign && !checking) || syncing}
            rejectDisabled={
              syncing ||
              (checking &&
                (expired ||
                  !isWalletAttemptUnanswered(view, leg.recoveryRecord)))
            }
            pendingLabel={checking ? "Checking…" : undefined}
            approveLabel={
              checking
                ? "Check status"
                : !message && remaining > 0 && remaining < handle.batch.length
                  ? remaining === 1
                    ? "Sign transaction"
                    : `Sign ${remaining} transactions`
                  : undefined
            }
            connect={
              awaitingWallet && !checking && !connected
                ? {
                    label: signerRow ? (
                      // A wallet the account already has is only switched to.
                      <SwitchTo row={signerRow} />
                    ) : (
                      <>
                        <WalletIcon />
                        Connect wallet
                      </>
                    ),
                    variant: "primary",
                    disabled: busy || (!signerRow && !wallet.canConnect),
                    onClick: () =>
                      void run(async () => {
                        if (signerRow && wallet.activateWallet)
                          await wallet.activateWallet(signerRow.key);
                        else await wallet.connect({ family });
                      }),
                  }
                : undefined
            }
            // As the panel: only outcomes that need attention get a line.
            status={
              error ??
              (checking && lifecycle.phase !== "checking_submission"
                ? "Check your wallet before taking any further action."
                : checking ||
                    lifecycle.phase === "failed" ||
                    lifecycle.phase === "unavailable"
                  ? lifecycle.label
                  : undefined)
            }
            statusIsError={Boolean(error) || lifecycle.phase === "failed"}
            statusAction={olderReviewLink(
              olderRef && `/sign/${encodeURIComponent(olderRef)}`,
            )}
            recoveringExistingAttempt={recovering}
            onApprove={approve}
            rejecting={pending === "reject"}
            onReject={() => void run(() => leg.reject(), "reject")}
          />
        ) : null}
        {unavailable ? (
          <div className="flex flex-col gap-3">
            <p role="status" className="type-meta text-aomi-muted">
              {error ??
                "This request can’t be signed. Reject it and ask for a new review."}
            </p>
            <AomiButton
              variant="danger"
              size="lg"
              disabled={busy || syncing}
              onClick={() => void run(() => leg.reject(), "reject")}
            >
              {pending === "reject" ? "Rejecting…" : "Reject request"}
            </AomiButton>
          </div>
        ) : null}
        {awaitingWallet && !review ? (
          <p role="status" className="type-meta text-aomi-muted mt-3">
            This request has no review to show yet.
          </p>
        ) : null}
      </section>
    </SaidNetwork.Provider>
  );
  if (embedded) {
    if (terminal || allSent)
      return (
        <>
          {review && (
            <CommitTransactions
              handle={handle}
              review={review}
              history={terminal}
              checkWallet={checkWallet}
              network={message}
            />
          )}
          {!terminal && (
            <p role="status" className="type-meta text-aomi-muted">
              {STATES.confirming.label}
            </p>
          )}
        </>
      );
    return request;
  }

  // Where "back" goes once the trade is done or gone.
  const telegramBack =
    source?.kind === "telegram" && source.name.startsWith("@")
      ? `https://t.me/${source.name.slice(1)}`
      : undefined;
  const goBack =
    source?.kind === "cli"
      ? "Go back to your terminal. You can close this tab."
      : source && (source.kind === "ai" || source.kind === "app")
        ? `Go back to ${source.name}. You can close this tab.`
        : undefined;
  const backButton = (primary: boolean) =>
    telegramBack ? (
      <a
        href={telegramBack}
        className={`${aomiButton({ variant: primary ? "primary" : "secondary", size: "lg" })} w-full`}
      >
        <PaperPlaneTiltIcon />
        Back to {source!.name}
      </a>
    ) : !goBack && view.origin !== "telegram" ? (
      <a
        href={`/chat/${encodeURIComponent(view.thread_id)}`}
        className={`${aomiButton({ variant: "secondary", size: "lg" })} w-full`}
      >
        Open the chat
      </a>
    ) : null;

  // The chain the batch settled on. An action signed for a service has none.
  const chain = message
    ? undefined
    : family === "evm"
      ? "eip155:" + view.chain_ref
      : normalizeSolanaCluster(view.chain_ref);
  const done = (
    title: string,
    description: ReactNode,
    body: ReactNode,
    primary = false,
    back: ReactNode = backButton(primary),
  ) => (
    <SheetStack depth={1} backdrop={false}>
      <SheetHeader title={title} description={description} onClose={onClose} />
      <div
        data-commit-ref={handle.ref}
        data-commit-state={view.state}
        className={sheetBody}
      >
        {body}
        {back}
      </div>
    </SheetStack>
  );

  const said = (...lines: (string | false | undefined)[]) =>
    lines.filter(Boolean).join(" ");
  // As the panel's History: one line each, with its state and explorer link.
  // A row's hover fill reaches into the space around the list.
  const rows = review && (
    <div className="-my-2">
      <CommitTransactions
        handle={handle}
        review={review}
        history={!message || Boolean(verifiedMessageAction(review))}
      />
    </div>
  );
  const members = handle.batch;
  const landed = members.filter((member) => member.state === "confirmed");
  const settlement = chain && (landed.length > 0 || members.some(reverted)) && (
    <Settlement dense batch={members} chain={chain} />
  );
  if (settled.confirmed)
    return done(
      message ? "Message signed" : STATES.confirmed.label,
      goBack,
      <>
        {rows ?? (
          <StatusPill tone="success" dot className="self-start">
            {outcome.label}
          </StatusPill>
        )}
        {settlement}
      </>,
      true,
    );
  // The wallet was asked: what it did may still land.
  const asked = handle.members.some(
    (member) => member.view.state === "expired" && walletAsked(member),
  );
  if (
    terminal &&
    (asked || (settled.failed?.state === "expired" && !landed.length))
  )
    return done(
      (asked ? STATES.unknown : STATES.expired).label,
      asked
        ? "It may have sent this. Look at its activity before you ask again."
        : said("Nothing was signed.", goBack ?? "Ask again in the chat."),
      <>
        {rows}
        {settlement}
      </>,
      false,
      !asked && view.origin === "cron" ? (
        <RenewRequest run={view.thread_id} fallback={backButton(false)} />
      ) : undefined,
    );
  if (allSent)
    return done(
      handle.members.length > 1 ? "Transactions sent" : "Transaction sent",
      goBack,
      <>
        {review && !unavailable ? (
          <CommitTransactions handle={handle} review={review} />
        ) : null}
        <p role="status" className="type-meta text-aomi-muted text-center">
          {STATES.confirming.label}
        </p>
      </>,
    );
  if (terminal) {
    const why =
      !settled.failed?.transaction_id &&
      commitReason(settled.failed?.failure_code);
    const refused = refusedSigned(settled.failed?.failure_code) || why;
    const failed = !message && settled.failed?.state === "failed";
    return done(
      landed.length
        ? `${landed.length} of ${plural(members.length, "transaction")} confirmed`
        : refused
          ? "Nothing was sent"
          : failed
            ? "Transaction failed"
            : outcome.label,
      said(
        !landed.length && refused,
        !refused && noTokensMoved(members) && "No tokens moved.",
        !refused &&
          failed &&
          noTokensMoved(members) &&
          networkFee(members) &&
          "You only paid the network fee.",
        goBack,
      ),
      <>
        {rows}
        {settlement}
      </>,
    );
  }
  return (
    <SheetStack depth={0} backdrop={false}>
      <SheetHeader
        title={
          unavailable
            ? "Review unavailable"
            : message
              ? "Review signature"
              : "Review trade"
        }
        description={[
          `From ${from}`,
          expiry ?? (view.created_at ? ago(view.created_at) : undefined),
        ]
          .filter(Boolean)
          .join(" · ")}
        onClose={onClose}
      />
      {request}
    </SheetStack>
  );
}
