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
  Dialog,
  useAskWorkflow,
  workflowError,
} from "./workflows";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { AomiButton } from "@/ui/aomi/button";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { StatusPill, Tag } from "@/ui/aomi/status-pill";
import { Segmented } from "@/ui/aomi/segmented";
import { ScheduledContext, type ScheduledViewProps } from "./frame";
import { cadence, localTime, permissionLabel, runOutcome } from "./model";

const filters = ["All", "Time", "Condition", "Finished"] as const;

function TaskStatus({ task }: { task: ScheduledThreadView }) {
  const run = task.last_run;
  const outcome = run && runOutcome(run);
  if (task.paused) return <StatusPill>Paused</StatusPill>;
  if (task.retired === "dead_lettered" || outcome === "failure")
    return <StatusPill tone="danger">Last run failed</StatusPill>;
  if (task.last_error)
    return (
      <StatusPill tone="danger">
        {task.kind === "condition" ? "Check failed" : "Schedule error"}
      </StatusPill>
    );
  if (task.retired === "expired") return <StatusPill>Expired</StatusPill>;
  if (run && !outcome)
    return (
      <StatusPill tone="warning">
        {run.status === "processing" ? "Running" : "Pending"}
      </StatusPill>
    );
  if (task.kind === "condition" && !task.retired)
    return <StatusPill tone="accent">Watching</StatusPill>;
  if (task.next_run_at != null)
    return (
      <StatusPill tone="accent">
        Next run {localTime(task.next_run_at)}
      </StatusPill>
    );
  if (outcome === "success")
    return <StatusPill tone="success">Report ready</StatusPill>;
  return <StatusPill>{task.retired ? "Finished" : "Scheduled"}</StatusPill>;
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
  const { open, close, refresh } = useContext(ScheduledContext)!;
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const task = tasks?.find((t) => t.id === id);
  const visible = (tasks ?? []).filter((t) => {
    if (t.manual) return false;
    switch (filter) {
      case "Time":
        return !t.retired && t.kind === "cron";
      case "Condition":
        return !t.retired && t.kind === "condition";
      case "Finished":
        return !!t.retired;
      default:
        return true;
    }
  });
  return (
    <div className="text-aomi-fg @container min-h-0 flex-1 overflow-y-auto">
      <div className="@lg:p-8 mx-auto flex max-w-[920px] flex-col gap-5 p-4">
        {!signedIn ? (
          <>
            <h2 className="type-title-page">Workflows</h2>
            <SignInPrompt />
            <AomiButton className="self-start" variant="ghost" onClick={close}>
              Back to chat
            </AomiButton>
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
            schedules={
              error ? (
                <Retry retry={refresh} />
              ) : !tasks && !id ? (
                <p role="status">Loading tasks…</p>
              ) : (
                <>
                  {id &&
                    (task ? (
                      <Dialog
                        title={task.intent || "Schedule"}
                        description={
                          task.kind === "condition"
                            ? "Condition schedule"
                            : "Time schedule"
                        }
                        close={() => open()}
                      >
                        <TaskDetail key={task.id} task={task} />
                      </Dialog>
                    ) : fetching ? (
                      <p role="status">Loading task…</p>
                    ) : (
                      <p>This task is no longer available.</p>
                    ))}
                  <div className="overflow-x-auto">
                    <Segmented
                      label="Scheduled tasks"
                      value={filter}
                      onChange={setFilter}
                      options={filters.map((value) => ({
                        value,
                        label: value,
                      }))}
                    />
                  </div>
                  {!visible.length ? (
                    <p className="text-aomi-muted type-row">
                      {tasks?.some((t) => !t.manual)
                        ? "No tasks match this filter."
                        : "No scheduled tasks yet. Ask Aomi in chat to schedule a task or watch a condition."}
                    </p>
                  ) : (
                    <ListGroup>
                      {visible.map((t) => (
                        <button
                          type="button"
                          className="hover:bg-aomi-surface w-full cursor-pointer text-left"
                          key={t.id}
                          onClick={() => open(t.id)}
                        >
                          <ListRow
                            title={t.intent || "Untitled task"}
                            description={
                              t.kind === "condition"
                                ? t.condition_summary ||
                                  (t.condition_recurring
                                    ? "Recurring condition"
                                    : "Condition")
                                : "Time · " + cadence(t.recurrence_seconds)
                            }
                            trailing={<TaskStatus task={t} />}
                          />
                        </button>
                      ))}
                    </ListGroup>
                  )}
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

function TaskDetail({ task }: { task: ScheduledThreadView }) {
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
        <TaskStatus task={task} />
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
      {task.workflow_id && (
        <div className="type-meta text-aomi-muted">
          <p>
            Workflow v{task.workflow_version} ·{" "}
            {permissionLabel(task.permission ?? "")}
          </p>
          {Object.entries(task.inputs ?? {}).map(([name, value]) => (
            <p className="break-words" key={name}>
              {name} · {value}
            </p>
          ))}
        </div>
      )}
      {latest && (
        <ListGroup>
          {runRow(latest, "Latest report")}
          <p className="type-row whitespace-pre-wrap break-words px-5 py-4">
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
              task.workflow_id + "@" + task.workflow_version,
            )
          }
        >
          View workflow
        </AomiButton>
      ) : (
        <>
          <h3 className="type-section">
            {task.action_kind === "notify"
              ? "Notification"
              : "Original instructions"}
          </h3>
          <p className="type-row whitespace-pre-wrap break-words">
            {task.inline_text ?? task.intent}
          </p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {task.action_kind && !task.retired && !removal && (
          <AomiButton onClick={() => ask("Edit schedule " + task.id + " to ")}>
            Edit with Aomi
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
          <div className="type-body whitespace-pre-wrap break-words">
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
