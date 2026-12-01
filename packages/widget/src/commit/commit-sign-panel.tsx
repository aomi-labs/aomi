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
import { ClockIcon, PaperPlaneTiltIcon, WalletIcon } from "@/icons/ui-icons";
import {
  CommitStaleError,
  isAomiError,
  isMessageCommit,
  isTerminalCommit,
  projectCommitLifecycle,
  type AomiAccountConnection,
  type CommitHandle,
  type CommitRefView,
  type CommitView,
  type ThreadOrigin,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { aomiButton } from "@/ui/aomi/button";
import { AomiSheet } from "@/ui/aomi/aomi-sheet";
import { BrandMark, SheetHeader } from "@/wallet/picker/sheet-parts";
import { useAomiWalletKit } from "@/wallet/context";
import { walletKey } from "@/wallet/wallet-utils";
import { useCommitCapabilities } from "@/wallet/use-action-capabilities";
import { useShellAomi } from "@/account/transport";
import { connectionsQuery } from "@/account/account-queries";
import {
  olderReviewLink,
  TransactionReview,
} from "@/sidebar/activity/transaction-review";
import {
  olderReviewRef,
  refusedSigned,
  reviewErrorTitle,
} from "@/sidebar/activity/presentation";
import { StatusPill } from "@/ui/aomi/status-pill";
import { CommitTransactions } from "./commit-transactions";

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
  cron: "Scheduled task",
};

/** `created_at` (unix seconds) relative to `now` (milliseconds). */
export function commitRelativeTime(
  createdAt: number | null | undefined,
  now = Date.now(),
): string | undefined {
  if (typeof createdAt !== "number" || !Number.isFinite(createdAt))
    return undefined;
  const seconds = Math.round(createdAt - now / 1000);
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, size] of steps)
    if (Math.abs(seconds) >= size)
      return format.format(Math.round(seconds / size), unit);
  return "just now";
}

