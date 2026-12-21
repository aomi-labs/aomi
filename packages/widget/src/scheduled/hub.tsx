"use client";

import { useContext, useState } from "react";
import { type Workflow, type WorkflowRun } from "@aomi-labs/client";
import { CalendarBlankIcon, ChatCircleIcon, PlayIcon } from "@/icons/ui-icons";
import { TraceAttributionProvider } from "@/thread/trace-attribution";
import { AomiButton } from "@/ui/aomi/button";
import { SectionTabs } from "@/ui/aomi/section-tabs";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { useAskWorkflow } from "./ask";
import { Detail } from "./detail";
import { Dialog } from "./dialog";
import { Write } from "./editor";
import { ScheduledContext, type ScheduledViewProps } from "./frame";
import { Launch } from "./launch";
import { WorkflowLedger } from "./ledger";
import { LoadState } from "./load-state";
import {
  duration,
  fullTime,
  requiresDecision,
  runFilters,
  runState,
  sources,
} from "./model";
import { Mark } from "./mark";
import { Receipt } from "./receipt";
import { NewWorkflow, Saved } from "./saved";
import { ScheduleDetail } from "./schedule-detail";
import { ScheduleList } from "./schedules";
import { useWorkflows } from "./use-workflows";
import { When } from "./when";

type Tab = "Saved" | "Scheduled" | "Runs";

export type Panel =
  | { step: "write"; item?: Workflow }
  | { step: "detail" | "schedule"; item: Workflow }
  | { step: "launch"; item: Workflow; previous?: WorkflowRun };

const sourceIcons = {
  manual: PlayIcon,
  chat: ChatCircleIcon,
  schedule: CalendarBlankIcon,
};

export function Hub({ page }: { page: ScheduledViewProps }) {
  const { open, refresh, count, unread } = useContext(ScheduledContext)!;
  const [pending, setPending] = useState<{ id: string; name: string }>();
  const runId = pending?.id ?? page.run;
  const { data, isError, refetch } = useWorkflows(page.owner, {
    active: !runId,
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
  const receipt = runs.find((r) =>
    pending ? r.job_id === pending.id : r.thread_id === page.run,
  );
  const workflow = (id?: string | null) =>
    data?.workflows.find((w) => w.id === id);
  const task =
    !runId && page.id ? page.tasks?.find((t) => t.id === page.id) : undefined;
  const dismiss = () => {
    setPanel(undefined);
    if (page.workflow) open();
  };
  const view = (item: Workflow) => setPanel({ step: "detail", item });
  const done = (id: string) => {
    const schedule = panel?.step === "schedule";
    if (schedule) {
      route("Scheduled");
      setNotice("Schedule saved.");
    } else if (panel?.item) {
      setPending({ id, name: panel.item.name });
      setPanel(undefined);
    }
    refresh();
    void refetch();
  };
  const chatFailure = failure && (
    <p role="alert" className="type-meta text-aomi-danger px-5 py-2">
      Couldn’t open a chat. Try again.
    </p>
  );
  const [linked, version] = page.workflow?.split("@") ?? [];
  const linkedWorkflow = workflow(linked);
  const detail =
    panel?.step === "detail"
      ? panel.item
      : !panel && linkedWorkflow && linkedWorkflow.version === Number(version)
        ? linkedWorkflow
        : undefined;
  const sheet = runId ? (
    <Receipt
      key={page.owner + ":" + runId}
      id={runId}
      initial={receipt}
      launching={!!pending}
      workflow={(run) => workflow(run?.workflow_id)}
      restart={(run) => {
        const item = workflow(run.workflow_id);
        return item && item.version === run.workflow_version
          ? () => {
              route("Runs");
              setPanel({ step: "launch", item, previous: run });
            }
          : undefined;
      }}
      name={pending?.name ?? receipt?.name ?? "Workflow run"}
      runs={runs}
      select={(run) => {
        setPending(undefined);
        open(run.job_id, run.thread_id);
      }}
      ask={ask}
      close={() => {
        route("Runs");
        void refetch();
      }}
    />
  ) : task ? (
    <ScheduleDetail
      key={task.id}
      task={task}
      workflow={workflow(task.workflow_id)}
      runs={runs}
      ask={ask}
    />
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
      previousRun={panel.step === "launch" ? panel.previous : undefined}
      close={dismiss}
      back={() => view(panel.item!)}
      done={done}
      ask={ask}
    />
  ) : detail ? (
    <Detail
      item={detail}
      activeRun={runs.find(
        (r) =>
          r.workflow_id === detail.id &&
          r.workflow_version === detail.version &&
          !r.test &&
          (requiresDecision(r) || r.status === "review"),
      )}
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
    <TraceAttributionProvider>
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
            unread ||
            runs.some((r) => requiresDecision(r) || r.status === "review")
              ? "Runs"
              : undefined
          }
        />
      </div>
      {!sheet && chatFailure}
      {notice && (
        <p role="status" className="type-meta text-aomi-muted">
          {notice}
        </p>
      )}
      {tab === "Scheduled" ? (
        <ScheduleList page={page} workflows={data?.workflows} />
      ) : !data ? (
        <LoadState
          what="your workflows"
          failed={isError}
          retry={() => void refetch()}
        />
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
          filters={runFilters}
          rows={runs.map((r) => {
            const Icon = sourceIcons[r.source];
            const status = runState(r);
            const source = r.test ? "Test run" : sources[r.source];
            return {
              id: r.thread_id,
              name: r.name,
              mark: <Mark workflow={workflow(r.workflow_id)} kind={r.kind} />,
              description: <When at={r.started_at} />,
              source,
              icon: <Icon size={16} />,
              detail:
                duration(r) === "—" ? source : `${source} · ${duration(r)}`,
              time: duration(r),
              status,
              search: source + " " + fullTime(r.started_at),
              filters: [status.label],
              open: () => open(r.job_id, r.thread_id),
            };
          })}
          empty={{
            icon: <PlayIcon />,
            title: "No runs yet",
            description: "Runs you start and scheduled reports appear here.",
          }}
        />
      )}
      {sheet && (
        <SheetStack
          onClose={
            runId ? () => route("Runs") : page.id ? () => open() : dismiss
          }
          className="max-h-[min(820px,94dvh)] max-w-[480px]"
        >
          {sheet}
          {chatFailure}
        </SheetStack>
      )}
    </TraceAttributionProvider>
  );
}
