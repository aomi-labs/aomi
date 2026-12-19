"use client";
import { lazy, Suspense, useContext, useEffect, useState } from "react";
import type {
  Workflow,
  WorkflowRun,
  ScheduledThreadView,
} from "@aomi-labs/client";
import { AomiButton } from "@/ui/aomi/button";
import { AomiMark } from "@/ui/aomi-mark";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { SectionTabs } from "@/ui/aomi/section-tabs";
import { WorkflowLedger, State, type StateLabel } from "./ledger";
import { RunDetails, RunSummary, Disclosure } from "./run-details";
import { InputTag, Instructions } from "./inputs";
import {
  CaretRightIcon,
  CalendarBlankIcon,
  ChatCircleIcon,
  PlayIcon,
  CheckCircleIcon,
  ClockIcon,
  PencilSimpleIcon,
  WarningCircleIcon,
} from "@/icons/ui-icons";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { MarkdownText } from "@/thread/markdown-text";
import { ToolStepRow } from "@/thread/working-trace-rows";
import { activityViews, stepView } from "@/thread/trace-display";
import { TraceAttributionProvider } from "@/thread/trace-attribution";
import { cn } from "@/lib/cn";
import { ScheduledContext, type ScheduledViewProps } from "./frame";
import {
  Dialog,
  ConditionProgram,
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
import { cadence, localTime, permissionLabel } from "./model";

const ScheduledApproval = lazy(() =>
  import("@/commit/approval").then((m) => ({ default: m.ScheduledApproval })),
);
type Tab = "Saved" | "Scheduled" | "Runs";
type Panel =
  | { step: "write"; item?: Workflow }
  | { step: "detail" | "launch" | "schedule"; item: Workflow };
const sources = { manual: "Run now", chat: "In chat", schedule: "Schedule" };
const sourceIcons = {
  manual: PlayIcon,
  chat: ChatCircleIcon,
  schedule: CalendarBlankIcon,
};
function outcome(r: WorkflowRun): StateLabel {
  if (r.awaiting_approval?.length)
    return { label: "Needs approval", tone: "warning" };
  switch (r.status) {
    case "complete":
      return { label: "Completed", tone: "success" };
    case "processing":
      return { label: "Running", tone: "accent" };
    case "pending":
      return { label: "Pending", tone: "warning" };
    case "failed":
      return { label: "Failed", tone: "danger" };
    case "interrupted":
      return { label: "Interrupted", tone: "danger" };
  }
}
function duration(run: WorkflowRun) {
  return run.status === "processing" || run.status === "pending"
    ? "—"
    : Math.max(0, run.last_active_at - run.started_at) + "s";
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
  const views = activityViews(run.steps, (step) =>
    step.display && step.tool
      ? stepView(
          step.tool,
          step.display,
          true,
          step.status === "error" ? { is_error: true } : "Completed",
        )
      : undefined,
  );

  return (
    <Dialog
      depth={2}
      title={run.name}
      description={
        (run.test ? "Test run · " : "") +
        localTime(run.started_at) +
        (duration(run) === "—" ? "" : " · " + duration(run))
      }
      leading={<Mark name={run.name} />}
      close={close}
      actions={
        <>
          <AomiButton
            variant="primary"
            onClick={() => ask("Explain workflow run " + run.thread_id)}
          >
            <ChatCircleIcon size={16} /> Ask Aomi
          </AomiButton>
          <AomiButton onClick={close}>Done</AomiButton>
        </>
      }
    >
      <div>
        <State {...outcome(run)} />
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
      {run.test_result && run.test_result.outcome !== "simulation_passed" && (
        <p className="type-meta text-aomi-muted">
          {run.test_result.outcome === "completed_without_staging"
            ? "No transactions were prepared for these inputs."
            : "This test created no live drafts."}
        </p>
      )}
      {run.summary && (
        <div className="type-row min-w-0 break-words">
          <RunSummary text={run.summary}>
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
          </RunSummary>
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
        <Disclosure
          expanded={
            run.status !== "complete" || !!run.awaiting_approval?.length
          }
          title={
            <>
              Activity{" "}
              <span className="type-meta text-aomi-muted font-normal">
                {run.steps.length} {run.steps.length === 1 ? "step" : "steps"}
              </span>
            </>
          }
        >
          {run.steps.map((s, i) => {
            const view = views[i];
            if (view)
              return (
                <ToolStepRow
                  key={i}
                  viewKey={run.thread_id + ":" + i}
                  active={false}
                  animate={false}
                  view={view}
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
                    <span className="font-medium break-words">{s.label}</span>
                    <span className="type-meta text-aomi-muted">
                      {s.status.replaceAll("_", " ")}
                    </span>
                  </div>
                  {s.detail && (
                    <div className="type-meta text-aomi-muted break-words whitespace-pre-wrap">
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
        </Disclosure>
      )}
      <RunDetails
        data={run}
        source={
          run.source === "schedule" && task
            ? task.condition_summary ||
              cadence(task.recurrence_seconds) ||
              "Schedule"
            : sources[run.source]
        }
      />
      {!run.parent_thread_id && (
        <AomiButton onClick={() => setShow(!show)}>
          {show ? "Hide messages" : "View messages"}
        </AomiButton>
      )}
      {show && history}
    </Dialog>
  );
}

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
      menu={
        <RemoveWorkflow
          workflow={item}
          onRemoved={onRemoved}
          edit={{
            label: script ? "Ask Aomi" : "Edit workflow",
            icon: script ? ChatCircleIcon : PencilSimpleIcon,
            onSelect: () =>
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
                : change({ step: "write", item }),
          }}
        />
      }
      actions={
        <span className="ml-auto flex gap-2">
          <AomiButton onClick={() => change({ step: "schedule", item })}>
            <CalendarBlankIcon />
            Schedule
          </AomiButton>
          <AomiButton
            variant="primary"
            onClick={() => change({ step: "launch", item })}
          >
            <PlayIcon />
            Run now
          </AomiButton>
        </span>
      }
    >
      {script ? (
        <>
          {item.description && <p>{item.description}</p>}
          <ConditionProgram program={item.body} />
          {!!item.packages?.length && (
            <Disclosure title="Packages">
              {item.packages.map((id) => (
                <Pair
                  key={id}
                  name={id}
                  value={item.digests?.[id]?.slice(0, 12) ?? ""}
                />
              ))}
            </Disclosure>
          )}
        </>
      ) : (
        <Instructions body={item.body} inputs={item.inputs} />
      )}
      {item.inputs.length > 0 && (
        <div className="border-aomi-border-soft border-t pt-3">
          <h4 className="type-meta text-aomi-muted mb-2">Inputs</h4>
          <div className="flex flex-wrap gap-2">
            {item.inputs.map((i) => (
              <InputTag input={i} key={i.name} />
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
                {t.paused
                  ? "Paused"
                  : t.permission && permissionLabel(t.permission)}{" "}
                · v{t.workflow_version}
                {t.workflow_version && t.workflow_version < item.version
                  ? " (earlier)"
                  : ""}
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
  scheduleDetail,
  runThread,
}: {
  page: ScheduledViewProps;
  schedules: React.ReactNode;
  scheduleDetail: ((items: Workflow[]) => React.ReactNode) | null;
  runThread: (id: string) => React.ReactNode;
}) {
  const { open, refresh, count, unread } = useContext(ScheduledContext)!;
  const [pending, setPending] = useState<string>();
  const { data, isError, refetch } = useWorkflows(page.owner, {
    active: true,
    pending: !!pending,
  });
  const [selected, select] = useState<Tab>(
    page.run ? "Runs" : page.id ? "Scheduled" : "Saved",
  );
  const [panel, setPanel] = useState<Panel>();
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
    const until = setTimeout(() => {
      setPending(undefined);
      setNotice("Still waiting for the run. Check Runs again shortly.");
    }, 90000);
    return () => clearTimeout(until);
  }, [pending, pendingRun, open]);
  const [linked, version] = page.workflow?.split("@") ?? [];
  const linkedWorkflow = linked && data?.workflows.find((w) => w.id === linked);
  const detail =
    panel?.step === "detail"
      ? panel.item
      : !panel && linkedWorkflow && linkedWorkflow.version === Number(version)
        ? linkedWorkflow
        : undefined;
  const sheet = receipt ? (
    <TraceAttributionProvider>
      <Receipt
        run={receipt}
        task={active.find((t) => t.id === receipt.job_id)}
        ask={ask}
        close={() => route("Runs")}
        history={runThread(receipt.thread_id)}
      />
    </TraceAttributionProvider>
  ) : tab === "Scheduled" && scheduleDetail ? (
    scheduleDetail(data?.workflows ?? [])
  ) : panel?.step === "write" ? (
    <Write
      initial={panel.item}
      back={() => (panel.item ? view(panel.item) : dismiss())}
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
      tasks={active.filter((t) => !t.retired && t.workflow_id === detail.id)}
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
  ) : null;
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h2 className="type-title-page">Workflows</h2>
        <NewWorkflow write={() => setPanel({ step: "write" })} ask={ask} />
      </div>
      <div className="border-aomi-border -mt-2 border-b">
        <SectionTabs
          label="Workflows"
          items={["Saved", "Scheduled", "Runs"] as const}
          value={tab}
          onChange={route}
          counts={count ? { Scheduled: count } : undefined}
          unread={
            unread || runs.some((r) => r.awaiting_approval?.length)
              ? "Runs"
              : undefined
          }
        />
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
        <WorkflowLedger
          kind="runs"
          filters={[
            "Running",
            "Needs approval",
            "Completed",
            "Failed",
            "Interrupted",
            "Pending",
          ]}
          rows={runs.map((r) => {
            const Icon = sourceIcons[r.source];
            const status = outcome(r);
            return {
              id: r.thread_id,
              name: r.name,
              description: localTime(r.started_at),
              source: r.test ? "Test run" : sources[r.source],
              icon: <Icon size={16} />,
              time: duration(r),
              status,
              filters: [status.label],
              open: () => open(r.job_id, r.thread_id),
            };
          })}
          empty="Your workflow runs and scheduled reports will appear here."
        />
      )}
      {sheet && (
        <SheetStack
          onClose={
            receipt ? () => route("Runs") : page.id ? () => open() : dismiss
          }
          className={cn(
            "ease-aomi max-h-[min(820px,94dvh)] transition-[max-width] duration-[240ms] motion-reduce:transition-none",
            (receipt || (!detail && !scheduleDetail)) && "max-w-[480px]",
          )}
        >
          {sheet}
        </SheetStack>
      )}
    </>
  );
}
