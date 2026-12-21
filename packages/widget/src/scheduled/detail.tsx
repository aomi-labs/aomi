"use client";

import { useContext, useState } from "react";
import {
  AomiApiError,
  type ScheduledThreadView,
  type Workflow,
  type WorkflowRun,
} from "@aomi-labs/client";
import { useAomiRuntime } from "@aomi-labs/react";
import {
  ActionsMenu,
  type MenuItem,
} from "@/account/account-management/controls";
import {
  CalendarBlankIcon,
  CaretRightIcon,
  ChatCircleIcon,
  ClockIcon,
  PencilSimpleIcon,
  PlayIcon,
  TrashIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { ConfirmDialog } from "@/ui/aomi/confirm-dialog";
import { type Ask } from "./ask";
import { ConditionProgram, Dialog, Disclosure } from "./dialog";
import { ScheduledContext } from "./frame";
import { type Panel } from "./hub";
import { InputTag, Instructions } from "./inputs";
import { Pair } from "./launch-review";
import { Mark } from "./mark";
import { cadence, localTime, permissionLabel } from "./model";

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
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await account.removeWorkflow(
        workflow.id,
        workflow.version,
      );
      if (!result.removed) throw new Error();
      setOpen(false);
      onRemoved();
    } catch (error) {
      setError(
        error instanceof AomiApiError && error.status === 409
          ? "This workflow changed. Reopen it before removing it."
          : "Couldn’t remove the workflow. Refresh and try again.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <ActionsMenu
        label="Workflow actions"
        items={[
          edit,
          {
            label: "Remove workflow",
            icon: TrashIcon,
            danger: true,
            onSelect: () => {
              setError("");
              setOpen(true);
            },
          },
        ]}
      />
      <ConfirmDialog
        title="Remove workflow?"
        description={
          <>
            Removing <strong className="break-words">{workflow.name}</strong>{" "}
            cancels its schedules. Past runs stay in Runs.
          </>
        }
        tone="danger"
        confirmLabel="Remove"
        busyLabel="Removing…"
        closeOnConfirm={false}
        open={open}
        onOpenChange={setOpen}
        busy={busy}
        onConfirm={remove}
      >
        {error && (
          <p role="alert" className="type-meta text-aomi-danger">
            {error}
          </p>
        )}
      </ConfirmDialog>
    </>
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
                ? "Open reminder"
                : "Resume wallet review"}
            </span>
            <span className="type-meta text-aomi-muted">
              {localTime(activeRun.started_at)}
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
          {item.packages?.map((id) => (
            <Pair
              key={id}
              name={id}
              value={item.digests?.[id]?.slice(0, 12) ?? ""}
            />
          ))}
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
