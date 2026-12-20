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
import { ReportMarkdown } from "@/thread/markdown-text";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { AomiButton } from "@/ui/aomi/button";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { StatusPill, Tag } from "@/ui/aomi/status-pill";
import { Segmented } from "@/ui/aomi/segmented";
import { cadence, localTime, runOutcome, taskTitle } from "./model";
import { ScheduledContext, type ScheduledViewProps } from "./frame";

const filters = ["All", "Recurring", "Watches", "Finished"] as const;

function TaskStatus({ task }: { task: ScheduledThreadView }) {
  const run = task.last_run;
  const outcome = run && runOutcome(run);
  if (task.paused) return <StatusPill>Paused</StatusPill>;
  if (task.retired === "dead_lettered" || outcome === "failure")
    return <StatusPill tone="danger">Last run failed</StatusPill>;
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
        Sign in to see your scheduled tasks, watches, and reports.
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
}: ScheduledViewProps) {
  const { open, close, refresh } = useContext(ScheduledContext)!;
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const task = tasks?.find((t) => t.id === id);
  const visible = (tasks ?? []).filter((t) => {
    switch (filter) {
      case "Recurring":
        return !t.retired && t.kind === "cron" && !!t.recurrence_seconds;
      case "Watches":
        return !t.retired && t.kind === "condition";
      case "Finished":
        return !!t.retired;
      default:
        return true;
    }
  });
  return (
    <div className="text-aomi-fg min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 p-4 @lg:p-8">
        <div className="flex items-center justify-between gap-3">
          <h2 className="type-section">
            {run ? "Run thread" : id ? "Task details" : "Scheduled tasks"}
          </h2>
          <AomiButton
            variant="ghost"
            onClick={() => (run ? open(id) : id ? open() : close())}
          >
            {run ? "Back to task" : id ? "All tasks" : "Back to chat"}
          </AomiButton>
        </div>
        {!signedIn ? (
          <SignInPrompt />
        ) : run ? (
          <RunThread id={run} />
        ) : error ? (
          <Retry retry={refresh} />
        ) : !tasks && !id ? (
          <p role="status">Loading tasks…</p>
        ) : id ? (
          task ? (
            <TaskDetail key={task.id} task={task} />
          ) : fetching ? (
            <p role="status">Loading task…</p>
          ) : (
            <p>This task is no longer available.</p>
          )
        ) : (
          <>
            <div className="overflow-x-auto">
              <Segmented
                label="Scheduled tasks"
                value={filter}
                onChange={setFilter}
                options={filters.map((value) => ({ value, label: value }))}
              />
            </div>
            {!visible.length ? (
              <p className="text-aomi-muted type-row">
                {tasks?.length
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
                      title={taskTitle(t.intent)}
                      description={
                        t.kind === "condition"
                          ? t.condition_summary || "Condition watch"
                          : cadence(t.recurrence_seconds)
                      }
                      trailing={<TaskStatus task={t} />}
                    />
                  </button>
                ))}
              </ListGroup>
            )}
          </>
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
  const { account, events } = useAomiRuntime();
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
  const report = events.find(
    (event) =>
      event.type === "spawned_thread_completed" &&
      event.cron_job_id === task.id &&
      event.child_thread_id === latest?.thread_id,
  );
  // The account API previews only the first 280 characters. Use the complete
  // report when this task's origin chat is already loaded.
  const summary = latest?.summary;
  const text =
    (report?.type === "spawned_thread_completed" && report.final_text) ||
    (summary && Array.from(summary).length === 280 ? summary + "…" : summary);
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
        <h3 className="type-section line-clamp-2 break-words">
          {taskTitle(task.intent)}
        </h3>
        <TaskStatus task={task} />
      </div>
      {task.condition_summary && (
        <p className="text-aomi-muted type-meta">
          Condition: {task.condition_summary}
        </p>
      )}
      {latest && (
        <ListGroup>
          {runRow(latest, "Latest report")}
          <div className="type-body px-5 py-4 break-words">
            {text ? <ReportMarkdown text={text} /> : "No summary available."}
          </div>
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
      <h3 className="type-section">Original instructions</h3>
      <p className="type-row break-words whitespace-pre-wrap">{task.intent}</p>
      <div className="flex flex-wrap items-center gap-2">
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

function RunText({ text, role }: { text: string; role: string }) {
  return role === "assistant" ? (
    <ReportMarkdown text={text} />
  ) : (
    <p className="whitespace-pre-wrap">{text}</p>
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
          <div className="type-body break-words">
            {typeof message.content === "string" ? (
              <RunText role={message.role} text={message.content} />
            ) : (
              message.content.map((part, index) =>
                part.type === "text" ? (
                  <RunText key={index} role={message.role} text={part.text} />
                ) : part.type === "tool-call" ? (
                  <Tag key={part.toolCallId}>{part.toolName}</Tag>
                ) : null,
              )
            )}
          </div>
        </section>
      ))}
    </>
  );
}
