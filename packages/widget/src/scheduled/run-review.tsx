"use client";
import { Notice } from "@/ui/aomi/notice";
import { useEffect, useReducer, useRef, useState } from "react";
import {
  isMessageCommit,
  normalizeSolanaCluster,
  UserState,
  verifiedMessageAction,
  type CommitHandle,
  type WorkflowRun,
} from "@aomi-labs/client";
import { useShellAomi } from "@/account/transport";
import { CommitSignPanel } from "@/commit/commit-sign-panel";
import { AomiButton } from "@/ui/aomi/button";
import { ReviewLoading } from "./run-details";
import { usePassed } from "@/commit/use-expiry";
import { noTokensMoved, Settlement, walletAsked } from "@/commit/settlement";
import { Statement } from "./dialog";
import { runResult, sentence } from "./model";

type Requests = NonNullable<WorkflowRun["transactions"]>;
const signingScope = (family: "evm" | "svm", ref: string) =>
  family === "evm" ? ref : normalizeSolanaCluster(ref);

/** A chat commit belongs to the parent thread. The receipt pins the complete,
 * ordered membership so an unrelated request can never replace a missing leg. */
export function reviewState(
  handle: CommitHandle,
  thread: string,
  requests: Requests,
) {
  const members = handle.batch;
  const order = handle.view.batch?.ordered_commit_ids ?? [handle.ref];
  const valid =
    members.length === requests.length &&
    order.length === requests.length &&
    members.every((view, i) => {
      const row = requests[i]!;
      const scope = signingScope(row.family, row.chain);
      if (isMessageCommit(view)) {
        const request = view.review?.request;
        if (
          members.length !== 1 ||
          view.signing_mode !== "auto" ||
          request?.type !== "sign" ||
          verifiedMessageAction(request)?.signer !== "delegate" ||
          request.chainFamily !== view.chain_family ||
          !UserState.sameAddress(
            { chain: request.chainFamily, address: request.signer },
            { chain: view.chain_family, address: view.signer },
          )
        )
          return false;
      }
      return (
        row.ref === order[i] &&
        row.ref === view.commit_id &&
        (view.batch?.batch_id ?? view.commit_id) === row.batch &&
        view.thread_id === thread &&
        row.signer === view.signer &&
        row.family === view.chain_family &&
        !!scope &&
        scope === signingScope(view.chain_family, view.chain_ref)
      );
    });
  if (!valid) return "invalid";
  return members.every((view, i) => view.version >= requests[i]!.version)
    ? "ready"
    : "syncing";
}

