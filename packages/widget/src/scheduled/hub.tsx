"use client";

import { useContext, useState } from "react";
import { type Workflow, type WorkflowRun } from "@aomi-labs/client";
import { CalendarBlankIcon, ChatCircleIcon, PlayIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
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
import {
  duration,
  localTime,
  requiresDecision,
  runFilters,
  runState,
} from "./model";
import { Receipt, sources } from "./receipt";
import { NewWorkflow, Saved } from "./saved";
import { useWorkflows } from "./use-workflows";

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
  const [pending, setPending] = useState<{ id: string; name: string }>();
  const { data, isError, refetch } = useWorkflows(page.owner, {
    active: true,
    runId: pending?.id,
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
  const runId = pending?.id ?? page.run;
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
  const [linked, version] = page.workflow?.split("@") ?? [];
  const linkedWorkflow = linked && data?.workflows.find((w) => w.id === linked);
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
      restart={(run) => {
        const item = data?.workflows.find(
          (w) => w.id === run.workflow_id && w.version === run.workflow_version,
        );
        return item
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
      history={runThread}
    />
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
            unread ||
            runs.some((r) => requiresDecision(r) || r.status === "review")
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
          filters={runFilters}
          rows={runs.map((r) => {
            const Icon = sourceIcons[r.source];
            const status = runState(r);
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
            runId ? () => route("Runs") : page.id ? () => open() : dismiss
          }
          className={cn(
            "ease-aomi duration-slow max-h-[min(820px,94dvh)] transition-[max-width] motion-reduce:transition-none",
            (runId || !scheduleDetail) && "max-w-[480px]",
          )}
        >
          <TraceAttributionProvider>{sheet}</TraceAttributionProvider>
        </SheetStack>
      )}
    </>
  );
}
