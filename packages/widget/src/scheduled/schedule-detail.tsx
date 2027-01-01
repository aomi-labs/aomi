"use client";

import { Notice } from "@/ui/aomi/notice";
import { useContext, useState, type ReactNode } from "react";
import {
  runActive,
  type ScheduledThreadView,
  type Workflow,
  type WorkflowRun,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { useAomi } from "@/account/transport";
import {
  CaretRightIcon,
  ChatCircleIcon,
  PauseIcon,
  PlayIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { Fact, Facts } from "@/ui/aomi/fact";
import { workflowError, type Ask } from "./ask";
import {
  ConditionProgram,
  Dialog,
  Disclosure,
  Folds,
  OpenCard,
  Rows,
  Section,
} from "./dialog";
import { ScheduledContext, useOpenWorkflows } from "./frame";
import { State } from "./ledger";
import { LoadState } from "./load-state";
import { Mark } from "./mark";
import {
  cadence,
  needsYou,
  packageChanged,
  permissionLabel,
  reading,
  runOf,
  runResult,
  runState,
  runTitle,
  SHOWN,
  unreadableFor,
  type AnyRun,
} from "./model";
import { asksUntilAnswered, repeats } from "./plan";
import { RecentRuns, RunRow, WaitingCard } from "./receipt";
import { RemovalMenu } from "./removal-menu";
import { RunFields } from "./run-details";
import { scheduleStatus } from "./schedules";
import { When } from "./when";

const UNREADABLE_SECONDS = 5 * 60;

/** The stored reason, or for a package release what to do about it. */
function stopReason(task: ScheduledThreadView) {
  if (!task.last_error) return;
  if (task.unreadable_since && !task.retired && !packageChanged(task))
    // One missed check is not worth a word. The reading shows its own time.
    return Date.now() / 1000 - task.unreadable_since < UNREADABLE_SECONDS
      ? undefined
      : { text: unreadableFor(task), review: false };
  if (!packageChanged(task)) return { text: task.last_error, review: false };
  return {
    text: `${task.paused ? "Paused" : "Stopped"} because a package it uses was updated. Review and save it again.`,
    review: true,
  };
}

/** Two values side by side, the second at the right. */
function Pair({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 *:last:not-first:text-right">
      {children}
    </div>
  );
}

function Value({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="type-meta text-aomi-muted">{label}</div>
      <div className="type-section-page mt-0.5 tabular-nums">{children}</div>
    </div>
  );
}

const paused = <span className="text-aomi-muted">Paused</span>;

/** What a condition waits for, what it last read and when it looks again. */
function ConditionCard({ task }: { task: ScheduledThreadView }) {
  const summary = task.condition_summary?.trim().replace(/\.$/, "");
  // A failed check has a newer time than the value on screen.
  const checked =
    task.last_reading_at === undefined
      ? task.last_checked_at
      : task.last_reading_at;
  const last = task.unreadable_since ? "Last reading" : "Last check";
  const value = reading(task.last_observed);
  const text = !value && task.last_observed?.trim();
  const next = task.paused
    ? paused
    : !task.retired && task.next_run_at && <When at={task.next_run_at} due />;
  const label = task.last_checked_at ? "Next check" : "First check";
  const part = "border-aomi-border mt-3.5 border-t pt-3.5";
  return (
    <div className="bg-aomi-surface-2 rounded-card shrink-0 p-4">
      <div className="type-meta text-aomi-muted">
        {task.action_kind === "notify" ? "Tells you when" : "Starts when"}
      </div>
      <div className="type-body mt-1 font-medium [overflow-wrap:anywhere]">
        {summary
          ? summary[0]!.toUpperCase() + summary.slice(1)
          : "Its saved condition is met"}
      </div>
      {text && checked ? (
        <>
          <div className={part}>
            <div className="type-meta text-aomi-muted">
              {last}, <When at={checked} inline />
            </div>
            <div className="mt-0.5 [overflow-wrap:anywhere]">{text}</div>
          </div>
          {next && (
            <div
              className={cn(part, "flex items-center justify-between gap-3")}
            >
              <span className="type-meta text-aomi-muted">{label}</span>
              <span className="font-medium">{next}</span>
            </div>
          )}
        </>
      ) : (
        (checked || next) && (
          <div className={part}>
            <Pair>
              {checked &&
                (value ? (
                  <Value
                    label={
                      <>
                        {last}, <When at={checked} inline />
                      </>
                    }
                  >
                    {value}
                  </Value>
                ) : (
                  <Value label={last}>
                    <When at={checked} />
                  </Value>
                ))}
              {next && <Value label={label}>{next}</Value>}
            </Pair>
          </div>
        )
      )}
    </div>
  );
}

export function ScheduleDetail({
  task,
  workflow,
  runs,
  ask,
}: {
  task: ScheduledThreadView;
  /** The latest saved version. The schedule may be pinned to an earlier one. */
  workflow?: Workflow;
  /** Recent runs with their steps, which a report's references resolve from. */
  runs: WorkflowRun[];
  ask: Ask;
}) {
  const { refresh } = useContext(ScheduledContext)!;
  const open = useOpenWorkflows();
  const close = () => open("schedules");
  const { workflows } = useAomi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [all, showAll] = useState(false);
  const { data, isError, refetch } = useDisplayQuery({
    resource: "scheduled",
    parameters: [
      "runs",
      task.id,
      task.last_run?.thread_id,
      task.last_run?.status,
    ],
    staleTime: 0,
    fetcher: (signal) => workflows.schedules.runs(task.id, { signal }),
  });
  // The runs list knows more of a recent run, such as its transactions.
  const history: AnyRun[] | undefined = (
    data ?? (task.last_run ? [task.last_run] : undefined)
  )?.map((run) => ({
    ...run,
    ...runs.find(({ thread_id }) => thread_id === run.thread_id),
  }));
  const waiting = history?.find(needsYou);
  const reason = stopReason(task);
  const title = runTitle(task.intent, task.workflow_run, workflow);
  const condition = task.kind === "condition";
  const outdated =
    workflow &&
    !!task.workflow_version &&
    task.workflow_version < workflow.version;
  // Another version may give the same input another token.
  const pinned = outdated ? undefined : workflow;
  const past = history?.filter((run) => run !== waiting);
  // A time schedule opens on what it last found.
  const latest = !condition ? past?.[0] : undefined;
  const result = latest && !runActive(latest) && runResult(latest);
  const earlier = result ? past!.slice(1) : past;
  const show = (run: { thread_id: string }) => open("runs", run.thread_id);
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
      refresh();
    } catch (e) {
      setError(workflowError(e));
    } finally {
      setBusy(false);
    }
  };
  const pause = (
    <AomiButton
      variant={task.paused ? "primary" : "secondary"}
      busy={busy}
      onClick={() =>
        void act(() =>
          workflows.schedules[task.paused ? "resume" : "pause"](task.id),
        )
      }
    >
      {task.paused ? (
        <PlayIcon className="size-4" />
      ) : (
        <PauseIcon className="size-4" />
      )}
      {task.paused ? "Resume" : "Pause"}
    </AomiButton>
  );
  if (all && history)
    return (
      <RecentRuns
        title={title}
        runs={history}
        workflow={workflow}
        depth={2}
        select={show}
        back={() => showAll(false)}
        close={close}
      />
    );
  return (
    <Dialog
      depth={1}
      title={title || "Schedule"}
      description={
        <span className="flex flex-wrap items-center gap-x-2">
          <State {...scheduleStatus(task)} />
          {!condition
            ? cadence(task)
            : task.action_kind === "notify"
              ? task.condition_recurring
                ? "Tells you every time"
                : "Tells you once"
              : repeats(task.condition_recurring, asksUntilAnswered(task))}
        </span>
      }
      leading={<Mark workflow={workflow} kind={task.action_kind} />}
      close={close}
      menu={
        <RemovalMenu
          subject="Schedule"
          description={
            <>
              <strong className="break-words">{task.intent}</strong> will stop.
              Past runs stay in Runs.
            </>
          }
          remove={async () => {
            try {
              if (!(await workflows.schedules.remove(task.id)).deleted)
                throw new Error();
            } catch {
              return "Couldn’t delete this schedule. Try again.";
            }
            refresh();
            close();
          }}
        />
      }
      actions={
        reason?.review ? (
          <AomiButton
            variant="primary"
            onClick={() =>
              ask(
                `Review my schedule “${title}” after its package update and save it again with`,
              )
            }
          >
            Review with Aomi
          </AomiButton>
        ) : (
          !task.retired && (
            <>
              {!task.paused && pause}
              {task.action_kind && (
                <AomiButton
                  onClick={() => ask(`Edit my schedule “${title}” with`)}
                >
                  <ChatCircleIcon className="size-4" /> Edit with Aomi
                </AomiButton>
              )}
              {task.paused && pause}
            </>
          )
        )
      }
    >
      {reason && <Notice tone="warning">{reason.text}</Notice>}
      {error && <Notice>{error}</Notice>}
      {waiting && <WaitingCard run={waiting} select={() => show(waiting)} />}
      {condition ? (
        <ConditionCard task={task} />
      ) : (
        (!task.retired || latest) && (
          <Pair>
            {!task.retired && (
              <Value label="Next run">
                {task.paused
                  ? paused
                  : task.next_run_at && <When at={task.next_run_at} due />}
              </Value>
            )}
            {latest && (
              <Value label="Last run">
                <When at={latest.started_at} />
              </Value>
            )}
          </Pair>
        )
      )}
      {result && (
        <OpenCard select={() => show(latest)}>
          <span className="mb-2 flex items-center gap-2">
            <State {...runState(latest)} />
            <span className="type-meta text-aomi-muted">Latest result</span>
          </span>
          <span className="line-clamp-4 font-medium [overflow-wrap:anywhere]">
            {result}
          </span>
        </OpenCard>
      )}
      {!earlier
        ? isError && <LoadState what="runs" failed retry={refetch} />
        : earlier.length > 0 && (
            <Section
              label={result ? "Earlier runs" : "Runs"}
              all={
                history!.length > SHOWN
                  ? { count: history!.length, open: () => showAll(true) }
                  : undefined
              }
            >
              <Rows>
                {earlier.slice(0, SHOWN).map((run) => (
                  <RunRow
                    key={run.thread_id}
                    run={run}
                    select={() => show(run)}
                  />
                ))}
              </Rows>
            </Section>
          )}
      <Facts>
        {workflow && (
          <Fact label="Workflow">
            <button
              type="button"
              className="hover:text-aomi-accent-strong focus-visible:ring-aomi-ring rounded-control inline-flex items-center gap-1.5 text-right outline-none focus-visible:ring-2"
              onClick={() => open("saved", workflow.id)}
            >
              {runTitle(workflow.name, task.workflow_run, workflow)}
              <CaretRightIcon size={14} className="text-aomi-muted shrink-0" />
            </button>
          </Fact>
        )}
        {outdated && (
          <Fact label="Version">
            v{task.workflow_version}, the latest is v{workflow.version}
          </Fact>
        )}
        <RunFields
          fields={task.inputs ?? {}}
          inputs={runOf(pinned, task.workflow_run)?.inputs}
        />
        {task.permission && task.permission !== "read" && (
          <Fact label="Signing">{permissionLabel(task.permission)}</Fact>
        )}
      </Facts>
      <Folds>
        {!task.workflow_id && task.inline_text && (
          <Disclosure
            title={
              task.action_kind === "notify"
                ? "View message"
                : "View instructions"
            }
          >
            <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">
              {task.inline_text}
            </p>
          </Disclosure>
        )}
        {task.condition_program && (
          <Disclosure title="View code">
            <ConditionProgram program={task.condition_program} />
          </Disclosure>
        )}
      </Folds>
    </Dialog>
  );
}
