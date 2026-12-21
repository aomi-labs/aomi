"use client";
import { lazy, Suspense, useState, type ReactNode } from "react";
import type { WorkflowRun } from "@aomi-labs/client";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { MarkdownText } from "@/thread/markdown-text";
import { useExpiry } from "@/commit/use-expiry";
import { SearchField } from "@/ui/aomi/search-field";
import { AomiButton } from "@/ui/aomi/button";
import {
  ChatCircleIcon,
  CheckCircleIcon,
  CaretDownIcon,
  InfoIcon,
  CheckIcon,
  CaretRightIcon,
} from "@/icons/ui-icons";
import { ReviewLoading, RunDetails, RunSummary } from "./run-details";
import { State } from "./ledger";
import { localTime, requiresDecision, runState } from "./model";
import type { Ask } from "./ask";
import { Dialog, Disclosure } from "./dialog";
import { Mark } from "./mark";
import { RunTrace } from "./run-trace";
import { useRun } from "./use-run";

const RunReview = lazy(() =>
  import("./run-review").then((m) => ({ default: m.RunReview })),
);
export const sources = {
  manual: "Run now",
  chat: "In chat",
  schedule: "Schedule",
};

function Report({ run }: { run: WorkflowRun }) {
  if (!run.summary) return null;
  return (
    <div className="type-row min-w-0 break-words">
      <RunSummary text={run.summary}>
        <TextMessagePartProvider text={run.summary}>
          <MarkdownText
            reply
            replyTools={run.steps.map((step, i) => ({
              type: "tool-call",
              toolName: step.tool ?? step.label,
              toolCallId: step.tool_call_id ?? String(step.index ?? i),
              display: step.display ?? undefined,
            }))}
          />
        </TextMessagePartProvider>
      </RunSummary>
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
      localTime(r.started_at),
      localTime(r.started_at, "second"),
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
      <div>
        {!visible.length && (
          <p className="type-meta text-aomi-muted py-2 text-center">
            No matching runs
          </p>
        )}
        {visible.map((r) => (
          <button
            key={r.thread_id}
            type="button"
            aria-current={r.thread_id === current}
            className="aomi-menu-row flex w-full items-center gap-2 p-2 text-left"
            onClick={() => select(r)}
          >
            <span className="flex-1 tabular-nums">
              {localTime(r.started_at, "second")}
            </span>
            <State {...runState(r)} />
            {r.thread_id === current ? (
              <CheckIcon size={14} />
            ) : (
              <CaretRightIcon size={14} />
            )}
          </button>
        ))}
      </div>
    </>
  );
}

