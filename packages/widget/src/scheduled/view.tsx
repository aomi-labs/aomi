"use client";

import { useContext, useState } from "react";
import type {
  Event,
  ScheduledThreadView,
  ScheduledRun,
} from "@aomi-labs/client";
import {
  useAomiDisplayCache,
  useAomiRuntime,
  useDisplayQuery,
  projectAssistantMessages,
} from "@aomi-labs/react";
import { Hub } from "./hub";
import {
  ConditionProgram,
  Mark,
  Dialog,
  useAskWorkflow,
  workflowError,
} from "./workflows";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { AomiButton } from "@/ui/aomi/button";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { StatusPill, Tag } from "@/ui/aomi/status-pill";
import { WorkflowLedger, State, type StateLabel } from "./ledger";
import { RunDetails } from "./run-details";
import { ClockIcon, ChatCircleIcon, PulseIcon } from "@/icons/ui-icons";
import { ScheduledContext, type ScheduledViewProps } from "./frame";
import { cadence, localTime, runOutcome } from "./model";

function taskStatus(task: ScheduledThreadView): StateLabel {
  const run = task.last_run;
  const outcome = run && runOutcome(run);
  if (task.paused) return { label: "Paused" };
  if (task.retired === "dead_lettered" || outcome === "failure")
    return { label: "Last run failed", tone: "danger" };
  if (task.last_error)
    return {
      label: task.kind === "condition" ? "Check failed" : "Schedule error",
      tone: "danger",
    };
  if (task.retired === "expired") return { label: "Expired" };
  if (run && !outcome)
    return {
      label: run.status === "processing" ? "Running" : "Pending",
      tone: "warning",
    };
  if (task.kind === "condition" && !task.retired)
    return { label: "Watching", tone: "accent" };
  if (task.next_run_at != null) return { label: "Scheduled", tone: "accent" };
  if (outcome === "success") return { label: "Report ready", tone: "success" };
  return { label: task.retired ? "Finished" : "Scheduled" };
}

function SignInPrompt() {
  const { openPicker } = useWalletPicker();
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-aomi-muted type-row">
        Sign in to manage your private workflows, schedules and runs.
      </p>
      <AomiButton onClick={() => openPicker()}>Sign in</AomiButton>
    </div>
  );
}

export function ScheduledView({
  signedIn,
  tasks,
  fetching,
  error,
  id,
  run,
  owner,
  workflow,
}: ScheduledViewProps) {
  const { open, refresh } = useContext(ScheduledContext)!;
  const task = tasks?.find((t) => t.id === id);
  return (
    <div className="text-aomi-fg @container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[920px] flex-col gap-5 p-4 @lg:p-8">
        {!signedIn ? (
          <>
            <h2 className="type-title-page">Workflows</h2>
            <SignInPrompt />
          </>
        ) : (
          <Hub
            key={owner}
            page={{
              signedIn,
              tasks,
              fetching,
              error,
              id,
              run,
              owner,
              workflow,
            }}
            runThread={(id) => <RunThread id={id} />}
            scheduleDetail={
              !error && id && task
                ? (items) => (
                    <Dialog
                      depth={1}
                      leading={<Mark name={task.intent} />}
                      title={task.intent || "Schedule"}
                      description={
                        task.kind === "condition"
                          ? "Condition schedule"
                          : "Time schedule"
                      }
                      close={() => open()}
                    >
                      <TaskDetail
                        key={task.id}
                        task={task}
                        currentVersion={
                          items.find((w) => w.id === task.workflow_id)?.version
                        }
                      />
                    </Dialog>
                  )
                : null
            }
            schedules={
              error ? (
                <Retry retry={refresh} />
              ) : !tasks && !id ? (
                <p role="status">Loading tasks…</p>
              ) : (
                <>
                  {id &&
                    !task &&
                    (fetching ? (
                      <p role="status">Loading task…</p>
                    ) : (
                      <p>This task is no longer available.</p>
                    ))}
                  <WorkflowLedger
                    kind="schedules"
                    filters={["Time", "Condition", "Paused", "Finished"]}
                    rows={(tasks ?? [])
                      .filter((t) => !t.manual)
                      .map((t) => {
                        const condition = t.kind === "condition";
                        const source = condition ? "Condition" : "Time";
                        return {
                          id: t.id,
                          name: t.intent || "Untitled task",
                          source,
                          icon: condition ? (
                            <PulseIcon size={16} />
                          ) : (
                            <ClockIcon size={16} />
                          ),
                          description: condition
                            ? t.condition_summary ||
                              (t.condition_recurring
                                ? "Recurring condition"
                                : "Condition")
                            : cadence(t.recurrence_seconds) || "Once",
                          time:
                            t.next_run_at && !t.paused && !t.retired
                              ? localTime(t.next_run_at)
                              : "—",
                          status: taskStatus(t),
                          filters: t.retired
                            ? ["Finished"]
                            : t.paused
                              ? [source, "Paused"]
                              : [source],
                          open: () => open(t.id),
                        };
                      })}
                    empty="No scheduled tasks yet. Ask Aomi in chat to schedule a task or watch a condition."
                  />
                </>
              )
            }
          />
        )}
      </div>
    </div>
  );
}

