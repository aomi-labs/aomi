"use client";
import { useEffect, useReducer, useState, type ReactNode } from "react";
import {
  isMessageCommit,
  normalizeSolanaCluster,
  type CommitHandle,
  type WorkflowRun,
} from "@aomi-labs/client";
import { Network } from "@/thread/reference-preview/card";
import { useShellAomi } from "@/account/transport";
import { CommitSignPanel } from "@/commit/commit-sign-panel";
import { AomiButton } from "@/ui/aomi/button";
import { Disclosure } from "./dialog";
import { ReviewLoading, SignerLabel } from "./run-details";
import { Settlement } from "./settlement";

type Requests = NonNullable<WorkflowRun["transactions"]>;
const network = (family: "evm" | "svm", ref: string) =>
  family === "evm" ? "eip155:" + ref : normalizeSolanaCluster(ref);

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
      return (
        row.ref === order[i] &&
        row.ref === view.commit_id &&
        (view.batch?.batch_id ?? view.commit_id) === row.batch &&
        view.thread_id === thread &&
        row.signer === view.signer &&
        row.family === view.chain_family &&
        !!network(row.family, row.chain) &&
        network(row.family, row.chain) ===
          network(view.chain_family, view.chain_ref) &&
        !isMessageCommit(view)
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
  children,
}: {
  requests: Requests;
  thread: string;
  close: () => void;
  multiple: boolean;
  at: number;
  /** The run's report, after what moved and before the transactions. */
  children?: ReactNode;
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
  if (error || state === "invalid") {
    return (
      <>
        <div role="alert" className="flex items-center justify-between gap-2">
          Couldn’t verify this transaction request.
          <AomiButton onClick={retry}>Reload</AomiButton>
        </div>
        {children}
      </>
    );
  }
  if (!handle) return <ReviewLoading />;
  const settled = handle.settlement.done;
  const chain = network(first.family, first.chain)!;
  const panel = (
    <div inert={syncing} aria-busy={syncing}>
      <CommitSignPanel
        embedded
        syncing={syncing}
        handle={handle}
        onClose={close}
      />
    </div>
  );
  return (
    <div className="flex min-w-0 flex-col gap-3">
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
      {(multiple || settled) && (
        <h4 className="type-meta text-aomi-muted flex flex-wrap items-center justify-between gap-2">
          <Network chain={chain} />
          <SignerLabel address={first.signer} />
        </h4>
      )}
      {settled && <Settlement batch={handle.batch} chain={chain} at={at} />}
      {settled && children}
      {settled ? (
        <Disclosure
          title={
            <>
              Transactions{" "}
              <span className="text-aomi-muted font-normal">
                {requests.length}
              </span>
            </>
          }
          expanded={!handle.settlement.confirmed}
        >
          {panel}
        </Disclosure>
      ) : (
        <>
          {panel}
          {children}
        </>
      )}
    </div>
  );
}

export function RunReview({
  run,
  close,
  children,
}: {
  run: WorkflowRun;
  close: () => void;
  children?: ReactNode;
}) {
  const batches = new Map<string, Requests>();
  for (const tx of run.transactions ?? []) {
    const list = batches.get(tx.batch) ?? [];
    list.push(tx);
    batches.set(tx.batch, list);
  }
  const thread = run.source === "chat" ? run.parent_thread_id : run.thread_id;
  if (!thread || run.test || run.permission === "read") return null;
  return [...batches].map(([key, requests], i) => (
    <Batch
      key={`${thread}:${key}:${requests[0]!.ref}`}
      requests={requests}
      thread={thread}
      close={close}
      multiple={batches.size > 1}
      at={run.last_active_at}
    >
      {i === batches.size - 1 && children}
    </Batch>
  ));
}