export function Receipt({
  id,
  name,
  initial,
  ask,
  close,
  history,
  runs,
  select,
  restart,
}: {
  id: string;
  name: string;
  initial?: WorkflowRun;
  ask: Ask;
  close: () => void;
  restart: (run: WorkflowRun) => (() => void) | undefined;
  history: (id: string) => ReactNode;
  runs: WorkflowRun[];
  select: (run: WorkflowRun) => void;
}) {
  const { run, live, failed, retry, prepare, opening, unavailable } = useRun(
    id,
    initial,
  );
  const [detail, openDetail] = useState<"info" | "history">();
  const [show, setShow] = useState(false);
  const title = run?.name ?? name;
  const related = run?.workflow_id
    ? runs.filter((r) => r.workflow_id === run.workflow_id && !r.test)
    : [];
  if (detail && run)
    return (
      <Dialog
        title={detail === "history" ? "Recent runs" : "Run details"}
        description={title}
        depth={4}
        close={close}
        actions={
          <AomiButton onClick={() => openDetail(undefined)}>Back</AomiButton>
        }
      >
        {detail === "history" ? (
          <RecentRuns
            runs={related}
            current={run.thread_id}
            select={(r) => {
              openDetail(undefined);
              if (r.thread_id !== run.thread_id) select(r);
            }}
          />
        ) : (
          <RunDetails data={run} source={sources[run.source]}>
            {!run.parent_thread_id && run.kind !== "script" && (
              <>
                <AomiButton onClick={() => setShow(!show)}>
                  {show ? "Hide messages" : "View messages"}
                </AomiButton>
                {show && history(run.thread_id)}
              </>
            )}
          </RunDetails>
        )}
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
  const when = run
    ? (run.test ? "Test run · " : "") + localTime(run.started_at)
    : "";
  const main = run && !live && !failed;
  const caption =
    review && state
      ? state.label + " · " + when
      : run?.status === "review"
        ? "Reminder · " + when
        : when;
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
            onClick={() => openDetail("history")}
          >
            {caption} <CaretDownIcon size={12} />
          </button>
        ) : (
          caption
        )
      }
      leading={
        confirmed ? (
          <span className="rounded-control bg-aomi-success-tint text-aomi-success grid size-9 shrink-0 place-items-center">
            <CheckCircleIcon size={20} />
          </span>
        ) : (
          <Mark name={title} />
        )
      }
      close={close}
      menu={
        main &&
        !waiting && (
          <AomiButton
            variant="ghost"
            size="icon-sm"
            title="Run details"
            aria-label="Run details"
            onClick={() => openDetail("info")}
          >
            <InfoIcon className="size-4" />
          </AomiButton>
        )
      }
      actions={
        waiting ? undefined : main && run ? (
          <>
            <AomiButton
              variant={run.status === "review" ? "ghost" : "primary"}
              onClick={() =>
                ask(
                  partial
                    ? `Check workflow run ${run.thread_id} and my current balances. Which transactions are still needed? Recheck and simulate only the unfinished steps. Skip confirmed or uncertain transactions. Don't rerun the workflow or submit anything.`
                    : "Explain workflow run " + run.thread_id,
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
          Couldn’t open this reminder. Check the latest run and whether the
          schedule is still active.
        </p>
      )}
      {failed ? (
        <div role="alert" className="flex items-center justify-between gap-2">
          Couldn’t load the latest progress.{" "}
          <AomiButton onClick={retry}>Retry</AomiButton>
        </div>
      ) : null}
      {main && run && (
        <>
          {review ? (
            <Suspense fallback={<ReviewLoading />}>
              <RunReview run={run} close={close} />
            </Suspense>
          ) : (
            ((run.status !== "complete" && run.status !== "review") ||
              run.test ||
              !run.summary) && (
              <div>
                <State {...state!} />
              </div>
            )
          )}
          {partial && (
            <p className="type-row">
              {
                run.transactions?.filter((tx) => tx.state === "confirmed")
                  .length
              }{" "}
              of {run.transactions?.length} transactions confirmed. Check what’s
              left before preparing another transaction.
            </p>
          )}
          {interrupted && (
            <p className="type-row">
              Preparation stopped before wallet review. This reminder won’t run
              again.
              {again &&
                " A manual run uses fresh inputs and skips the schedule trigger."}
            </p>
          )}
          {run.status === "interrupted" && !interrupted && (
            <p className="type-row">
              The run stopped before saving its result.
              {run.permission !== "read" &&
                !run.test &&
                " Check your wallet activity before starting another run."}
            </p>
          )}
          {declined && review && !run.can_prepare_again && (
            <p className="type-row">
              Check your wallet activity before preparing another transaction.
            </p>
          )}
          {run.test_result?.outcome === "completed_without_staging" && (
            <p className="type-meta text-aomi-muted">
              No transactions were prepared for these inputs.
            </p>
          )}
          {run.status === "superseded" ? (
            <p className="type-row">
              Check the latest run. This reminder has been replaced, paused or
              cancelled.
            </p>
          ) : review && run.summary ? (
            <Disclosure title="Report">
              <Report run={run} />
            </Disclosure>
          ) : (
            <Report run={run} />
          )}
        </>
      )}
      {!failed && <RunTrace run={run} live={live} />}
    </Dialog>
  );
}
