"use client";

import {
  AomiApiError,
  type ScheduledThreadView,
  type Workflow,
  type WorkflowRun,
} from "@aomi-labs/client";
import { useAomiRuntime } from "@aomi-labs/react";
import { Fragment, useState } from "react";
import type { MenuItem } from "@/account/account-management/controls";
import {
  CalendarBlankIcon,
  ChatCircleIcon,
  PencilSimpleIcon,
  PlayIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { Menu } from "@/ui/aomi/menu";
import { type Ask } from "./ask";
import {
  ConditionProgram,
  Dialog,
  Disclosure,
  Folds,
  OpenRow,
  Rows,
  Section,
} from "./dialog";
import { useOpenWorkflows } from "./frame";
import { type Panel } from "./hub";
import { Instructions, runLabel } from "./inputs";
import { KindIcon, Mark } from "./mark";
import {
  cadence,
  mainRun,
  purpose,
  reading,
  runKind,
  runName,
  SHOWN,
} from "./model";
import { PackageNames, whenCondition } from "./plan";
import { RecentRuns, RunRow, WaitingCard } from "./receipt";
import { RemovalMenu } from "./removal-menu";
import { When } from "./when";

export function RemoveWorkflow({
  workflow,
  items,
  onRemoved,
}: {
  workflow: Workflow;
  items: MenuItem[];
  onRemoved: () => void;
}) {
  const { account } = useAomiRuntime();
  return (
    <RemovalMenu
      subject="Workflow"
      items={items}
      description={
        <>
          Deleting <strong className="break-words">{workflow.name}</strong>{" "}
          cancels its schedules. Past runs stay in Runs.
        </>
      }
      remove={async () => {
        try {
          const { removed } = await account.removeWorkflow(
            workflow.id,
            workflow.version,
          );
          if (!removed) throw new Error();
        } catch (error) {
          return error instanceof AomiApiError && error.status === 409
            ? "This workflow changed. Reopen it before deleting it."
            : "Couldn’t delete the workflow. Refresh and try again.";
        }
        onRemoved();
      }}
    />
  );
}

/** The workflow's code or instructions, one file at a time. */
function Files({ item }: { item: Workflow }) {
  const [chosen, choose] = useState(mainRun(item).file);
  const file = item.files.find(({ path }) => path === chosen)!;
  return (
    <>
      {item.files.length > 1 && (
        <Menu
          look="field"
          label="File"
          value={chosen}
          onChange={choose}
          options={item.files.map(({ path }) => ({
            id: path,
            label: path,
            leading: <KindIcon kind={runKind({ file: path })} size={16} />,
          }))}
        />
      )}
      {runKind({ file: chosen }) === "script" ? (
        <ConditionProgram program={file.text} />
      ) : (
        <Instructions
          body={file.text}
          inputs={item.runs.find((r) => r.file === chosen)?.inputs ?? []}
        />
      )}
    </>
  );
}

/** What a schedule starts on, when it does so next and whether it asks. */
function ScheduleRow({
  task,
  item,
  select,
}: {
  task: ScheduledThreadView;
  item: Workflow;
  select: () => void;
}) {
  const condition = task.kind === "condition";
  const now = condition && reading(task.last_observed);
  const detail = [
    runName(task.workflow_run, item),
    task.paused
      ? "Paused"
      : condition
        ? now && "Now " + now
        : task.next_run_at && (
            <>
              Next run <When at={task.next_run_at} due inline />
            </>
          ),
    task.permission === "ask" && "asks you before signing",
    task.permission === "automatic" && "signs without asking",
    task.workflow_version &&
      task.workflow_version < item.version &&
      `uses v${task.workflow_version}`,
  ].filter(Boolean);
  return (
    <OpenRow
      title={condition ? whenCondition(task.condition_summary) : cadence(task)}
      detail={detail.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && " · "}
          {part}
        </Fragment>
      ))}
      select={select}
    />
  );
}

