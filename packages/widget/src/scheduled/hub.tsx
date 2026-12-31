"use client";

import { Notice } from "@/ui/aomi/notice";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  type Workflow,
  type WorkflowEntry,
  type WorkflowRun,
} from "@aomi-labs/client";
import type { WorkflowsTab } from "@/frame/navigation";
import {
  ArrowsClockwiseIcon,
  CalendarBlankIcon,
  ChatCircleIcon,
  CheckCircleIcon,
  HourglassMediumIcon,
  PlayIcon,
  ProhibitIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import { TraceAttributionProvider } from "@/thread/trace-attribution";
import { AomiButton } from "@/ui/aomi/button";
import { STATES } from "@/ui/aomi/states";
import { PageBar } from "@/ui/aomi/page-bar";
import { SectionTabs } from "@/ui/aomi/section-tabs";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { useAskWorkflow } from "./ask";
import { Attention } from "./attention";
import { Detail } from "./detail";
import { Dialog } from "./dialog";
import { Write } from "./editor";
import { ScheduledContext, useOpenWorkflows } from "./frame";
import { Launch } from "./launch";
import { WorkflowLedger } from "./ledger";
import { LoadState } from "./load-state";
import {
  dayLabel,
  duration,
  fullTime,
  mainRun,
  needsYou,
  runOf,
  runState,
  runTitle,
  sources,
  updates,
} from "./model";
import { Mark } from "./mark";
import { NotificationToggle } from "./notifications";
import { Receipt } from "./receipt";
import { NewWorkflow, Saved } from "./saved";
import { ScheduleDetail } from "./schedule-detail";
import { ScheduleList } from "./schedules";
import { useWorkflows } from "./use-workflows";
import { When } from "./when";

const TABS = { saved: "Saved", schedules: "Scheduled", runs: "Runs" } as const;
const tabs = Object.values(TABS);
const tabIds = Object.fromEntries(
  Object.entries(TABS).map(([id, label]) => [label, id]),
) as Record<(typeof tabs)[number], WorkflowsTab>;

/** The page's name over its content, with the page's own buttons. */
export function WorkflowsTitle({ children }: { children?: ReactNode }) {
  return (
    <div className="-mb-2 flex min-h-9 items-center justify-between gap-3">
      <h1 className="type-display">Workflows</h1>
      {children ? (
        <div className="flex shrink-0 items-center gap-1">{children}</div>
      ) : null}
    </div>
  );
}

/** A form over the open page. It is a draft, so it is not part of the URL. */
export type Panel =
  | { step: "write"; item?: undefined }
  | { step: "write" | "schedule"; item: Workflow; run: WorkflowEntry }
  | {
      step: "launch";
      item: Workflow;
      run: WorkflowEntry;
      previous?: WorkflowRun;
    };

const sourceIcons = {
  manual: PlayIcon,
  chat: ChatCircleIcon,
  schedule: CalendarBlankIcon,
};

const toneIcons = {
  success: CheckCircleIcon,
  danger: XCircleIcon,
  warning: HourglassMediumIcon,
  accent: ArrowsClockwiseIcon,
  neutral: ProhibitIcon,
};
/** Grey states that still move on their own. */
const moving: string[] = [STATES.working.label, STATES.confirming.label];

export function Hub({
  owner,
  tab,
  id,
}: {
  owner: string;
  tab: WorkflowsTab;
  /** The workflow, schedule or run open on the tab. */
  id?: string;
}) {
  const { tasks, refresh, count } = useContext(ScheduledContext)!;
  const open = useOpenWorkflows();
  /** A run just launched: its job id, then its own id once it starts. */
  const [pending, setPending] = useState<{
    job: string;
    name: string;
    run?: string;
  }>();
  /** The run “Get a new price” just opened. */
  const [renewed, setRenewed] = useState<{ id: string; name: string }>();
  const repriced = tab === "runs" && !!id && renewed?.id === id;
  const runId = pending?.job ?? (tab === "runs" ? id : undefined);
  const { data, isError, refetch } = useWorkflows(owner, { active: !runId });
  // The list rests while a run is open. Leaving it, with Back too, catches up.
  const left = useRef(runId);
  useEffect(() => {
    if (left.current && !runId) void refetch();
    left.current = runId;
  }, [runId, refetch]);
  const [panel, setPanel] = useState<Panel>();
  /** The place that shows “Schedule saved.” */
  const [notice, setNotice] = useState("");
  /** The end of the tab line, where the open list puts its tools. */
  const [tools, setTools] = useState<HTMLDivElement | null>(null);
  const { ask, failure } = useAskWorkflow();
  // Going anywhere else, with Back too, drops a form and an old notice.
  const place = tab + "/" + (id ?? "");
  const [shown, setShown] = useState(place);
  if (shown !== place) {
    setShown(place);
    setPanel(undefined);
    if (!pending?.run || pending.run !== id) setPending(undefined);
    if (notice !== place) setNotice("");
  }
  const active = tasks?.filter((t) => !t.manual) ?? [];
  const runs = data?.runs ?? [];
  const waiting = runs.filter(needsYou);
  const receipt = runs.find((r) =>
    pending ? r.job_id === pending.job : r.thread_id === runId,
  );
  // A workflow just saved opens before the list has it.
  const [saved, setSaved] = useState<Workflow>();
  const workflow = (id?: string | null) => {
    const listed = data?.workflows.find((w) => w.id === id);
    return saved && saved.id === id && saved.version >= (listed?.version ?? 0)
      ? saved
      : listed;
  };
  const task =
    tab === "schedules" && !runId ? tasks?.find((t) => t.id === id) : undefined;
  /** Back to the list, from a form or an open item. */
  const close = () => {
    setPanel(undefined);
    setPending(undefined);
    if (pending) open("runs");
    else if (id) open(tab);
  };
  const view = (item: Workflow) => {
    setPanel(undefined);
    open("saved", item.id);
  };
  const done = (jobId: string) => {
    if (panel?.step === "schedule") {
      setNotice("schedules/");
      open("schedules");
    } else if (panel?.item) {
      const { item, run } = panel;
      setPending({
        job: jobId,
        name: runTitle(item.name, run.name, item),
      });
      setPanel(undefined);
    }
    refresh();
    void refetch();
  };
  // Nothing to choose from yet: the page is only its title and templates.
  const fresh =
    tab === "saved" &&
    data?.workflows.length === 0 &&
    !runs.length &&
    tasks?.length === 0;
  const chatFailure = failure && (
    <Notice>Couldn’t open a chat. Try again.</Notice>
  );
  const [linked, version] = (tab === "saved" && id?.split("@")) || [];
  const linkedWorkflow = workflow(linked);
  const detail =
    !version || linkedWorkflow?.version === Number(version)
      ? linkedWorkflow
      : undefined;
  const sheet =
    panel?.step === "write" ? (
      <Write
        initial={panel.item && panel}
        back={() => setPanel(undefined)}
        close={close}
        done={(item) => {
          setSaved(item);
          view(item);
          void refetch();
        }}
      />
    ) : panel ? (
      <Launch
        workflow={panel.item}
        run={panel.run}
        schedules={active}
        scheduled={panel.step === "schedule"}
        previousRun={panel.step === "launch" ? panel.previous : undefined}
        close={close}
        back={() => setPanel(undefined)}
        done={done}
        ask={ask}
      />
    ) : runId ? (
      <Receipt
        key={runId}
        id={runId}
        initial={receipt}
        launching={!!pending || repriced}
        fresh={repriced}
        renewed={(run, name) => {
          setRenewed({ id: run, name });
          open("runs", run);
        }}
        started={(run) => {
          setPending((launch) => launch && { ...launch, run });
          open("runs", run);
        }}
        workflow={(run) => workflow(run?.workflow_id)}
        restart={(run) => {
          const item = workflow(run.workflow_id);
          const entry = runOf(item, run.workflow_run);
          return item && entry && item.version === run.workflow_version
            ? () =>
                setPanel({ step: "launch", item, run: entry, previous: run })
            : undefined;
        }}
        name={pending?.name ?? (repriced ? renewed!.name : "Workflow run")}
        runs={runs}
        tasks={tasks}
        select={(run) => open("runs", run.thread_id)}
        ask={ask}
        close={close}
      />
    ) : task ? (
      <ScheduleDetail
        key={task.id}
        task={task}
        workflow={workflow(task.workflow_id)}
        runs={runs}
        ask={ask}
      />
    ) : detail ? (
      <Detail
        item={detail}
        runs={runs.filter((r) => r.workflow_id === detail.id && !r.test)}
        waiting={waiting.find((r) => r.workflow_id === detail.id)}
        tasks={active.filter((t) => !t.retired && t.workflow_id === detail.id)}
        close={close}
        ask={ask}
        change={setPanel}
        onRemoved={() => {
          setSaved(undefined);
          close();
          refresh();
          void refetch();
        }}
      />
    ) : linked && data ? (
      <Dialog
        title="Version unavailable"
        description="Workflow"
        close={close}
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
      <WorkflowsTitle>
        <NotificationToggle viewer={owner} />
        <NewWorkflow write={() => setPanel({ step: "write" })} ask={ask} />
      </WorkflowsTitle>
      {fresh ? (
        <p className="type-body text-aomi-muted -mt-2">
          Save something you do often, then run it once or on a schedule.
        </p>
      ) : (
        <PageBar
          toolsRef={setTools}
          tabs={
            <SectionTabs
              label="Workflows"
              items={tabs}
              value={TABS[tab]}
              onChange={(label) => open(tabIds[label])}
              counts={{
                Saved: data?.workflows.length || undefined,
                Scheduled: count || undefined,
              }}
              waiting={{ Runs: waiting.length }}
            />
          }
        />
      )}
      {!sheet && chatFailure}
      {notice === place && (
        <p role="status" className="type-meta text-aomi-muted">
          Schedule saved.
        </p>
      )}
      {tab !== "runs" && (
        <Attention
          runs={waiting}
          workflow={workflow}
          open={(run) => open("runs", run.thread_id)}
          all={() => open("runs")}
        />
      )}
      {tab === "schedules" ? (
        <ScheduleList id={id} workflows={data?.workflows} tools={tools} />
      ) : !data ? (
        <LoadState
          list
          what="your workflows"
          failed={isError}
          retry={() => void refetch()}
        />
      ) : tab === "saved" ? (
        <Saved
          workflows={data.workflows}
          tasks={active}
          runs={runs}
          launch={(item) =>
            setPanel({ step: "launch", item, run: mainRun(item) })
          }
          ask={ask}
          view={view}
          tools={tools}
        />
      ) : (
        <WorkflowLedger
          key="runs"
          kind="runs"
          tools={tools}
          filters={[
            ...new Map(
              runs.map(runState).map(({ label, tone = "neutral" }) => {
                const Icon = moving.includes(label)
                  ? ArrowsClockwiseIcon
                  : toneIcons[tone];
                return [label, { id: label, leading: <Icon /> }];
              }),
            ).values(),
          ]}
          rows={[...waiting, ...runs.filter((r) => !needsYou(r))].map((r) => {
            const Icon = sourceIcons[r.source];
            const status = runState(r);
            const source = r.test ? "Test run" : sources[r.source];
            const item = workflow(r.workflow_id);
            const renewals = updates(r);
            return {
              id: r.thread_id,
              name: runTitle(r.name, r.workflow_run, item),
              mark: <Mark workflow={item} kind={r.kind} />,
              description: (
                <span>
                  <When at={r.started_at} />
                  {renewals && " · " + renewals}
                </span>
              ),
              source,
              icon: <Icon size={16} />,
              detail:
                duration(r) === "–" ? source : `${source} · ${duration(r)}`,
              time: duration(r),
              status,
              search: source + " " + fullTime(r.started_at),
              filters: [status.label],
              group: needsYou(r) ? STATES.toSign.label : dayLabel(r.started_at),
              open: () => open("runs", r.thread_id),
            };
          })}
          empty={{
            icon: <PlayIcon />,
            title: "No runs yet",
          }}
        />
      )}
      {sheet && (
        <SheetStack size="medium" onClose={close}>
          {sheet}
          {chatFailure}
        </SheetStack>
      )}
    </TraceAttributionProvider>
  );
}
