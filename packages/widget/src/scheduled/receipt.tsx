"use client";
import { lazy, Suspense, useEffect, useState } from "react";
import type { ScheduledRun, Workflow, WorkflowRun } from "@aomi-labs/client";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { MarkdownText } from "@/thread/markdown-text";
import { useExpiry } from "@/commit/use-expiry";
import { SearchField } from "@/ui/aomi/search-field";
import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import {
  ChatCircleIcon,
  CheckCircleIcon,
  CaretDownIcon,
  CheckIcon,
  CaretRightIcon,
} from "@/icons/ui-icons";
import { ReviewLoading, RunDetails } from "./run-details";
import { State } from "./ledger";
import { fullTime, requiresDecision, runState, shortTime } from "./model";
import type { Ask } from "./ask";
import { Dialog, Disclosure } from "./dialog";
import { Mark, MarkTile } from "./mark";
import { RunTrace } from "./run-trace";
import { useRun } from "./use-run";
import { When } from "./when";

const RunReview = lazy(() =>
  import("./run-review").then((m) => ({ default: m.RunReview })),
);

/** A run's result, with the references its own steps resolve. */
export function Report({
  run,
}: {
  run: Pick<ScheduledRun, "summary"> & Partial<Pick<WorkflowRun, "steps">>;
}) {
  if (!run.summary) return null;
  return (
    <div className="type-row min-w-0 break-words">
      <TextMessagePartProvider text={run.summary}>
        <MarkdownText
          reply
          replyTools={(run.steps ?? []).map((step, i) => ({
            type: "tool-call",
            toolName: step.tool,
            toolCallId: step.tool_call_id ?? String(step.index ?? i),
            display: step.display ?? undefined,
          }))}
        />
      </TextMessagePartProvider>
    </div>
  );
}

function ReviewCaption({ run }: { run: WorkflowRun }) {
  const requests = (run.transactions ?? []).filter(
    (tx) => tx.state === "needs_signature" || tx.state === "awaiting_approval",
  );
  const expiry = useExpiry(
    requests.length
      ? Math.min(...requests.map((tx) => tx.expires_at))
      : undefined,
  );
  const count = requests.length;
  return (
    <span className="tabular-nums">
      Review {count} {count === 1 ? "transaction" : "transactions"}
      {expiry && " · " + expiry}
    </span>
  );
}

export function RunRow({
  run,
  current = false,
  select,
}: {
  run: ScheduledRun;
  current?: boolean;
  select: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={current}
      className="aomi-menu-row flex w-full items-center gap-2 p-2 text-left"
      onClick={select}
    >
      <span className="flex-1">
        <When at={run.started_at} />
      </span>
      <State {...runState(run)} />
      {current ? <CheckIcon size={14} /> : <CaretRightIcon size={14} />}
    </button>
  );
}

