"use client";

import { Notice } from "@/ui/aomi/notice";
import { useContext, useState } from "react";
import {
  runNeedsDecision,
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
  WarningCircleIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { Fact } from "@/ui/aomi/fact";
import { workflowError, type Ask } from "./ask";
import {
  ClampedText,
  ConditionProgram,
  Dialog,
  Disclosure,
  Facts,
  Folds,
  Plan,
  PlanStep,
  Section,
  Statement,
} from "./dialog";
import { ScheduledContext, useOpenWorkflows } from "./frame";
import { State } from "./ledger";
import { LoadState } from "./load-state";
import { KindIcon, Mark } from "./mark";
import {
  cadence,
  packageChanged,
  permissionLabel,
  runOf,
  runTitle,
} from "./model";
import { repeats, TriggerIcon, whenCondition } from "./plan";
import { Report, RunRow } from "./receipt";
import { RemovalMenu } from "./removal-menu";
import { RunFields } from "./run-details";
import { scheduleStatus } from "./schedules";
import { When } from "./when";

const SHOWN = 5;

/** The stored reason, or for a package release what to do about it. */
function stopReason(task: ScheduledThreadView) {
  if (!task.last_error) return;
  if (!packageChanged(task)) return { text: task.last_error, review: false };
  return {
    text: `${task.paused ? "Paused" : "Stopped"} because a package it uses was updated. Review and save it again.`,
    review: true,
  };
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
  const history = data ?? (task.last_run ? [task.last_run] : undefined);
  const latest = history?.[0];
  const waiting = history?.find(runNeedsDecision);
  const preparing = latest?.status === "review" ? latest : undefined;
  const reason = stopReason(task);
  const title = runTitle(task.intent, task.workflow_run, workflow);
  const condition = task.kind === "condition";
  const outdated =
    workflow &&
    !!task.workflow_version &&
    task.workflow_version < workflow.version;
  // Another version may give the same input another token.
  const pinned = outdated ? undefined : workflow;
  const next = !task.paused && !task.retired && task.next_run_at;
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
  const primary = waiting ? (
    <AomiButton variant="primary" onClick={() => show(waiting)}>
      Review transaction
    </AomiButton>
  ) : reason?.review ? (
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
    preparing && (
      <AomiButton
        variant="primary"
        busy={busy}
        onClick={() =>
          void act(async () => {
            await workflows.runs.prepare(preparing.thread_id);
            show(preparing);
          })
        }
      >
        Prepare
      </AomiButton>
    )
  );
  const edit = !task.retired && task.action_kind && !reason?.review && (
    <AomiButton onClick={() => ask(`Edit my schedule “${title}” with`)}>
      <ChatCircleIcon size={16} /> Edit with Aomi
    </AomiButton>
  );
  const report =
    latest &&
    latest.status !== "review" &&
    !runNeedsDecision(latest) &&
    latest.summary &&
    latest.summary !== task.inline_text &&
    (runs.find((run) => run.thread_id === latest.thread_id) ?? latest);
  return (
    <Dialog
      depth={1}
      title={title || "Schedule"}
      description={
        <span className="flex flex-wrap items-center gap-x-2">
          <State {...scheduleStatus(task)} />
          {!condition && (cadence(task) ?? "Once")}
        </span>
      }
      leading={<Mark workflow={workflow} kind={task.action_kind} />}
      close={close}
      menu={
        <RemovalMenu
          subject="Schedule"
          items={
            task.retired
              ? []
              : [
                  {
                    label: task.paused ? "Resume" : "Pause",
                    icon: task.paused ? PlayIcon : PauseIcon,
                    onSelect: () =>
                      act(() =>
                        workflows.schedules[task.paused ? "resume" : "pause"](
                          task.id,
                        ),
                      ),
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
        (edit || primary) && (
          <>
            {edit}
            {primary}
          </>
        )
      }
    >
      {reason && <Notice tone="warning">{reason.text}</Notice>}
      {error && <Notice>{error}</Notice>}
      <Plan>
        {condition && (
          <PlanStep label="Starts" icon={<TriggerIcon kind={task.kind} />}>
            <Statement detail={repeats(task.condition_recurring)}>
              {whenCondition(task.condition_summary)}
            </Statement>
          </PlanStep>
        )}
        <PlanStep
          icon={<KindIcon kind={task.action_kind} size={16} />}
          label={
            task.action_kind === "notify"
              ? "Tells you"
              : task.workflow_id
                ? "Runs"
                : "Asks Aomi to"
          }
        >
          <Statement
            detail={
              outdated &&
              `Uses v${task.workflow_version}, the latest is v${workflow.version}`
            }
          >
            {!task.workflow_id ? (
              <ClampedText>{task.inline_text ?? task.intent}</ClampedText>
            ) : workflow ? (
              <button
                type="button"
                className="hover:text-aomi-accent-strong text-left"
                onClick={() => open("saved", workflow.id)}
              >
                {runTitle(workflow.name, task.workflow_run, workflow)}{" "}
                <CaretRightIcon size={14} className="inline align-[-0.1em]" />
              </button>
            ) : (
              task.intent
            )}
          </Statement>
        </PlanStep>
      </Plan>
      <Facts>
        {condition && task.last_checked_at && (
          <Fact label="Last check">
            {task.last_observed && (
              <span className="tabular-nums">{task.last_observed} ·</span>
            )}
            <When at={task.last_checked_at} />
          </Fact>
        )}
        {next && (
          <Fact
            label={
              !condition
                ? "Next run"
                : task.last_checked_at
                  ? "Next check"
                  : "First check"
            }
          >
            <When at={next} due />
          </Fact>
        )}
        {task.permission && task.permission !== "read" && (
          <Fact label="Signing">{permissionLabel(task.permission)}</Fact>
        )}
        <RunFields
          fields={task.inputs ?? {}}
          inputs={runOf(pinned, task.workflow_run)?.inputs}
        />
      </Facts>
      <Section label="History">
        {!history ? (
          <LoadState what="runs" failed={isError} retry={refetch} />
        ) : !latest ? (
          <p>No runs yet</p>
        ) : (
          <>
            {(all ? history : history.slice(0, SHOWN)).map((run) => (
              <div key={run.thread_id}>
                <RunRow run={run} select={() => show(run)} />
                {run === latest && report && (
                  <div className="pb-2.5">
                    <Report run={report} />
                  </div>
                )}
              </div>
            ))}
            {!all && history.length > SHOWN && (
              <AomiButton
                variant="ghost"
                size="sm"
                className="-ml-2.5"
                onClick={() => showAll(true)}
              >
                Show all {history.length}
              </AomiButton>
            )}
          </>
        )}
      </Section>
      {task.condition_program && (
        <Folds>
          <Disclosure title="View code">
            <ConditionProgram program={task.condition_program} />
          </Disclosure>
        </Folds>
      )}
    </Dialog>
  );
}
