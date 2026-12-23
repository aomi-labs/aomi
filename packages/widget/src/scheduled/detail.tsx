"use client";

import {
  AomiApiError,
  type ScheduledThreadView,
  type Workflow,
  type WorkflowRun,
} from "@aomi-labs/client";
import { useAomiRuntime } from "@aomi-labs/react";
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
import { inputLabel, Instructions } from "./inputs";
import { Mark } from "./mark";
import { cadence, permissionLabel } from "./model";
import { PackageNames, whenCondition } from "./plan";
import { RunRow } from "./receipt";
import { RemovalMenu } from "./removal-menu";
import { When } from "./when";

export function RemoveWorkflow({
  workflow,
  edit,
  onRemoved,
}: {
  workflow: Workflow;
  edit: MenuItem;
  onRemoved: () => void;
}) {
  const { account } = useAomiRuntime();
  return (
    <RemovalMenu
      subject="Workflow"
      verb="Remove"
      items={[edit]}
      description={
        <>
          Removing <strong className="break-words">{workflow.name}</strong>{" "}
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
            ? "This workflow changed. Reopen it before removing it."
            : "Couldn’t remove the workflow. Refresh and try again.";
        }
        onRemoved();
      }}
    />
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
  const script = item.kind === "script";
  const open = useOpenWorkflows();
  // The run in progress already has its own row at the top.
  const recent = runs.filter((r) => r.thread_id !== activeRun?.thread_id);
  return (
    <Dialog
      title={item.name}
      description={(script ? "Script" : "Instructions") + " · v" + item.version}
      leading={<Mark workflow={item} />}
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
                ? ask(`Edit the script “${item.name}” with`)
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
      {activeRun && (
        <button
          type="button"
          className="bg-aomi-surface-2 hover:bg-aomi-hover rounded-card flex w-full items-center gap-3 px-4 py-3 text-left"
          onClick={() => open("runs", activeRun.thread_id)}
        >
          <span className="min-w-0 flex-1">
            <span className="block font-medium">
              {activeRun.status === "review"
                ? "A run is ready to prepare"
                : "A transaction is waiting for you"}
            </span>
            <span className="text-aomi-muted">
              <When at={activeRun.started_at} />
            </span>
          </span>
          <CaretRightIcon size={14} />
        </button>
      )}
      {item.description && <p className="type-body">{item.description}</p>}
      <Facts>
        {item.intent && (
          <Fact label="Purpose">
            {item.intent === "transaction"
              ? "Prepares transactions"
              : "Report, read only"}
          </Fact>
        )}
        {item.inputs.length > 0 && (
          <Fact label={item.inputs.length === 1 ? "Input" : "Inputs"}>
            {item.inputs.map((i) => inputLabel(i.name)).join(", ")}
          </Fact>
        )}
        {!!item.packages?.length && (
          <Fact label={item.packages.length === 1 ? "Package" : "Packages"}>
            <PackageNames ids={item.packages} />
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
              select={() => open("runs", run.thread_id)}
            />
          ))}
        </Section>
      )}
      <Folds>
        <Disclosure
          title={script ? "View script" : "View instructions"}
          expanded={!item.description}
        >
          {script ? (
            <ConditionProgram program={item.body} />
          ) : (
            <Instructions body={item.body} inputs={item.inputs} />
          )}
        </Disclosure>
      </Folds>
    </Dialog>
  );
}
