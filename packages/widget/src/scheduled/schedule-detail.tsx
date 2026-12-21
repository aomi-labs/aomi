"use client";

import { useContext, useState } from "react";
import type {
  ScheduledThreadView,
  Workflow,
  WorkflowRun,
} from "@aomi-labs/client";
import { packageName } from "@aomi-labs/client/trace";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
import {
  ArrowUpRightIcon,
  ChatCircleIcon,
  PauseIcon,
  PlayIcon,
  WarningCircleIcon,
} from "@/icons/ui-icons";
import { useTraceAttribution } from "@/thread/trace-attribution";
import { AomiButton } from "@/ui/aomi/button";
import { Fact } from "@/ui/aomi/fact";
import { workflowError, type Ask } from "./ask";
import { ConditionProgram, Dialog, Disclosure } from "./dialog";
import { ScheduledContext } from "./frame";
import { LoadState } from "./load-state";
import { KindIcon, Mark } from "./mark";
import { cadence, permissionLabel, requiresDecision } from "./model";
import { PackageNames, Plan, PlanRow, repeats, whenCondition } from "./plan";
import { Report, RunRow } from "./receipt";
import { RemovalMenu } from "./removal-menu";
import { RunFields } from "./run-details";
import { scheduleStatus } from "./schedules";
import { When } from "./when";

const SHOWN = 5;

/** The stored reason, or for a package release what to do about it. */
function useStopReason(task: ScheduledThreadView) {
  const { packages } = useTraceAttribution();
  if (!task.last_error) return;
  if (!/package.* (?:changed|updated)/i.test(task.last_error))
    return { text: task.last_error, review: false };
  const ids = task.condition_packages ?? [];
  const name =
    ids.length === 1
      ? (packages?.find((item) => item.id === ids[0])?.label ??
        packageName(ids[0]!))
      : "a package it uses";
  return {
    text: `${task.paused ? "Paused" : "Stopped"} because ${name} was updated. Review and save it again.`,
    review: true,
  };
}

