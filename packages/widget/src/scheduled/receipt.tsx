"use client";
import { Notice } from "@/ui/aomi/notice";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  runNeedsDecision,
  type ScheduledRun,
  type Workflow,
  type WorkflowRun,
} from "@aomi-labs/client";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { MarkdownText } from "@/thread/markdown-text";
import { useExpiry } from "@/commit/use-expiry";
import { SearchField } from "@/ui/aomi/search-field";
import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import {
  ChatCircleIcon,
  CaretDownIcon,
  CheckIcon,
  CaretRightIcon,
} from "@/icons/ui-icons";
import { ReviewLoading, RunDetails } from "./run-details";
import { State } from "./ledger";
import {
  fullTime,
  runName,
  runOf,
  runState,
  runTitle,
  shortTime,
} from "./model";
import type { Ask } from "./ask";
import { Dialog, Disclosure, Folds, rowButton } from "./dialog";
import { Mark } from "./mark";
import { RunTrace } from "./run-trace";
import { useRun } from "./use-run";
import { When } from "./when";
import { plural } from "@/lib/format";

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
            toolName: step.tool ?? "",
            toolCallId: step.tool_call_id ?? String(step.index ?? i),
            display: step.display ?? undefined,
          }))}
        />
      </TextMessagePartProvider>
    </div>
  );
}

export function ReviewCaption({ run }: { run: WorkflowRun }) {
  const requests = (run.transactions ?? []).filter(
    (tx) => tx.state === "needs_signature" || tx.state === "awaiting_approval",
  );
  const expiry = useExpiry(
    requests.length
      ? Math.min(...requests.map((tx) => tx.expires_at))
      : undefined,
  );
  const count = requests.length;
  if (!count) return null;
  return (
    <span className="tabular-nums">
      {plural(count, "request")}
      {expiry && " · " + expiry}
    </span>
  );
}

export function RunRow({
  run,
  name,
  current = false,
  select,
}: {
  run: ScheduledRun | WorkflowRun;
  /** Which of the workflow's runs it was. */
  name?: string;
  current?: boolean;
  select: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={current}
      className={rowButton}
      onClick={select}
    >
      <span className="flex-1">
        <When at={run.started_at} />
        {name && <span className="text-aomi-muted"> · {name}</span>}
      </span>
      <State {...runState(run)} />
      {current ? <CheckIcon size={14} /> : <CaretRightIcon size={14} />}
    </button>
  );
}

function RecentRuns({
  runs,
  workflow,
  current,
  select,
}: {
  runs: WorkflowRun[];
  workflow?: Workflow;
  current: string;
  select: (run: WorkflowRun) => void;
}) {
  const [query, search] = useState("");
  const visible = runs.filter((r) =>
    [
      shortTime(r.started_at),
      fullTime(r.started_at),
      runState(r).label,
      runName(r.workflow_run, workflow),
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
              name={runName(r.workflow_run, workflow)}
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
  const definition = workflow(run);
  const title = run ? runTitle(run.name, run.workflow_run, definition) : name;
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
          workflow={definition}
          current={run.thread_id}
          select={(r) => {
            showHistory(false);
            if (r.thread_id !== run.thread_id) select(r);
          }}
        />
      </Dialog>
    );
  const review =
    !run?.test && !!run?.transactions?.length && run.permission !== "read";
  const waiting = review && runNeedsDecision(run);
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
  // Another version may give the same input another token.
  const ran =
    definition?.version === run?.workflow_version ? definition : undefined;
  const when = run && (
    <>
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
        run && (
          <span className="flex flex-wrap items-center gap-x-2">
            <State {...runState(run)} />
            {waiting ? (
              <ReviewCaption run={run} />
            ) : canBrowse ? (
              <button
                type="button"
                className="hover:text-aomi-fg inline-flex items-center gap-1"
                aria-label="Recent runs"
                onClick={() => showHistory(true)}
              >
                {when} <CaretDownIcon size={12} />
              </button>
            ) : (
              <span>{when}</span>
            )}
          </span>
        )
      }
      leading={<Mark workflow={definition} kind={run?.kind} />}
      close={close}
      actions={
        waiting ? undefined : main ? (
          <>
            {again && (
              <AomiButton onClick={again}>
                {run.source === "schedule" ? "Run manually" : "Run again"}
              </AomiButton>
            )}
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
            {!again && run.status === "review" ? (
              <AomiButton variant="primary" busy={opening} onClick={prepare}>
                Prepare transactions
              </AomiButton>
            ) : null}
          </>
        ) : missing ? (
          <AomiButton className="ml-auto" onClick={close}>
            View runs
          </AomiButton>
        ) : (
          <>
            <span className="type-row text-aomi-muted flex-1">
              You can return to this run later.
            </span>
            <AomiButton onClick={close}>View runs</AomiButton>
          </>
        )
      }
    >
      {unavailable && (
        <Notice>
          Couldn’t open this run. Check the latest run and whether the schedule
          is still active.
        </Notice>
      )}
      {missing ? (
        <p role="status">This run is no longer available.</p>
      ) : failed ? (
        <Notice onRetry={retry}>Couldn’t load the latest progress.</Notice>
      ) : null}
      {main && (
        <>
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
            <p>No transactions were prepared for these inputs.</p>
          )}
          {run.status === "superseded" ? (
            <p>
              Check the latest run. This one has been replaced, paused or
              cancelled.
            </p>
          ) : review ? (
            <Suspense fallback={<ReviewLoading />}>
              <RunReview run={run} close={close} />
            </Suspense>
          ) : (
            <Report run={run} />
          )}
        </>
      )}
      {live && !failed && !missing && <RunTrace run={run} live />}
      {!live && !failed && !missing && (
        <Folds>
          {/* Written before the signature, so never the run's result. */}
          {review && run.summary && (
            <Disclosure title="Report before signing">
              <Report run={run} />
            </Disclosure>
          )}
          <RunTrace run={run} live={false} />
          {main && !waiting && (
            <RunDetails
              run={run}
              inputs={runOf(ran, run.workflow_run)?.inputs}
            />
          )}
        </Folds>
      )}
    </Dialog>
  );
}
