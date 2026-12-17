"use client";
import { lazy, Suspense, useContext, useEffect, useState } from "react";
import type {
  Workflow,
  WorkflowRun,
  ScheduledThreadView,
} from "@aomi-labs/client";
import { AomiButton } from "@/ui/aomi/button";
import { AomiMark } from "@/ui/aomi-mark";
import { StatusPill } from "@/ui/aomi/status-pill";
import {
  CaretRightIcon,
  CheckCircleIcon,
  ClockIcon,
  PencilSimpleIcon,
  WarningCircleIcon,
} from "@/icons/ui-icons";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { MarkdownText } from "@/thread/markdown-text";
import { ToolStepRow } from "@/thread/working-trace-rows";
import { stepView } from "@/thread/trace-display";
import { TraceAttributionProvider } from "@/thread/trace-attribution";
import { cn } from "@/lib/cn";
import { ScheduledContext, type ScheduledViewProps } from "./frame";
import {
  Dialog,
  Mark,
  NewWorkflow,
  Saved,
  RemoveWorkflow,
  useAskWorkflow,
  Write,
  type Ask,
} from "./workflows";
import { useWorkflows } from "./use-workflows";
import { Launch, Pair } from "./launch";
import { cadence, localTime } from "./model";

const ScheduledApproval = lazy(() =>
  import("@/commit/approval").then((m) => ({ default: m.ScheduledApproval })),
);
type Tab = "Saved" | "Scheduled" | "Runs";
type Panel =
  | { step: "write"; item?: Workflow }
  | { step: "detail" | "launch" | "schedule"; item: Workflow };
