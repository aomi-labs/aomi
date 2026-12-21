"use client";

import { useContext } from "react";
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
  ClockIcon,
  PencilSimpleIcon,
  PlayIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { Fact } from "@/ui/aomi/fact";
import { type Ask } from "./ask";
import { ConditionProgram, Dialog, Disclosure } from "./dialog";
import { ScheduledContext } from "./frame";
import { type Panel } from "./hub";
import { InputTag, Instructions } from "./inputs";
import { Mark } from "./mark";
import { cadence, permissionLabel } from "./model";
import { PackageNames, TriggerIcon, whenCondition } from "./plan";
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
  activeRun,
  close,
  ask,
  change,
  onRemoved,
}: {
  item: Workflow;
  tasks: ScheduledThreadView[];
  activeRun?: WorkflowRun;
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
          className="aomi-menu-row bg-aomi-surface-2 rounded-control flex w-full items-center gap-2 p-3 text-left"
          onClick={() => {
            close();
            open(activeRun.job_id, activeRun.thread_id);
          }}
        >
          <ClockIcon size={16} />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">
              {activeRun.status === "review"
                ? "A run is ready to prepare"
                : "A transaction is waiting for you"}
            </span>
            <span className="type-meta text-aomi-muted">
              <When at={activeRun.started_at} />
            </span>
          </span>
          <CaretRightIcon size={14} />
        </button>
      )}
      {script ? (
        item.description && <p>{item.description}</p>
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
      {script && (
        <Disclosure title="View script" expanded={!item.description}>
          <ConditionProgram program={item.body} />
          {!!item.packages?.length && (
            <Fact label="Packages">
              <PackageNames ids={item.packages} />
            </Fact>
          )}
        </Disclosure>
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
              <TriggerIcon kind={t.kind} />
              <span className="min-w-0 flex-1 truncate">
                {t.kind === "condition"
                  ? whenCondition(t.condition_summary)
                  : cadence(t)}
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
        {item.intent === "transaction"
          ? "You’ll review the transactions before signing."
          : item.intent === "report"
            ? "This workflow only reads data."
            : script
              ? "The script runs without an agent. Ask Aomi to change its steps."
              : "Aomi follows these instructions in an isolated run."}
      </p>
    </Dialog>
  );
}
