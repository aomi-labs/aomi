"use client";

import { useState } from "react";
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
import { ToolCard, pickRow } from "@/thread/tool-ui/tool-card";
import { AomiButton } from "@/ui/aomi/button";
import { ListGroup } from "@/ui/aomi/list-group";
import { StatusPill, statusTone, Tag } from "@/ui/aomi/status-pill";
import { Segmented } from "@/ui/aomi/segmented";
import { dataTable } from "@/ui/aomi/data-table";
import { cadence, localTime } from "./cards";

const filters = ["All", "Recurring", "Watches", "Finished"] as const;

function TaskStatus({ task }: { task: ScheduledThreadView }) {
  const status = task.last_run?.status;
  if (task.paused) return <StatusPill>Paused</StatusPill>;
  if (
    status === "failed" ||
    status === "interrupted" ||
    task.retired === "dead_lettered"
  )
    return <StatusPill tone="danger">Last run failed</StatusPill>;
  if (task.retired === "expired") return <StatusPill>Expired</StatusPill>;
  if (status === "processing" || status === "pending")
    return (
      <StatusPill tone="warning">
        {status === "processing" ? "Running" : "Pending"}
      </StatusPill>
    );
  if (task.kind === "condition" && !task.retired)
    return <StatusPill tone="accent">Watching</StatusPill>;
  if (task.next_run_at != null && !task.retired)
    return (
      <StatusPill tone="accent">
        Next run {localTime(task.next_run_at)}
      </StatusPill>
    );
  if (status === "complete")
    return <StatusPill tone="success">Report ready</StatusPill>;
  return <StatusPill>{task.retired ? "Finished" : "Scheduled"}</StatusPill>;
}

export function ScheduledView({
  tasks,
  loading,
  fetching = false,
  error,
  reload,
  id,
  run,
  open,
  close,
}: {
  tasks: ScheduledThreadView[];
  loading: boolean;
  fetching?: boolean;
  error: boolean;
  reload: () => void;
  id?: string;
  run?: string;
  open: (id?: string, run?: string) => void;
  close: () => void;
}) {
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const task = tasks.find((t) => t.id === id);
  const visible = tasks.filter((t) => {
    switch (filter) {
      case "Recurring":
        return !t.retired && !!t.recurrence_seconds && t.kind !== "condition";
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
      <div className="@lg:p-8 mx-auto flex max-w-3xl flex-col gap-5 p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="type-section">{run ? "Run thread" : "Scheduled"}</h2>
          <AomiButton
            variant="ghost"
            onClick={() => (run ? open(id) : id ? open() : close())}
          >
            {run ? "Back to task" : id ? "All tasks" : "Back to chat"}
          </AomiButton>
        </div>
        {run ? (
          <RunThread id={run} />
        ) : error ? (
          <Retry retry={reload} />
        ) : loading ? (
          <p role="status">Loading tasks…</p>
        ) : id ? (
          task ? (
            <TaskDetail
              key={task.id}
              task={task}
              openRun={(thread) => open(id, thread)}
              deleted={() => {
                reload();
                open();
              }}
            />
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
                {tasks.length
                  ? "No tasks match this filter."
                  : "No scheduled tasks yet. Ask Aomi in chat to schedule a task or watch a condition."}
              </p>
            ) : (
              <ListGroup>
                {visible.map((t) => (
                  <button
                    type="button"
                    className={pickRow}
                    key={t.id}
                    onClick={() => open(t.id)}
                  >
                    <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 flex-1 basis-48">
                        <span className="type-row block truncate">
                          {t.intent || "Untitled task"}
                        </span>
                        <span className="text-aomi-muted type-meta">
                          {t.kind === "condition"
                            ? t.condition_summary || "Condition watch"
                            : cadence(t.recurrence_seconds)}
                        </span>
                      </span>
                      <TaskStatus task={t} />
                    </span>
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

function TaskDetail({
  task,
  openRun,
  deleted,
}: {
  task: ScheduledThreadView;
  openRun: (id: string) => void;
  deleted: () => void;
}) {
  const { account } = useAomiRuntime();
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
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="type-section line-clamp-2 break-words">{task.intent}</h3>
        <TaskStatus task={task} />
      </div>
      {task.condition_summary && (
        <p className="text-aomi-muted type-meta">
          Condition: {task.condition_summary}
        </p>
      )}
      {latest && (
        <ToolCard
          title="Latest report"
          description={localTime(latest.started_at)}
          aside={<RunStatus run={latest} />}
          footer={
            <AomiButton onClick={() => openRun(latest.thread_id)}>
              Open run
            </AomiButton>
          }
        >
          <p className="type-row whitespace-pre-wrap break-words px-5 pb-4">
            {latest.summary || "No summary available."}
          </p>
        </ToolCard>
      )}
      <h3 className="type-section">Run history</h3>
      {isError ? (
        <Retry retry={refetch} />
      ) : !data ? (
        <p role="status">Loading runs…</p>
      ) : !data.length ? (
        <p className="text-aomi-muted">No runs yet.</p>
      ) : (
        <div className={dataTable.frame}>
          <table className={dataTable.table} aria-label="Run history">
            <thead className={dataTable.head}>
              <tr>
                {["Time", "Status", "Duration", "Open"].map((label) => (
                  <th key={label} className={dataTable.th}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={dataTable.body}>
              {data.map((run) => (
                <tr key={run.thread_id} className={dataTable.row}>
                  <td className={dataTable.td}>{localTime(run.started_at)}</td>
                  <td className={dataTable.td}>
                    <RunStatus run={run} />
                  </td>
                  <td className={dataTable.td}>
                    {run.status === "processing" || run.status === "pending"
                      ? "—"
                      : `${Math.max(0, run.last_active_at - run.started_at)}s`}
                  </td>
                  <td className={dataTable.td}>
                    <AomiButton
                      size="sm"
                      onClick={() => openRun(run.thread_id)}
                    >
                      Open
                    </AomiButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3 className="type-section">Original instructions</h3>
      <p className="type-row whitespace-pre-wrap break-words">{task.intent}</p>
      <div className="flex flex-wrap items-center gap-2">
        {["Run now", "Pause", "Edit"].map((label) => (
          <span key={label} title={`${label} isn’t available yet`}>
            <AomiButton disabled>{label}</AomiButton>
          </span>
        ))}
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
                deleted();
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

function RunStatus({ run }: { run: ScheduledRun }) {
  return (
    <StatusPill
      tone={run.status === "complete" ? "success" : statusTone(run.status)}
    >
      {run.status}
    </StatusPill>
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
        signal.throwIfAborted();
        const page = await cache.aomi.raw.agent.poll(id, { cursor });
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