function Timing({ task }: { task: ScheduledThreadView }) {
  const condition = task.kind === "condition";
  const next = !task.paused && !task.retired && task.next_run_at;
  const checked = condition && task.last_checked_at;
  if (!checked && !next) return null;
  return (
    <p className="type-meta text-aomi-muted -mt-1">
      {checked && (
        <>
          Last check <When at={checked} inline />
          {task.last_observed && (
            <>
              :{" "}
              <span className="text-aomi-fg tabular-nums">
                {task.last_observed}
              </span>
            </>
          )}
        </>
      )}
      {checked && next ? " · " : null}
      {next && (
        <>
          {checked ? "Next" : condition ? "First check" : "Next run"}{" "}
          <When at={next} due inline />
        </>
      )}
    </p>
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
  const { open, refresh } = useContext(ScheduledContext)!;
  const { account } = useAomiRuntime();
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
    fetcher: async (signal) =>
      (await account.listScheduledRuns(task.id, signal)).runs,
  });
  const history = data ?? (task.last_run ? [task.last_run] : undefined);
  const latest = history?.[0];
  const waiting = history?.find(requiresDecision);
  const preparing = latest?.status === "review" ? latest : undefined;
  const reason = useStopReason(task);
  const condition = task.kind === "condition";
  const outdated =
    workflow &&
    !!task.workflow_version &&
    task.workflow_version < workflow.version;
  const note = [
    task.permission &&
      task.permission !== "read" &&
      permissionLabel(task.permission),
    outdated &&
      `Uses v${task.workflow_version}, the latest is v${workflow.version}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const show = (run: { thread_id: string }) => open(task.id, run.thread_id);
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
  const primary = waiting ? (
    <AomiButton variant="primary" onClick={() => show(waiting)}>
      Review transaction
    </AomiButton>
  ) : reason?.review ? (
    <AomiButton
      variant="primary"
      onClick={() =>
        ask(
          `Review my schedule “${task.intent}” after its package update and save it again with`,
        )
      }
    >
      Review with Aomi
    </AomiButton>
  ) : (
    preparing && (
      <AomiButton
        variant="primary"
        disabled={busy}
        onClick={() =>
          void act(async () => {
            await account.prepareWorkflowRun(preparing.thread_id);
            show(preparing);
          })
        }
      >
        {busy ? "Starting…" : "Prepare"}
      </AomiButton>
    )
  );
  const report =
    latest &&
    latest.status !== "review" &&
    !requiresDecision(latest) &&
    latest.summary !== task.inline_text &&
    (runs.find((run) => run.thread_id === latest.thread_id) ?? latest);
  return (
    <Dialog
      depth={1}
      title={task.intent || "Schedule"}
      description={scheduleStatus(task).label}
      leading={
        <Mark
          workflow={workflow}
          packages={task.workflow_id ? undefined : task.condition_packages}
          kind={task.action_kind}
        />
      }
      close={() => open()}
      menu={
        <RemovalMenu
          subject="Schedule"
          verb="Delete"
          items={
            task.retired
              ? []
              : [
                  {
                    label: task.paused ? "Resume" : "Pause",
                    icon: task.paused ? PlayIcon : PauseIcon,
                    onSelect: () =>
                      act(() => account.pauseScheduled(task.id, !task.paused)),
                  },
                ]
          }
          description={
            <>
              <strong className="break-words">{task.intent}</strong> will stop.
              Past runs stay in Runs.
            </>
          }
          remove={async () => {
            try {
              if (!(await account.deleteScheduled(task.id)).deleted)
                throw new Error();
            } catch {
              return "Couldn’t delete this schedule. Try again.";
            }
            refresh();
            open();
          }}
        />
      }
      actions={
        <>
          {!task.retired && task.action_kind && !reason?.review ? (
            <AomiButton
              onClick={() => ask(`Edit my schedule “${task.intent}” with`)}
            >
              <ChatCircleIcon size={16} /> Edit with Aomi
            </AomiButton>
          ) : (
            <span />
          )}
          {primary || <AomiButton onClick={() => open()}>Done</AomiButton>}
        </>
      }
    >
      {reason && (
        <p
          role="alert"
          className="bg-aomi-warning-tint text-aomi-warning-ink rounded-control flex items-start gap-2 px-3 py-2.5 [overflow-wrap:anywhere]"
        >
          <WarningCircleIcon className="mt-0.5 size-4 shrink-0" />
          {reason.text}
        </p>
      )}
      {error && (
        <p role="alert" className="text-aomi-danger">
          {error}
        </p>
      )}
      <Plan
        kind={task.kind}
        title={
          condition
            ? whenCondition(task.condition_summary)
            : (cadence(task) ?? "Once")
        }
        detail={condition && repeats(task.condition_recurring)}
      >
        <PlanRow icon={<KindIcon kind={task.action_kind} size={18} />}>
          {task.workflow_id ? (
            <button
              type="button"
              className="hover:text-aomi-accent-strong flex w-full items-center gap-2 text-left font-medium disabled:pointer-events-none"
              disabled={!workflow}
              onClick={() =>
                open(
                  undefined,
                  undefined,
                  task.workflow_id + "@" + workflow!.version,
                )
              }
            >
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                Run {workflow?.name ?? task.intent}
              </span>
              {workflow && <ArrowUpRightIcon size={14} />}
            </button>
          ) : (
            <p className="max-h-40 overflow-y-auto leading-relaxed break-words whitespace-pre-wrap">
              {task.inline_text ?? task.intent}
            </p>
          )}
          {note && <p className="type-meta text-aomi-muted mt-0.5">{note}</p>}
        </PlanRow>
      </Plan>
      <Timing task={task} />
      {!!Object.keys(task.inputs ?? {}).length && (
        <div>
          <RunFields fields={task.inputs!} inputs={workflow?.inputs} />
        </div>
      )}
      <section>
        <h3 className="type-meta text-aomi-muted mb-1">Runs</h3>
        {!history ? (
          <LoadState what="runs" failed={isError} retry={refetch} />
        ) : !latest ? (
          <p className="text-aomi-muted py-1">No runs yet.</p>
        ) : (
          <div className="-mx-2">
            {(all ? history : history.slice(0, SHOWN)).map((run) => (
              <div key={run.thread_id}>
                <RunRow run={run} select={() => show(run)} />
                {run === latest && report && (
                  <div className="border-aomi-border-soft mt-1 mb-2 ml-2 border-l-2 pl-3">
                    <Report run={report} />
                  </div>
                )}
              </div>
            ))}
            {!all && history.length > SHOWN && (
              <AomiButton
                variant="ghost"
                size="sm"
                onClick={() => showAll(true)}
              >
                Show all {history.length}
              </AomiButton>
            )}
          </div>
        )}
      </section>
      {task.condition_program && (
        <Disclosure title="View code">
          <ConditionProgram program={task.condition_program} />
          {!!task.condition_packages?.length && (
            <Fact label="Packages">
              <PackageNames ids={task.condition_packages} />
            </Fact>
          )}
        </Disclosure>
      )}
    </Dialog>
  );
}
