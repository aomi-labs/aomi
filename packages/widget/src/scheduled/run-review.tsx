"use client";
import { useEffect, useReducer, useState } from "react";
import {
  isMessageCommit,
  normalizeSolanaCluster,
  tokenChainLabel,
  type CommitHandle,
  type WorkflowRun,
} from "@aomi-labs/client";
import { useShellAomi } from "@/account/transport";
import { CommitSignPanel } from "@/commit/commit-sign-panel";
import { AomiButton } from "@/ui/aomi/button";
import { Disclosure, SignerLabel } from "./run-details";
import { Settlement } from "./settlement";

type Requests = NonNullable<WorkflowRun["transactions"]>;
const network = (family: "evm" | "svm", ref: string) =>
  family === "evm" ? "eip155:" + ref : normalizeSolanaCluster(ref);

/** A chat commit belongs to the parent thread. The receipt pins the complete,
 * ordered membership so an unrelated request can never replace a missing leg. */
export function matchesReview(
  handle: CommitHandle,
  thread: string,
  requests: Requests,
) {
  const members = handle.batch;
  const order = handle.view.batch?.ordered_commit_ids ?? [handle.ref];
  return (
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
        view.version >= row.version &&
        !isMessageCommit(view)
      );
    })
  );
}

function Batch({
  requests,
  thread,
  close,
  multiple,
}: {
  requests: Requests;
  thread: string;
  close: () => void;
  multiple: boolean;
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
  if (error || (handle && !matchesReview(handle, thread, requests))) {
    return (
      <div role="alert" className="flex items-center justify-between gap-2">
        Couldn’t verify this transaction request.
        <AomiButton onClick={retry}>Reload</AomiButton>
      </div>
    );
  }
  if (!handle)
    return (
      <p role="status" className="type-meta text-aomi-muted">
        Opening wallet review…
      </p>
    );
  const chain = network(first.family, first.chain)!;
  const panel = <CommitSignPanel embedded handle={handle} onClose={close} />;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {(multiple || handle.settlement.done) && (
        <h4 className="type-meta text-aomi-muted flex flex-wrap items-center gap-1.5">
          {tokenChainLabel(chain)} · <SignerLabel address={first.signer} />
        </h4>
      )}
      {handle.settlement.done && first.family === "evm" && (
        <Settlement batch={handle.batch} chain={chain} />
      )}
      {handle.settlement.done ? (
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
        panel
      )}
    </div>
  );
}

export function RunReview({
  run,
  close,
}: {
  run: WorkflowRun;
  close: () => void;
}) {
  const batches = new Map<string, Requests>();
  for (const tx of run.transactions ?? []) {
    const list = batches.get(tx.batch) ?? [];
    list.push(tx);
    batches.set(tx.batch, list);
  }
  const thread = run.source === "chat" ? run.parent_thread_id : run.thread_id;
  if (!thread || run.test || run.permission === "read") return null;
  return [...batches].map(([key, requests]) => (
    <Batch
      key={key}
      requests={requests}
      thread={thread}
      close={close}
      multiple={batches.size > 1}
    />
  ));
}
