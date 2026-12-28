"use client";

import {
  AomiApiError,
  type ScheduledThreadView,
  type Workflow,
  type WorkflowRun,
} from "@aomi-labs/client";
import { useAomiRuntime } from "@aomi-labs/react";
import { useState } from "react";
import type { MenuItem } from "@/account/account-management/controls";
import {
  CalendarBlankIcon,
  CaretRightIcon,
  ChatCircleIcon,
  PencilSimpleIcon,
  PlayIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { Fact } from "@/ui/aomi/fact";
import { Menu } from "@/ui/aomi/menu";
import { type Ask } from "./ask";
import {
  ConditionProgram,
  Dialog,
  Disclosure,
  Facts,
  Folds,
  rowButton,
  Section,
} from "./dialog";
import { useOpenWorkflows } from "./frame";
import { type Panel } from "./hub";
import { inputLabel, Instructions, runLabel } from "./inputs";
import { KindIcon, Mark } from "./mark";
import {
  cadence,
  mainRun,
  permissionLabel,
  purpose,
  runKind,
  runName,
  runPackages,
  runState,
} from "./model";
import { PackageNames, whenCondition } from "./plan";
import { RunRow } from "./receipt";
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

export function Detail({
  item,
  tasks,
  runs,
  activeRun,
  close,
  ask,
  change,
  onRemoved,
}: {
  item: Workflow;
  tasks: ScheduledThreadView[];
  /** This workflow's recent runs, newest first. */
  runs: WorkflowRun[];
  activeRun?: WorkflowRun;
  close: () => void;
  ask: Ask;
  change: (p: Panel) => void;
  onRemoved: () => void;
}) {
  const main = mainRun(item);
  const script = runKind(main) === "script";
  const several = item.runs.length > 1;
  const packages = [...new Set(item.runs.flatMap(runPackages))];
  const open = useOpenWorkflows();
  // The run in progress already has its own row at the top.
  const recent = runs.filter((r) => r.thread_id !== activeRun?.thread_id);
  return (
    <Dialog
      title={item.name}
      description={
        (several
          ? item.runs.length + " runs"
          : script
            ? "Script"
            : "Instructions") +
        " · v" +
        item.version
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
              <CalendarBlankIcon />
              Schedule
            </AomiButton>
            <AomiButton
              variant="primary"
              onClick={() => change({ step: "launch", item, run: main })}
            >
              <PlayIcon />
              Run now
            </AomiButton>
          </>
        )
      }
    >
      {activeRun && (
        <button
          type="button"
          className="bg-aomi-surface-2 hover:bg-aomi-hover rounded-card flex w-full items-center gap-3 px-4 py-3 text-left"
          onClick={() => open("runs", activeRun.thread_id)}
        >
          <span className="min-w-0 flex-1">
            <span className="block font-medium">
              {runState(activeRun).label}
            </span>
            <span className="text-aomi-muted">
              <When at={activeRun.started_at} />
            </span>
          </span>
          <CaretRightIcon size={14} />
        </button>
      )}
      {item.description && <p className="type-body">{item.description}</p>}
      {several && (
        <Section label="Runs">
          {item.runs.map((run) => {
            const name = runLabel(run.name);
            return (
              <div key={run.name} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="block font-medium">{name}</span>
                  {run.about && <span className="block">{run.about}</span>}
                  <span className="text-aomi-muted">{purpose(run)}</span>
                </span>
                <AomiButton
                  size="icon"
                  variant="ghost"
                  aria-label={"Schedule " + name}
                  title={"Schedule " + name}
                  onClick={() => change({ step: "schedule", item, run })}
                >
                  <CalendarBlankIcon />
                </AomiButton>
                <AomiButton
                  size="icon"
                  aria-label={"Run " + name}
                  title={"Run " + name}
                  onClick={() => change({ step: "launch", item, run })}
                >
                  <PlayIcon />
                </AomiButton>
              </div>
            );
          })}
        </Section>
      )}
      <Facts>
        {!several && <Fact label="Purpose">{purpose(main)}</Fact>}
        {!several && main.inputs.length > 0 && (
          <Fact label={main.inputs.length === 1 ? "Input" : "Inputs"}>
            {main.inputs.map((i) => inputLabel(i.name)).join(", ")}
          </Fact>
        )}
        {packages.length > 0 && (
          <Fact label={packages.length === 1 ? "Package" : "Packages"}>
            <PackageNames ids={packages} />
          </Fact>
        )}
      </Facts>
      {tasks.length > 0 && (
        <Section label="Schedules">
          {tasks.map((t) => (
            <button
              type="button"
              className={rowButton}
              key={t.id}
              onClick={() => open("schedules", t.id)}
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium [overflow-wrap:anywhere]">
                  {t.kind === "condition"
                    ? whenCondition(t.condition_summary)
                    : cadence(t)}
                </span>
                <span className="text-aomi-muted">
                  {[
                    runName(t.workflow_run, item),
                    t.paused
                      ? "Paused"
                      : t.permission && permissionLabel(t.permission),
                    t.workflow_version &&
                      t.workflow_version < item.version &&
                      `Uses v${t.workflow_version}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <CaretRightIcon size={14} />
            </button>
          ))}
        </Section>
      )}
      {recent.length > 0 && (
        <Section label="Recent runs">
          {recent.slice(0, 3).map((run) => (
            <RunRow
              key={run.thread_id}
              run={run}
              name={runName(run.workflow_run, item)}
              select={() => open("runs", run.thread_id)}
            />
          ))}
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
          expanded={!item.description}
        >
          <Files key={item.id + item.version} item={item} />
        </Disclosure>
      </Folds>
    </Dialog>
  );
}
