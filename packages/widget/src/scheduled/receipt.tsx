"use client";
import { Notice } from "@/ui/aomi/notice";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  runNeedsDecision,
  type ScheduledRun,
  type ScheduledThreadView,
  type Workflow,
  type WorkflowRun,
} from "@aomi-labs/client";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { MarkdownText } from "@/thread/markdown-text";
import { useExpiry } from "@/commit/use-expiry";
import { STATES } from "@/ui/aomi/states";
import { SearchField } from "@/ui/aomi/search-field";
import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { CaretDownIcon, ChatCircleIcon, PlayIcon } from "@/icons/ui-icons";
import { ReviewLoading, RunDetails } from "./run-details";
import { State } from "./ledger";
import {
  cadence,
  fullTime,
  retryOf,
  runName,
  runOf,
  runResult,
  runState,
  runTitle,
  sentence,
  shortTime,
  updates,
  type AnyRun,
} from "./model";
import type { Ask } from "./ask";
import { RequestCard, requestNote, requestOf, useRenewal } from "./request";
import {
  Dialog,
  Disclosure,
  Folds,
  OpenCard,
  OpenRow,
  Rows,
  Statement,
} from "./dialog";
import { useOpenWorkflows } from "./frame";
import { Mark } from "./mark";
import { whenCondition } from "./plan";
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

/** When the first of a run's requests expires. */
function useReviewExpiry(run: Pick<Partial<WorkflowRun>, "transactions">) {
  const requests = (run.transactions ?? []).filter(
    (tx) => tx.state === "needs_signature" || tx.state === "awaiting_approval",
  );
  const expiry = useExpiry(
    requests.length
      ? Math.min(...requests.map((tx) => tx.expires_at))
      : undefined,
  );
  return { count: requests.length, expiry };
}

export function ReviewCaption({ run }: { run: WorkflowRun }) {
  const { count, expiry } = useReviewExpiry(run);
  if (!count) return null;
  return (
    <span className="tabular-nums">
      {plural(count, "request")}
      {expiry && " · " + expiry}
    </span>
  );
}

/** A run that stops for the person: what it does and until when. */
export function WaitingCard({
  run,
  select,
}: {
  run: AnyRun;
  select: () => void;
}) {
  const { count, expiry } = useReviewExpiry(run);
  return (
    <OpenCard select={select}>
      <span className="mb-2 flex items-center gap-2">
        <State {...runState(run)} />
        <span className="type-meta text-aomi-muted tabular-nums">
          {expiry ?? <When at={run.started_at} />}
        </span>
      </span>
      <span className="line-clamp-3 font-medium [overflow-wrap:anywhere]">
        {runResult(run) ??
          (count
            ? plural(count, "transaction") + " to sign"
            : "Ready to prepare")}
      </span>
    </OpenCard>
  );
}

export function RunRow({
  run,
  name,
  current,
  select,
}: {
  run: AnyRun;
  /** Which of the workflow's runs it was. */
  name?: string;
  current?: boolean;
  select: () => void;
}) {
  const result = runResult(run);
  const renewed = updates(run);
  const time = (
    <>
      <When at={run.started_at} />
      {result && renewed && " · " + renewed}
    </>
  );
  return (
    <OpenRow
      title={result ?? time}
      detail={
        (result || name || renewed) && (
          <>
            {result && time}
            {!result && renewed}
            {(result || renewed) && name && " · "}
            {name}
          </>
        )
      }
      state={<State {...runState(run)} />}
      current={current}
      select={select}
    />
  );
}