function RecentRuns({
  runs,
  current,
  select,
}: {
  runs: WorkflowRun[];
  current: string;
  select: (run: WorkflowRun) => void;
}) {
  const [query, search] = useState("");
  const visible = runs.filter((r) =>
    [
      shortTime(r.started_at),
      fullTime(r.started_at),
      runState(r).label,
      r.summary,
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <SearchField
        query={query}
        onQueryChange={search}
        label="Search runs"
        placeholder="Search by time, result or status"
        shortcut={null}
        clearOnEscape
      />
      {visible.length ? (
        <div>
          {visible.map((r) => (
            <RunRow
              key={r.thread_id}
              run={r}
              current={r.thread_id === current}
              select={() => select(r)}
            />
          ))}
        </div>
      ) : (
        <EmptyState compact title="No matching runs" />
      )}
    </>
  );
}

export function Receipt({
  id,
  name,
  launching,
  started,
  initial,
  workflow,
  ask,
  close,
  runs,
  select,
  restart,
}: {
  id: string;
  name: string;
  /** Just launched. Its run may take a moment to appear. */
  launching: boolean;
  /** Names the launched run once it exists. */
  started: (run: string) => void;
  initial?: WorkflowRun;
  workflow: (run?: WorkflowRun) => Workflow | undefined;
  ask: Ask;
  close: () => void;
  restart: (run: WorkflowRun) => (() => void) | undefined;
  runs: WorkflowRun[];
  select: (run: WorkflowRun) => void;
}) {
  const { run, live, failed, missing, retry, prepare, opening, unavailable } =
    useRun(id, initial, launching);
  const thread = run?.thread_id;
  const [named, setNamed] = useState(!launching);
  useEffect(() => {
    if (named || !thread) return;
    setNamed(true);
    started(thread);
  }, [named, started, thread]);
  const [history, showHistory] = useState(false);
  const title = run?.name ?? name;
  const related = run?.workflow_id
    ? runs.filter((r) => r.workflow_id === run.workflow_id && !r.test)
    : [];
  if (history && run)
    return (
      <Dialog
        title="Recent runs"
        description={title}
        depth={4}
        close={close}
        actions={
          <AomiButton onClick={() => showHistory(false)}>Back</AomiButton>
        }
      >
        <RecentRuns
          runs={related}
          current={run.thread_id}
          select={(r) => {
            showHistory(false);
            if (r.thread_id !== run.thread_id) select(r);
          }}
        />
      </Dialog>
    );
  const state = run && runState(run);
  const review =
    !run?.test && !!run?.transactions?.length && run.permission !== "read";
  const waiting = review && requiresDecision(run);
  const confirmed = review && run.status === "confirmed";
  // A new launch always rechecks balances, dependencies and the simulation.
  // Never replay a batch with a leg that may already have moved funds.
  const interrupted =
    run?.status === "interrupted" && run.preparing_at && !review;
  const declined = run?.status === "expired" || run?.status === "rejected";
  const again =
    run && (interrupted || (declined && run.can_prepare_again))
      ? restart(run)
      : undefined;
  const partial = run?.status === "partial";
  const main = run && !live && !failed;
  const caption = run && (
    <>
      {(review || run.status === "review") && state!.label + " · "}
      {run.test && "Test run · "}
      <When at={run.started_at} />
    </>
  );
  const canBrowse = main && !run.test && !waiting && related.length > 1;
  return (
    <Dialog
      depth={review ? 3 : 2}
      title={title}
      description={
        waiting ? (
          <ReviewCaption run={run} />
        ) : canBrowse ? (
          <button
            type="button"
            className="hover:text-aomi-fg inline-flex items-center gap-1"
            aria-label="Recent runs"
            onClick={() => showHistory(true)}
          >
            {caption} <CaretDownIcon size={12} />
          </button>
        ) : (
          caption
        )
      }
      leading={
        confirmed ? (
          <MarkTile className="bg-aomi-success-tint text-aomi-success">
            <CheckCircleIcon size={20} />
          </MarkTile>
        ) : (
          <Mark workflow={workflow(run)} kind={run?.kind} />
        )
      }
      close={close}
      actions={
        waiting ? undefined : main ? (
          <>
            <AomiButton
              variant={run.status === "review" ? "ghost" : "primary"}
              onClick={() =>
                ask(
                  partial
                    ? `Check my current balances and the “${title}” run from ${fullTime(run.started_at)}. Which transactions are still needed? Recheck and simulate only the unfinished steps. Skip confirmed or uncertain transactions. Don't rerun the workflow or submit anything. Use`
                    : `Explain the “${title}” run from ${fullTime(run.started_at)} with`,
                )
              }
            >
              <ChatCircleIcon size={16} />{" "}
              {partial ? "Ask about remaining steps" : "Ask Aomi"}
            </AomiButton>
            {again ? (
              <AomiButton onClick={again}>
                {run.source === "schedule" ? "Run manually" : "Run again"}
              </AomiButton>
            ) : run.status === "review" ? (
              <AomiButton
                variant="primary"
                disabled={opening}
                onClick={prepare}
              >
                {opening ? "Starting…" : "Prepare transactions"}
              </AomiButton>
            ) : (
              <AomiButton onClick={close}>Done</AomiButton>
            )}
          </>
        ) : missing ? (
          <AomiButton className="ml-auto" onClick={close}>
            View runs
          </AomiButton>
        ) : (
          <>
            <span className="type-meta text-aomi-muted">
              You can return to this run later.
            </span>
            <AomiButton onClick={close}>View runs</AomiButton>
          </>
        )
      }
    >
      {unavailable && (
        <p role="alert">
          Couldn’t open this run. Check the latest run and whether the schedule
          is still active.
        </p>
      )}
      {missing ? (
        <p role="status">This run is no longer available.</p>
      ) : failed ? (
        <div role="alert" className="flex items-center justify-between gap-2">
          Couldn’t load the latest progress.{" "}
          <AomiButton onClick={retry}>Retry</AomiButton>
        </div>
      ) : null}
      {main && (
        <>
          {!review &&
            ((run.status !== "complete" && run.status !== "review") ||
              run.test ||
              !run.summary) && (
              <div>
                <State {...state!} />
              </div>
            )}
          {partial && (
            <p>
              {
                run.transactions?.filter((tx) => tx.state === "confirmed")
                  .length
              }{" "}
              of {run.transactions?.length} transactions confirmed. Check what’s
              left before preparing another transaction.
            </p>
          )}
          {interrupted && (
            <p>
              Preparation stopped before wallet review. This run won’t start
              again.
              {again &&
                " A manual run uses fresh inputs and skips the schedule trigger."}
            </p>
          )}
          {run.status === "interrupted" && !interrupted && (
            <p>
              The run stopped before saving its result.
              {run.permission !== "read" &&
                !run.test &&
                " Check your wallet activity before starting another run."}
            </p>
          )}
          {declined && review && !run.can_prepare_again && (
            <p>
              Check your wallet activity before preparing another transaction.
            </p>
          )}
          {run.test_result?.outcome === "completed_without_staging" && (
            <p className="type-meta text-aomi-muted">
              No transactions were prepared for these inputs.
            </p>
          )}
          {run.status === "superseded" ? (
            <p>
              Check the latest run. This one has been replaced, paused or
              cancelled.
            </p>
          ) : review ? (
            <Suspense fallback={<ReviewLoading />}>
              <RunReview run={run} close={close}>
                {waiting && run.summary ? (
                  <Disclosure title="Report">
                    <Report run={run} />
                  </Disclosure>
                ) : (
                  <Report run={run} />
                )}
              </RunReview>
            </Suspense>
          ) : (
            <Report run={run} />
          )}
        </>
      )}
      {!failed && !missing && <RunTrace run={run} live={live} />}
      {main && !waiting && (
        <RunDetails run={run} inputs={workflow(run)?.inputs} />
      )}
    </Dialog>
  );
}