const sources = { manual: "Run now", chat: "Chat", schedule: "Schedule" };
function outcome(r: WorkflowRun) {
  const tone =
    r.status === "complete"
      ? "success"
      : r.status === "processing"
        ? "accent"
        : r.status === "pending"
          ? "warning"
          : "danger";
  return (
    <StatusPill tone={tone}>
      {r.awaiting_approval?.length
        ? "Needs approval"
        : r.status === "complete"
          ? "Completed"
          : r.status === "processing"
            ? "Running"
            : r.status === "failed"
              ? "Failed"
              : r.status === "interrupted"
                ? "Interrupted"
                : "Pending"}
    </StatusPill>
  );
}
function Receipt({
  run,
  task,
  ask,
  close,
  history,
}: {
  run: WorkflowRun;
  task?: ScheduledThreadView;
  ask: Ask;
  close: () => void;
  history: React.ReactNode;
}) {
  const [show, setShow] = useState(false);
  const secs = Math.max(0, run.last_active_at - run.started_at);
  return (
    <Dialog
      title={run.name}
      description={sources[run.source] + " · " + localTime(run.started_at)}
      leading={<Mark name={run.name} />}
      close={close}
      actions={
        <>
          <AomiButton
            variant="ghost"
            onClick={() => ask("Explain workflow run " + run.thread_id)}
          >
            <AomiMark size={16} />
            Discuss with Aomi
          </AomiButton>
          <AomiButton onClick={close}>Done</AomiButton>
        </>
      }
    >
      <div className="flex items-center justify-between">
        {outcome(run)}
        <span className="type-meta text-aomi-muted">
          {run.status !== "processing" && secs + "s"}
        </span>
      </div>
      {run.status === "processing" && (
        <div
          role="status"
          className="type-meta text-aomi-muted flex items-center gap-2"
        >
          <AomiMark size={16} />
          Running {run.name}…
        </div>
      )}
      {run.summary && (
        <div className="type-row min-w-0 break-words">
          <TextMessagePartProvider text={run.summary}>
            <MarkdownText
              reply
              replyTools={run.steps.map((step, i) => ({
                type: "tool-call",
                toolName: step.tool ?? step.label,
                toolCallId: String(i),
                display: step.display ?? undefined,
              }))}
            />
          </TextMessagePartProvider>
        </div>
      )}
      {!!run.staged_count && (
        <Pair
          name="Prepared in chat"
          value={
            String(run.staged_count) +
            " transaction" +
            (run.staged_count === 1 ? "" : "s")
          }
        />
      )}
      {!!run.awaiting_approval?.length && (
        <Suspense fallback={<p role="status">Loading approval…</p>}>
          <ScheduledApproval refs={run.awaiting_approval} />
        </Suspense>
      )}
      {run.steps?.length > 0 && (
        <div className="flex flex-col gap-3">
          <h4 className="type-meta text-aomi-muted">Activity</h4>
          {run.steps.map((s, i) => {
            if (s.display && s.tool)
              return (
                <ToolStepRow
                  key={i}
                  viewKey={run.thread_id + ":" + i}
                  active={false}
                  animate={false}
                  view={stepView(
                    s.tool,
                    s.display,
                    true,
                    s.status === "error" ? { is_error: true } : "Completed",
                  )}
                  detailText={s.detail ?? undefined}
                />
              );
            const failed = [
              "failed",
              "error",
              "reverted",
              "expired",
              "rejected",
            ].includes(s.status.toLowerCase());
            const Icon = failed
              ? WarningCircleIcon
              : [
                    "running",
                    "pending",
                    "processing",
                    "submitted",
                    "awaiting_approval",
                    "awaiting_broadcast",
                    "needs_signature",
                    "staged",
                  ].includes(s.status)
                ? ClockIcon
                : CheckCircleIcon;
            return (
              <div key={i} className="flex items-start gap-2">
                <Icon
                  size={16}
                  className={cn(
                    "mt-0.5 shrink-0",
                    failed ? "text-aomi-danger" : "text-aomi-muted",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="break-words font-medium">{s.label}</span>
                    <span className="type-meta text-aomi-muted">
                      {s.status.replaceAll("_", " ")}
                    </span>
                  </div>
                  {s.detail && (
                    <div className="type-meta text-aomi-muted whitespace-pre-wrap break-words">
                      {s.detail}
                    </div>
                  )}
                </div>
                {s.at != null && (
                  <time className="type-meta text-aomi-muted tabular-nums">
                    {new Date(s.at * 1000).toLocaleTimeString()}
                  </time>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="border-aomi-border grid gap-2 border-t pt-3">
        <Pair
          name="Started by"
          value={
            run.source === "schedule" && task
              ? task.condition_summary ||
                cadence(task.recurrence_seconds) ||
                "Schedule"
              : sources[run.source]
          }
        />
        {run.workflow_version && (
          <Pair name="Version" value={"v" + run.workflow_version} />
        )}
        {run.permission && (
          <Pair name="Permission" value={permission(run.permission)} />
        )}
        {Object.entries(run.inputs ?? {}).map(([k, v]) => (
          <Pair key={k} name={k} value={v} />
        ))}
      </div>
      {!run.parent_thread_id && (
        <AomiButton onClick={() => setShow(!show)}>
          {show ? "Hide messages" : "View messages"}
        </AomiButton>
      )}
      {show && history}
    </Dialog>
  );
}
const permission = (mode: string) =>
  mode === "read"
    ? "Read only"
    : mode === "automatic"
      ? "Automatic"
      : mode === "prepare"
        ? "Prepare for chat"
        : "Ask first";

function Detail({
  item,
  tasks,
  close,
  ask,
  change,
  onRemoved,
}: {
  item: Workflow;
  tasks: ScheduledThreadView[];
  close: () => void;
  ask: Ask;
  change: (p: Panel) => void;
  onRemoved: () => void;
}) {
  const script = item.kind === "script";
  const { open } = useContext(ScheduledContext)!;
  return (
    <Dialog
      title={item.name}
      description={
        (script ? "Script" : "Instructions") +
        " · v" +
        item.version +
        " · Private"
      }
      leading={<Mark name={item.name} />}
      close={close}
      actions={
        <>
          <RemoveWorkflow workflow={item} onRemoved={onRemoved} />
          <AomiButton
            variant="ghost"
            onClick={() =>
              script
                ? ask(
                    "Edit the script for " +
                      item.name +
                      " (" +
                      item.id +
                      " version " +
                      item.version +
                      "). ",
                  )
                : change({ step: "write", item })
            }
          >
            {script ? (
              <>
                <AomiMark size={15} />
                Edit with Aomi
              </>
            ) : (
              <>
                <PencilSimpleIcon />
                Edit
              </>
            )}
          </AomiButton>
          <span className="flex gap-2">
            <AomiButton onClick={() => change({ step: "schedule", item })}>
              Schedule
            </AomiButton>
            <AomiButton
              variant="primary"
              onClick={() => change({ step: "launch", item })}
            >
              Run now
            </AomiButton>
          </span>
        </>
      }
    >
      {script && item.description && <p>{item.description}</p>}
      <div
        className={cn(
          "bg-aomi-surface-2 rounded-card whitespace-pre-wrap break-words p-3.5",
          script && "type-meta font-mono",
        )}
      >
        {item.body}
      </div>
      {item.inputs.length > 0 && (
        <div>
          <h4 className="type-meta text-aomi-muted mb-2">Inputs</h4>
          <div className="flex flex-wrap gap-1.5">
            {item.inputs.map((i) => (
              <span
                key={i.name}
                className="rounded-control bg-aomi-surface-2 type-meta px-2 py-1"
              >
                {i.name}
              </span>
            ))}
          </div>
        </div>
      )}
      {tasks.length > 0 && (
        <div>
          <h4 className="type-meta text-aomi-muted mb-1">Schedules</h4>
          {tasks.map((t) => (
            <button
              type="button"
              className="aomi-menu-row flex w-full items-center gap-2 p-2 text-left"
              key={t.id}
              onClick={() => {
                close();
                open(t.id);
              }}
            >
              <ClockIcon className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">
                {t.condition_summary || cadence(t.recurrence_seconds)}
                {t.next_run_at ? " · " + localTime(t.next_run_at) : ""}
              </span>
              <span className="type-meta text-aomi-muted">
                {t.paused ? "Paused" : t.permission && permission(t.permission)}{" "}
                · v{t.workflow_version}
              </span>
              <CaretRightIcon size={14} />
            </button>
          ))}
        </div>
      )}
      <p className="type-meta text-aomi-muted">
        {script
          ? "The script runs without an agent. Ask Aomi to change its steps."
          : "Aomi follows these instructions in an isolated run."}
      </p>
    </Dialog>
  );
}
export function Hub({
  page,
  schedules,
  runThread,
}: {
  page: ScheduledViewProps;
  schedules: React.ReactNode;
  runThread: (id: string) => React.ReactNode;
}) {
  const { open, close, refresh, count, unread } = useContext(ScheduledContext)!;
  const { data, isError, refetch } = useWorkflows(page.owner, true);
  const [selected, select] = useState<Tab>(
    page.run ? "Runs" : page.id ? "Scheduled" : "Saved",
  );
  const [panel, setPanel] = useState<Panel>();
  const [pending, setPending] = useState<string>();
  const [notice, setNotice] = useState("");
  const { ask, failure } = useAskWorkflow();
  const tab = page.run ? "Runs" : page.id ? "Scheduled" : selected;
  const route = (t: Tab) => {
    setPanel(undefined);
    setPending(undefined);
    select(t);
    open();
    setNotice("");
  };
  const active = page.tasks?.filter((t) => !t.manual) ?? [];
  const runs = data?.runs ?? [];
  const receipt = runs.find((r) => r.thread_id === page.run);
  const dismiss = () => {
    setPanel(undefined);
    if (page.workflow) open();
  };
  const view = (item: Workflow) => setPanel({ step: "detail", item });
  const done = (id: string) => {
    const schedule = panel?.step === "schedule";
    route(schedule ? "Scheduled" : "Runs");
    setPending(schedule ? undefined : id);
    setNotice(
      schedule
        ? "Schedule saved."
        : "Run requested. Waiting for the first step…",
    );
    refresh();
    void refetch();
  };
  const pendingRun = pending && runs.find((r) => r.job_id === pending);
  useEffect(() => {
    if (!pending) return;
    if (pendingRun) {
      open(pendingRun.job_id, pendingRun.thread_id);
      setPending(undefined);
      setNotice("");
      return;
    }
    const timer = setInterval(() => {
      if (!document.hidden) void refetch();
    }, 3000);
    const until = setTimeout(() => {
      setPending(undefined);
      setNotice("Still waiting for the run. Check Runs again shortly.");
    }, 90000);
    return () => {
      clearInterval(timer);
      clearTimeout(until);
    };
  }, [pending, pendingRun, refetch, open]);
  const [linked, version] = page.workflow?.split("@") ?? [];
  const linkedWorkflow = linked && data?.workflows.find((w) => w.id === linked);
  const detail =
    panel?.step === "detail"
      ? panel.item
      : !panel && linkedWorkflow && linkedWorkflow.version === Number(version)
        ? linkedWorkflow
        : undefined;
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h2 className="type-title-page">Workflows</h2>
        <NewWorkflow write={() => setPanel({ step: "write" })} ask={ask} />
      </div>
      <div className="border-aomi-border type-row flex gap-6 border-b">
        {(["Saved", "Scheduled", "Runs"] as const).map((t) => (
          <button
            type="button"
            className={cn(
              "-mb-px flex items-center gap-1.5 border-b-2 pb-3",
              t === tab
                ? "border-aomi-accent-strong text-aomi-accent-strong"
                : "text-aomi-muted hover:text-aomi-fg border-transparent",
            )}
            aria-pressed={t === tab}
            key={t}
            onClick={() => route(t)}
          >
            {t}
            {t === "Scheduled" && !!count && (
              <span className="type-meta">{count}</span>
            )}
            {t === "Runs" &&
              (unread || runs.some((r) => r.awaiting_approval?.length)) && (
                <span
                  className="bg-aomi-accent-strong size-1.5 rounded-full"
                  aria-label="Needs attention"
                />
              )}
          </button>
        ))}
      </div>
      {failure && <p role="alert">Couldn’t open a chat. Please try again.</p>}
      {notice && (
        <p role="status" className="type-meta text-aomi-muted">
          {notice}
        </p>
      )}
      {tab === "Scheduled" ? (
        schedules
      ) : page.run && !receipt && (data || isError) ? (
        runThread(page.run)
      ) : isError && !data ? (
        <div role="alert">
          Couldn’t load workflows.{" "}
          <AomiButton onClick={() => void refetch()}>Retry</AomiButton>
        </div>
      ) : !data ? (
        <p role="status">Loading workflows…</p>
      ) : tab === "Saved" ? (
        <Saved
          workflows={data.workflows}
          tasks={active}
          ask={ask}
          view={view}
        />
      ) : (
        <div className="divide-aomi-border divide-y">
          {runs.map((r) => (
            <button
              type="button"
              className="hover:bg-aomi-fill-hover type-row flex w-full items-center gap-3 px-1 py-4 text-left"
              key={r.thread_id}
              onClick={() => open(r.job_id, r.thread_id)}
            >
              <Mark name={r.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.name}</span>
                <span className="type-meta text-aomi-muted block truncate">
                  {r.summary
                    ?.replace(/(?:~~~|```)[\s\S]*?(?:~~~|```)/g, "")
                    .replace(/\{\{[^}]+\}\}/g, "")
                    .replace(/\*\*/g, "")
                    .trim() || sources[r.source]}
                </span>
                <span className="type-meta text-aomi-muted @2xl:hidden">
                  {localTime(r.started_at)}
                </span>
              </span>
              <span className="type-meta text-aomi-muted @2xl:block hidden">
                {sources[r.source]} · {localTime(r.started_at)}
              </span>
              {outcome(r)}
              <CaretRightIcon size={14} />
            </button>
          ))}
          {!runs.length && (
            <p className="type-row text-aomi-muted">
              Your workflow runs and scheduled reports will appear here.
            </p>
          )}
        </div>
      )}
      <AomiButton variant="ghost" className="self-start" onClick={close}>
        Back to chat
      </AomiButton>
      {receipt && (
        <TraceAttributionProvider>
          <Receipt
            run={receipt}
            task={active.find((t) => t.id === receipt.job_id)}
            ask={ask}
            close={() => route("Runs")}
            history={runThread(receipt.thread_id)}
          />
        </TraceAttributionProvider>
      )}
      {panel?.step === "write" ? (
        <Write
          initial={panel.item}
          close={dismiss}
          done={(item) => {
            void refetch();
            view(item);
          }}
        />
      ) : panel && (panel.step === "schedule" || panel.step === "launch") ? (
        <Launch
          workflow={panel.item}
          schedules={active}
          scheduled={panel.step === "schedule"}
          close={dismiss}
          back={() => view(panel.item!)}
          done={done}
          ask={ask}
        />
      ) : detail ? (
        <Detail
          item={detail}
          tasks={active.filter(
            (t) => !t.retired && t.workflow_id === detail.id,
          )}
          close={dismiss}
          ask={ask}
          change={setPanel}
          onRemoved={() => {
            dismiss();
            refresh();
            void refetch();
          }}
        />
      ) : linked && data ? (
        <Dialog
          title="Version unavailable"
          description="Workflow"
          close={dismiss}
          actions={
            linkedWorkflow && (
              <AomiButton onClick={() => view(linkedWorkflow)}>
                View latest version
              </AomiButton>
            )
          }
        >
          This reference points to an earlier version or a workflow that is no
          longer available.
        </Dialog>
      ) : null}
    </>
  );
}