/** Every recent run of one workflow or schedule, to search and open. */
export function RecentRuns<Run extends AnyRun>({
  title,
  runs,
  workflow,
  current,
  depth = 1,
  select,
  back,
  close,
}: {
  title: string;
  runs: Run[];
  workflow?: Workflow;
  current?: string;
  depth?: number;
  select: (run: Run) => void;
  back: () => void;
  close: () => void;
}) {
  const [query, search] = useState("");
  const visible = runs.filter((r) =>
    [
      shortTime(r.started_at),
      fullTime(r.started_at),
      runState(r).label,
      runName(r.workflow_run, workflow),
      runResult(r),
      r.summary,
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <Dialog
      title="Recent runs"
      description={title}
      depth={depth}
      close={close}
      actions={<AomiButton onClick={back}>Back</AomiButton>}
    >
      <SearchField
        query={query}
        onQueryChange={search}
        label="Search runs"
        placeholder="Search by time, result or status"
        shortcut={null}
        clearOnEscape
      />
      {visible.length ? (
        <Rows>
          {visible.map((r) => (
            <RunRow
              key={r.thread_id}
              run={r}
              name={runName(r.workflow_run, workflow)}
              current={
                current === undefined ? undefined : r.thread_id === current
              }
              select={() => select(r)}
            />
          ))}
        </Rows>
      ) : (
        <EmptyState compact title="No matching runs" />
      )}
    </Dialog>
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
  tasks,
  select,
  restart,
  fresh = false,
  renewed,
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
  tasks?: ScheduledThreadView[];
  select: (run: WorkflowRun) => void;
  /** The person just asked for this one with “Get a new price”. */
  fresh?: boolean;
  /** Shows the request that replaced this one, in the same popup. */
  renewed: (id: string, name: string) => void;
}) {
  const open = useOpenWorkflows();
  const {
    run,
    live,
    failed,
    missing,
    retry: reload,
    prepare,
    opening,
    unavailable,
  } = useRun(id, initial, launching);
  const thread = run?.thread_id;
  const [named, setNamed] = useState(!launching);
  useEffect(() => {
    if (named || !thread) return;
    setNamed(true);
    started(thread);
  }, [named, started, thread]);
  const [history, showHistory] = useState(false);
  const [passed, setPassed] = useState(false);
  const definition = workflow(run);
  const title = run ? runTitle(run.name, run.workflow_run, definition) : name;
  const request = requestOf(run, tasks);
  const renewal = useRenewal(run, {
    renewed: (id) => renewed(id, title),
    reload,
  });
  const related = run?.workflow_id
    ? runs.filter((r) => r.workflow_id === run.workflow_id && !r.test)
    : [];
  if (history && run)
    return (
      <RecentRuns
        title={title}
        runs={related}
        workflow={definition}
        current={run.thread_id}
        depth={4}
        select={(r) => {
          showHistory(false);
          if (r.thread_id !== run.thread_id) select(r);
        }}
        back={() => showHistory(false)}
        close={close}
      />
    );
  const review =
    !run?.test && !!run?.transactions?.length && run.permission !== "read";
  const pending = review && runNeedsDecision(run);
  const lapsed = pending && !!request && !request.check_wallet && passed;
  const waiting = pending && !lapsed;
  const stopped = run?.status === "failed" || run?.status === "interrupted";
  const declined = run?.status === "expired" || run?.status === "rejected";
  // It may have prepared something nobody has seen.
  const unclear =
    run?.status === "interrupted" &&
    !run.preparing_at &&
    run.permission !== "read" &&
    !run.test;
  // A new launch always rechecks balances, dependencies and the simulation.
  // Never replay a batch with a leg that may already have moved funds: in a
  // failed run none did.
  const again =
    run && !request && (stopped ? !unclear : declined && run.can_prepare_again)
      ? restart(run)
      : undefined;
  const retry = run && !request && retryOf(run, tasks);
  const partial = run?.status === "partial";
  const expired = lapsed || run?.status === "expired";
  const renewable =
    run?.job_id &&
    run.thread_id &&
    request &&
    !request.check_wallet &&
    (lapsed || request.can_renew);
  // Its card says it all, unless a wallet may have sent something.
  const closed = !!request && !pending && declined && !request.check_wallet;
  const main = run && !live && !failed;
  // Another version may give the same input another token.
  const ran =
    definition?.version === run?.workflow_version ? definition : undefined;
  const note = run && (lapsed ? "nothing was sent" : requestNote(run, request));
  const when = run && (
    <>
      {run.test && "Test run · "}
      <When at={run.started_at} />
      {note && " · " + note}
    </>
  );
  const card = request && (
    <RequestCard
      run={run!}
      request={request}
      lapsed={lapsed}
      fresh={fresh}
      open={(id) => open("runs", id)}
    />
  );
  const canBrowse = main && !run.test && !waiting && related.length > 1;
  return (
    <Dialog
      depth={review ? 3 : 2}
      title={title}
      description={
        run && (
          <span className="flex flex-wrap items-center gap-x-2">
            <State {...(lapsed ? STATES.expired : runState(run))} />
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
        waiting ? undefined : renewable ? (
          <>
            {expired && (lapsed || !!request.next_request_at) && (
              <AomiButton
                variant="danger-outline"
                busy={renewal.busy === "dismiss"}
                disabled={!!renewal.busy}
                onClick={() => void renewal.act("dismiss")}
              >
                Reject
              </AomiButton>
            )}
            <AomiButton
              variant={run?.status === "rejected" ? "secondary" : "primary"}
              busy={renewal.busy === "renew"}
              disabled={!!renewal.busy || !request.can_renew}
              onClick={() => void renewal.act("renew")}
            >
              Get a new price
            </AomiButton>
          </>
        ) : main ? (
          <>
            {request?.check_wallet &&
              request.task &&
              !request.task.retired &&
              !request.newer && (
                <AomiButton onClick={() => open("schedules", request.task!.id)}>
                  View schedule
                </AomiButton>
              )}
            {again && (
              <AomiButton onClick={again}>
                <PlayIcon className="size-4" /> Run again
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
      {renewal.error && <Notice>{renewal.error}</Notice>}
      {missing ? (
        <p role="status">This run is no longer available.</p>
      ) : failed ? (
        <Notice onRetry={reload}>Couldn’t load the latest progress.</Notice>
      ) : null}
      {main && (
        <>
          {!review && (stopped || run.status === "superseded") && (
            <Statement>
              {sentence(runResult(run) ?? "This run failed")}
            </Statement>
          )}
          {unclear && (
            <p>Check your wallet activity before starting another run.</p>
          )}
          {declined && review && !request && !run.can_prepare_again && (
            <p>
              Check your wallet activity before preparing another transaction.
            </p>
          )}
          {run.test_result?.outcome === "completed_without_staging" && (
            <p>No transactions were prepared for these inputs.</p>
          )}
          {request && run.status !== "failed" && card}
          {closed ? null : review ? (
            <Suspense fallback={<ReviewLoading />}>
              <RunReview
                run={run}
                close={close}
                onLapsed={request && setPassed}
              />
            </Suspense>
          ) : (
            !stopped && <Report run={run} />
          )}
          {run.status === "failed" && card}
          {retry && (
            <OpenCard select={() => open("schedules", retry.id)}>
              <span className="block font-medium">Runs again by itself</span>
              <span className="type-meta text-aomi-muted mt-0.5 block">
                {retry.kind === "condition" ? (
                  whenCondition(retry.condition_summary)
                ) : (
                  <>
                    <When at={retry.next_run_at!} due />
                    {" · " +
                      cadence(retry)
                        ?.replace(/ at .*/, "")
                        .replace("Every", "every")}
                  </>
                )}
              </span>
            </OpenCard>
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