function Batch({
  requests,
  thread,
  close,
  multiple,
  at,
  hidden,
  checkWallet,
  onSettled,
  onLapsed,
}: {
  requests: Requests;
  thread: string;
  close: () => void;
  multiple: boolean;
  at: number;
  /** The whole request lapsed, so nothing here can be signed. */
  hidden: boolean;
  checkWallet: boolean;
  onSettled: (moved: boolean) => void;
  onLapsed: (lapsed: boolean) => void;
}) {
  const { commits } = useShellAomi();
  const first = requests[0]!;
  const [handle, setHandle] = useState<CommitHandle>();
  const [, update] = useReducer((n: number) => n + 1, 0);
  const [error, setError] = useState(false);
  const [attempt, retry] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let active: CommitHandle | undefined;
    let unsubscribe: (() => void) | undefined;
    setError(false);
    setHandle(undefined);
    commits.get(first.ref, { signal }).then(
      (result) => {
        if (signal.aborted) return result.close();
        active = result;
        unsubscribe = result.subscribe(update);
        setHandle(result);
      },
      () => {
        if (!signal.aborted) setError(true);
      },
    );
    return () => {
      controller.abort();
      unsubscribe?.();
      active?.close();
    };
  }, [commits, first.ref, attempt]);
  const state = handle && reviewState(handle, thread, requests);
  const syncing = state === "syncing";
  const [delayed, setDelayed] = useState(false);
  // The run and the commit poll independently. Starting a wallet attempt
  // bumps the version before the wallet returns. Keep the approved digests
  // mounted but pause every action until the commit catches up.
  useEffect(() => {
    setDelayed(false);
    if (!syncing || !handle) return;
    void handle.refresh().catch(() => undefined);
    const timer = setTimeout(() => setDelayed(true), 8000);
    return () => clearTimeout(timer);
  }, [syncing, handle]);
  const settled = !!handle?.settlement.done;
  const moved =
    settled && state === "ready" ? !noTokensMoved(handle.batch) : undefined;
  const report = useRef(onSettled);
  report.current = onSettled;
  useEffect(() => {
    if (moved !== undefined) report.current(moved);
  }, [moved]);
  // A wallet that was already asked keeps its review: its answer still counts.
  const waiting = requests.every(
    (tx) => tx.state === "needs_signature" || tx.state === "awaiting_approval",
  );
  const asked = handle?.members.some((member) => {
    const { view, submissionPhase } = member;
    return (
      submissionPhase ||
      walletAsked(member) ||
      view.approval?.state === "approved" ||
      (view.state !== "needs_signature" &&
        view.state !== "awaiting_approval" &&
        view.state !== "expired")
    );
  });
  const passed = usePassed(Math.min(...requests.map((tx) => tx.expires_at)));
  const lapsed = state === "ready" && waiting && passed && !asked;
  const reportLapsed = useRef(onLapsed);
  reportLapsed.current = onLapsed;
  useEffect(() => reportLapsed.current(lapsed), [lapsed]);
  if (hidden) return null;
  if (error || state === "invalid") {
    return <Notice onRetry={retry}>Couldn’t verify this request.</Notice>;
  }
  if (!handle) return <ReviewLoading />;
  const panel = (
    <div
      inert={syncing}
      aria-busy={syncing}
      className="[&_[data-card-title]]:type-row [&_[data-testid=activity-history-row]]:min-h-10"
    >
      <CommitSignPanel
        embedded
        checkWallet={checkWallet}
        syncing={syncing}
        handle={handle}
        onClose={close}
      />
    </div>
  );
  // The shared review and history row carry the service and its receipt.
  // A signing domain is not a settlement network or an explorer link.
  const chain = isMessageCommit(handle.view)
    ? undefined
    : first.family === "evm"
      ? "eip155:" + first.chain
      : normalizeSolanaCluster(first.chain);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {syncing && delayed && (
        <div role="status" className="flex items-center justify-between gap-2">
          Waiting for the latest wallet status.
          <AomiButton
            onClick={() => void handle.refresh().catch(() => undefined)}
          >
            Refresh
          </AomiButton>
        </div>
      )}
      {settled && panel}
      {chain && (multiple || settled) && (
        <Settlement batch={handle.batch} chain={chain} at={at} />
      )}
      {!settled && panel}
    </div>
  );
}

export function RunReview({
  run,
  close,
  checkWallet = !!run.request?.check_wallet,
  onLapsed,
}: {
  run: WorkflowRun;
  checkWallet?: boolean;
  close: () => void;
  /** Set where an expired request can be renewed. It then replaces the review
   * as soon as its time passes, before the server closes it. */
  onLapsed?: (lapsed: boolean) => void;
}) {
  const batches = new Map<string, Requests>();
  for (const tx of run.transactions ?? []) {
    const list = batches.get(tx.batch) ?? [];
    list.push(tx);
    batches.set(tx.batch, list);
  }
  const thread = run.source === "chat" ? run.parent_thread_id : run.thread_id;
  // Only the settled commits themselves say whether anything moved.
  const [moved, setMoved] = useState<Record<string, boolean>>({});
  const [lapses, setLapses] = useState<Record<string, boolean>>({});
  const lapsed = !!onLapsed && [...batches.keys()].every((key) => lapses[key]);
  useEffect(() => onLapsed?.(lapsed), [onLapsed, lapsed]);
  if (!thread || run.test || run.permission === "read") return null;
  return (
    <>
      {(run.status === "partial" || run.status === "failed") && (
        <Statement>
          {sentence(runResult(run) ?? "Transaction failed")}
          {!checkWallet &&
            [...batches.keys()].every((key) => moved[key] === false) &&
            " No tokens moved."}
        </Statement>
      )}
      {[...batches].map(([key, requests]) => (
        <Batch
          key={`${thread}:${key}:${requests[0]!.ref}`}
          requests={requests}
          thread={thread}
          close={close}
          multiple={batches.size > 1}
          at={run.last_active_at}
          hidden={lapsed}
          checkWallet={checkWallet}
          onLapsed={(value) =>
            setLapses((all) =>
              !!all[key] === value ? all : { ...all, [key]: value },
            )
          }
          onSettled={(value) =>
            setMoved((all) =>
              all[key] === value ? all : { ...all, [key]: value },
            )
          }
        />
      ))}
    </>
  );
}