function Retry({ retry }: { retry: () => void }) {
  return (
    <div role="alert">
      Couldn’t load this data. <AomiButton onClick={retry}>Retry</AomiButton>
    </div>
  );
}

function TaskDetail({
  task,
  currentVersion,
}: {
  task: ScheduledThreadView;
  currentVersion?: number;
}) {
  const outdated =
    !!currentVersion &&
    !!task.workflow_version &&
    task.workflow_version < currentVersion;
  const { open, refresh } = useContext(ScheduledContext)!;
  const { account } = useAomiRuntime();
  const { ask, failure } = useAskWorkflow();
  const [toggle, toggling] = useState("");
  const [removal, setRemoval] = useState<"confirm" | "busy" | "failed">();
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
  const latest = data?.[0] ?? task.last_run;
  function runRow(run: ScheduledRun, title?: string) {
    const time = localTime(run.started_at);
    const outcome = runOutcome(run);
    const tone = outcome === "failure" ? "danger" : (outcome ?? "warning");
    const duration = outcome
      ? `${Math.max(0, run.last_active_at - run.started_at)}s`
      : "—";
    return (
      <ListRow
        key={run.thread_id}
        title={title ?? time}
        description={title ? time : duration}
        trailing={
          <>
            <StatusPill tone={tone}>{run.status}</StatusPill>
            <AomiButton size="sm" onClick={() => open(task.id, run.thread_id)}>
              {title ? "Open run" : "Open"}
            </AomiButton>
          </>
        }
      />
    );
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <State {...taskStatus(task)} />
        {task.next_run_at != null && !task.paused && !task.retired && (
          <span className="type-meta text-aomi-muted">
            {task.kind === "condition" ? "Next check" : "Next run"}{" "}
            {localTime(task.next_run_at)}
          </span>
        )}
      </div>
      {task.condition_summary && (
        <p className="text-aomi-muted type-meta">
          Condition: {task.condition_summary}
        </p>
      )}
      {task.condition_program && (
        <>
          <p className="type-meta text-aomi-muted">
            {task.condition_recurring
              ? "Recurring · Re-arms after a false check"
              : "Once · Runs on the first true check"}
          </p>
          <ConditionProgram program={task.condition_program} />
        </>
      )}
      {task.last_error && (
        <p role="alert" className="text-aomi-danger type-meta break-words">
          {task.last_error}
        </p>
      )}
      {outdated && (
        <p className="text-aomi-muted type-row">
          This schedule uses v{task.workflow_version}. Saving v{currentVersion}{" "}
          kept the existing schedule on its reviewed version.
        </p>
      )}
      {task.workflow_id && <RunDetails data={task} />}
      {latest && (
        <ListGroup>
          {runRow(latest, "Latest report")}
          <p className="type-row px-5 py-4 break-words whitespace-pre-wrap">
            {latest.summary || "No summary available."}
          </p>
        </ListGroup>
      )}
      <h3 className="type-section">Run history</h3>
      {isError ? (
        <Retry retry={refetch} />
      ) : !data ? (
        <p role="status">Loading runs…</p>
      ) : !data.length ? (
        <p className="text-aomi-muted">No runs yet.</p>
      ) : (
        <ListGroup aria-label="Run history">
          {data.map((run) => runRow(run))}
        </ListGroup>
      )}
      {task.workflow_id ? (
        <AomiButton
          onClick={() =>
            open(
              undefined,
              undefined,
              task.workflow_id +
                "@" +
                (currentVersion ?? task.workflow_version),
            )
          }
        >
          {outdated ? "View latest workflow" : "View workflow"}
        </AomiButton>
      ) : (
        <>
          <h3 className="type-section">
            {task.action_kind === "notify"
              ? "Notification"
              : "Original instructions"}
          </h3>
          <p className="type-row break-words whitespace-pre-wrap">
            {task.inline_text ?? task.intent}
          </p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {task.action_kind && !task.retired && !removal && (
          <AomiButton
            variant="primary"
            onClick={() => ask("Edit schedule " + task.id + " to ")}
          >
            <ChatCircleIcon />
            Ask Aomi
          </AomiButton>
        )}
        {failure && <p role="alert">Couldn’t open chat. Try again.</p>}
        {!task.retired && !removal && (
          <AomiButton
            disabled={toggle === "busy"}
            onClick={async () => {
              toggling("busy");
              try {
                await account.pauseScheduled(task.id, !task.paused);
                refresh();
                open();
              } catch (e) {
                toggling(workflowError(e));
              }
            }}
          >
            {task.paused ? "Resume" : "Pause"}
          </AomiButton>
        )}
        {toggle && toggle !== "busy" && <p role="alert">{toggle}</p>}
        {removal && (
          <AomiButton
            disabled={removal === "busy"}
            onClick={() => setRemoval(undefined)}
          >
            Cancel
          </AomiButton>
        )}
        <AomiButton
          variant={removal ? "danger-fill" : "danger"}
          disabled={removal === "busy"}
          onClick={async () => {
            if (!removal) {
              setRemoval("confirm");
              return;
            }
            setRemoval("busy");
            try {
              if ((await account.deleteScheduled(task.id)).deleted) {
                refresh();
                open();
                return;
              }
            } catch {
              /* Keep the task available for retry. */
            }
            setRemoval("failed");
          }}
        >
          {removal === "busy"
            ? "Deleting…"
            : removal
              ? "Confirm delete"
              : "Delete"}
        </AomiButton>
      </div>
      {removal === "failed" && (
        <p role="alert">Couldn’t delete this task. Try again.</p>
      )}
    </>
  );
}

function RunThread({ id }: { id: string }) {
  const cache = useAomiDisplayCache();
  const { data, isError, refetch } = useDisplayQuery({
    resource: "scheduled",
    parameters: ["thread", id],
    staleTime: 0,
    fetcher: async (signal) => {
      if (!cache?.aomi) throw new Error("Missing runtime");
      const events: Event[] = [];
      let cursor: string | undefined;
      do {
        const page = await cache.aomi.raw.agent.poll(id, { cursor, signal });
        if (page.session_id !== id || (page.has_more && page.cursor === cursor))
          throw new Error("Invalid run history");
        events.push(...page.events);
        cursor = page.has_more ? page.cursor : undefined;
      } while (cursor);
      return projectAssistantMessages(events);
    },
  });
  if (isError) return <Retry retry={refetch} />;
  if (!data) return <p role="status">Loading run…</p>;
  return (
    <>
      <div>
        <Tag>Read only</Tag>
      </div>
      {!data.length && <p>No messages yet.</p>}
      {data.map((message) => (
        <section key={message.id} className="flex flex-col gap-2">
          <h3 className="text-aomi-muted type-meta">
            {message.role === "user" ? "Instructions" : "Aomi"}
          </h3>
          <div className="type-body break-words whitespace-pre-wrap">
            {typeof message.content === "string"
              ? message.content
              : message.content.map((part, index) =>
                  part.type === "text" ? (
                    <p key={index}>{part.text}</p>
                  ) : part.type === "tool-call" ? (
                    <Tag key={part.toolCallId}>{part.toolName}</Tag>
                  ) : null,
                )}
          </div>
        </section>
      ))}
    </>
  );
}