/** `expires in 8:41`, ticking. */
function useExpiry(expiresAt: number | undefined): string | undefined {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (expiresAt === undefined) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  if (expiresAt === undefined) return undefined;
  const left = Math.max(0, Math.round(expiresAt - now / 1000));
  return `expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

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

/** What the page says once a transaction is out, until Commit Service
 * confirms it. */
const SENT_LABEL = "Sent, waiting for confirmation";

/**
 * Commit Service holds the transaction the wallet sent: it is submitted, or
 * the wallet attempt is reported or being observed. The browser wallet's own
 * receipt does not count: the wallet may sit on another network than the
 * one Commit Service watches, and the page follows Commit Service.
 */
function backendSent(view: CommitView): boolean {
  return (
    view.state === "submitted" ||
    view.wallet_attempt?.state === "reported" ||
    view.wallet_attempt?.state === "observing"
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
 * handle; an agent-wallet commit only needs Approve.
 */
export function CommitSignPanel({ handle, onClose }: CommitSignPanelProps) {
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
  const [busy, setBusy] = useState(false);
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
    view.state === "awaiting_approval" ? view.approval?.expires_at : undefined,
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
    !terminal && !message && backendSent(view) ? SENT_LABEL : undefined;
  // Every member is out (or finished): nothing is left to sign here, so the
  // page drops the review for one "sent" screen. A batch still sending its
  // later members keeps the review, its button saying where it stands.
  const allSent =
    !terminal &&
    !message &&
    !parkedOrSigning &&
    handle.members.every(
      (member) => isTerminalCommit(member.view) || backendSent(member.view),
    );
  const awaitingWallet = Boolean(view.action) && !terminal && !parkedOrSigning;
  const canSign = connected && leg.canSign(capabilities);
  const signerRow = wallet.wallets.find(
    (row) => walletKey(row.family, row.address) === signer,
  );
  const source = sourceOf(view, connections.data?.connections);
  const from = source?.name ?? ORIGIN_LABELS[view.origin] ?? view.origin;

  const run = async (step: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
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
      setBusy(false);
    }
  };

  // One Send covers the whole batch, as in the sidebar: each later member
  // goes out once the one before it lands, against its own version and the
  // review digest it had when Send was clicked. A member whose review is
  // missing or changed stops the batch for another Send.
  const [sending, setSending] = useState(false);
  const sent = useRef(new Set<string>());
  const approved = useRef(new Map<string, string | undefined>());
  const step = `${leg.ref}@${view.version}`;
  const approve = () => {
    approved.current = new Map(
      handle.members.map((member) => [member.ref, member.view.review?.digest]),
    );
    send(leg);
  };
  const send = (next: CommitHandle) => {
    sent.current.add(`${next.ref}@${next.view.version}`);
    setSending(true);
    void run(() =>
      next.sign(capabilities, {
        expectedVersion: next.view.version,
        expectedReviewDigest: next.view.review?.digest,
      }),
    ).then((ok) => {
      if (!ok) setSending(false);
    });
  };
  useEffect(() => {
    if (!sending || busy || !awaitingWallet || !canSign) return;
    if (sent.current.has(step)) return;
    const digest = view.review?.digest;
    if (digest && digest === approved.current.get(leg.ref)) send(leg);
    else setSending(false);
  });
  // A wallet that can't take the next step (switched away) gets its button back.
  const sendingBatch = sending && !terminal && (!awaitingWallet || canSign);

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
        className={`${aomiButton({ variant: primary ? "primary" : "secondary" })} h-10 w-full`}
      >
        <PaperPlaneTiltIcon />
        Back to {source!.name}
      </a>
    ) : !goBack && view.origin !== "telegram" ? (
      <a
        href={`/?thread=${encodeURIComponent(view.thread_id)}`}
        className={`${aomiButton({ variant: "secondary" })} h-10 w-full`}
      >
        Open the chat
      </a>
    ) : null;

  const done = (
    title: string,
    description: ReactNode,
    icon: ReactNode,
    action: ReactNode,
  ) => (
    <AomiSheet backdrop={false}>
      <SheetHeader title={title} description={description} onClose={onClose} />
      <div
        data-commit-ref={handle.ref}
        data-commit-state={view.state}
        className="flex flex-col items-center gap-4 px-5 pb-5"
      >
        {icon}
        {action}
      </div>
    </AomiSheet>
  );

  if (settled.confirmed)
    return done(
      message ? "Message signed" : "Transaction confirmed",
      goBack,
      review ? (
        // As the panel's History: a confirmed line that opens the explorer.
        <CommitTransactions
          handle={handle}
          review={review}
          history={!message}
        />
      ) : (
        <StatusPill tone="success" dot>
          {outcome.label}
        </StatusPill>
      ),
      backButton(true),
    );
  if (settled.failed?.state === "expired")
    return done(
      "This request expired",
      goBack ?? "Nothing was signed. Ask again in the chat.",
      <ClockIcon className="text-aomi-muted size-12" />,
      backButton(false),
    );
  if (allSent)
    return done(
      handle.members.length > 1 ? "Transactions sent" : "Transaction sent",
      goBack,
      <>
        {review ? <CommitTransactions handle={handle} review={review} /> : null}
        <p role="status" className="type-meta text-aomi-muted">
          {SENT_LABEL}
        </p>
      </>,
      backButton(false),
    );
  const refused = refusedSigned(settled.failed?.failure_code);
  if (terminal)
    return done(
      refused ? "Nothing was sent" : outcome.label,
      refused ?? goBack,
      null,
      backButton(false),
    );
  return (
    <AomiSheet backdrop={false}>
      <SheetHeader
        title={message ? "Review signature" : "Review trade"}
        description={[
          `From ${from}`,
          expiry ?? commitRelativeTime(view.created_at),
        ]
          .filter(Boolean)
          .join(" · ")}
        onClose={onClose}
      />
      <section
        aria-label={message ? "Signature request" : "Transaction request"}
        data-commit-ref={leg.ref}
        data-commit-state={view.state}
        className="flex min-h-0 flex-col overflow-y-auto px-5 pb-5"
      >
        {review ? <CommitTransactions handle={handle} review={review} /> : null}
        {pendingLabel && !review && (
          <p role="status" className="type-meta mt-2">
            {pendingLabel}
          </p>
        )}
        {parkedOrSigning ? (
          <Suspense fallback={null}>
            <CommitApprovePanel
              handle={handle}
              signing={inFlight}
              pendingLabel={pendingLabel}
            />
          </Suspense>
        ) : null}
        {!parkedOrSigning && review ? (
          <TransactionReview
            // The batch's review: it stays put while its members go out.
            review={{
              id: handle.ref,
              revision: handle.view.review?.revision ?? handle.view.version,
              request: review,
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
            pendingLabel={pendingLabel}
            approveDisabled={!canSign}
            connect={
              awaitingWallet && !connected
                ? {
                    label: (
                      <>
                        {signerRow?.brand ? (
                          <BrandMark brand={signerRow.brand} size={16} />
                        ) : (
                          <WalletIcon />
                        )}
                        {/* A wallet the account already has is only switched to. */}
                        {signerRow
                          ? `Use ${signerRow.brand ?? "this wallet"}`
                          : "Connect wallet"}
                      </>
                    ),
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
              (lifecycle.phase === "checking_submission" ||
              lifecycle.phase === "failed"
                ? lifecycle.label
                : undefined)
            }
            statusIsError={Boolean(error) || lifecycle.phase === "failed"}
            statusAction={olderReviewLink(
              olderRef && `/sign/${encodeURIComponent(olderRef)}`,
            )}
            recoveringExistingAttempt={Boolean(
              view.wallet_attempt || leg.recoveryRecord?.attemptId,
            )}
            onApprove={approve}
            onReject={() => void run(() => leg.reject())}
          />
        ) : null}
        {awaitingWallet && !review ? (
          <p role="status" className="type-meta text-aomi-muted mt-3">
            This request has no review to show yet.
          </p>
        ) : null}
      </section>
    </AomiSheet>
  );
}