export function Detail({
  item,
  tasks,
  runs,
  waiting,
  close,
  ask,
  change,
  onRemoved,
}: {
  item: Workflow;
  tasks: ScheduledThreadView[];
  /** This workflow's recent runs, newest first. */
  runs: WorkflowRun[];
  /** The one that stops for the person. */
  waiting?: WorkflowRun;
  close: () => void;
  ask: Ask;
  change: (p: Panel) => void;
  onRemoved: () => void;
}) {
  const main = mainRun(item);
  const script = runKind(main) === "script";
  const several = item.runs.length > 1;
  const open = useOpenWorkflows();
  const [history, showHistory] = useState(false);
  const show = (run: WorkflowRun) => open("runs", run.thread_id);
  if (history)
    return (
      <RecentRuns
        title={item.name}
        runs={runs}
        workflow={item}
        select={show}
        back={() => showHistory(false)}
        close={close}
      />
    );
  const recent = runs.filter((r) => r !== waiting);
  return (
    <Dialog
      title={item.name}
      description={
        <>
          {item.description && (
            <span className="type-row text-aomi-fg mt-1 mb-1.5 block font-normal">
              {item.description}
            </span>
          )}
          <span className="flex min-h-5 flex-wrap items-center gap-x-2">
            {several ? (
              item.runs.length + " runs"
            ) : (
              <>
                {purpose(main)}
                {main.packages.length > 0 && (
                  <>
                    <span aria-hidden>·</span>
                    <PackageNames ids={main.packages} />
                  </>
                )}
              </>
            )}
            <span aria-hidden>·</span>v{item.version}
          </span>
        </>
      }
      leading={<Mark workflow={item} />}
      close={close}
      menu={
        <RemoveWorkflow
          workflow={item}
          onRemoved={onRemoved}
          items={[
            ...item.runs
              .filter((run) => runKind(run) === "instructions")
              .map((run) => ({
                label: "Edit " + (runName(run.name, item) ?? "workflow"),
                icon: PencilSimpleIcon,
                onSelect: () => change({ step: "write", item, run }),
              })),
            ...(several || script
              ? [
                  {
                    label: "Ask Aomi",
                    icon: ChatCircleIcon,
                    onSelect: () =>
                      ask(
                        `Edit the ${several ? "workflow" : "script"} “${item.name}” with`,
                      ),
                  },
                ]
              : []),
          ]}
        />
      }
      actions={
        !several && (
          <>
            <AomiButton
              onClick={() => change({ step: "schedule", item, run: main })}
            >
              <CalendarBlankIcon className="size-4" />
              Schedule
            </AomiButton>
            <AomiButton
              variant="primary"
              onClick={() => change({ step: "launch", item, run: main })}
            >
              <PlayIcon className="size-4" />
              Run now
            </AomiButton>
          </>
        )
      }
    >
      {waiting && <WaitingCard run={waiting} select={() => show(waiting)} />}
      {several && (
        <Rows>
          {item.runs.map((run) => {
            const name = runLabel(run.name);
            return (
              <div key={run.name} className="flex items-center gap-3 py-2.5">
                <span className="bg-aomi-surface-2 rounded-control grid size-9 shrink-0 place-items-center">
                  <Mark workflow={item} run={run} />
                </span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="block font-medium">{name}</span>
                  <span className="type-meta text-aomi-muted mt-0.5 block">
                    {[run.about.trim().replace(/\.$/, ""), purpose(run)]
                      .filter(Boolean)
                      .join(". ")}
                    .
                  </span>
                </span>
                <AomiButton
                  size="icon"
                  className="size-9"
                  aria-label={"Schedule " + name}
                  title={"Schedule " + name}
                  onClick={() => change({ step: "schedule", item, run })}
                >
                  <CalendarBlankIcon className="size-4" />
                </AomiButton>
                <AomiButton
                  className="h-9"
                  aria-label={"Run " + name}
                  onClick={() => change({ step: "launch", item, run })}
                >
                  <PlayIcon />
                  Run
                </AomiButton>
              </div>
            );
          })}
        </Rows>
      )}
      {tasks.length > 0 && (
        <Section label={tasks.length === 1 ? "Schedule" : "Schedules"}>
          <Rows>
            {tasks.map((task) => (
              <ScheduleRow
                key={task.id}
                task={task}
                item={item}
                select={() => open("schedules", task.id)}
              />
            ))}
          </Rows>
        </Section>
      )}
      {recent.length > 0 && (
        <Section
          label="Recent runs"
          all={
            runs.length > SHOWN
              ? { count: runs.length, open: () => showHistory(true) }
              : undefined
          }
        >
          <Rows>
            {recent.slice(0, SHOWN).map((run) => (
              <RunRow
                key={run.thread_id}
                run={run}
                name={runName(run.workflow_run, item)}
                select={() => show(run)}
              />
            ))}
          </Rows>
        </Section>
      )}
      <Folds>
        <Disclosure
          title={
            item.files.length > 1
              ? "View files"
              : script
                ? "View script"
                : "View instructions"
          }
          hint={item.files.length > 1 && item.files.length}
          expanded={!item.description}
        >
          <Files key={item.id + item.version} item={item} />
        </Disclosure>
      </Folds>
    </Dialog>
  );
}
