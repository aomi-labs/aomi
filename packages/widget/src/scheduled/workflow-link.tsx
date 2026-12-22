"use client";

import { useContext, useEffect } from "react";
import {
  ArrowUpRightIcon,
  ClockIcon,
  FlowArrowIcon,
  ReceiptIcon,
} from "@/icons/ui-icons";
import { ScheduledContext, useOpenWorkflows } from "./frame";
import { useWorkflows } from "./use-workflows";

/** A schedule, workflow or run referenced in a chat reply. */
export function WorkflowLink({
  kind,
  value,
}: {
  kind: "schedule" | "workflow" | "run";
  value: string;
}) {
  const context = useContext(ScheduledContext);
  if (!context?.viewer) return <>Reference unavailable</>;
  return <OwnedLink kind={kind} value={value} />;
}

function OwnedLink({
  kind,
  value,
}: {
  kind: "schedule" | "workflow" | "run";
  value: string;
}) {
  const { viewer, tasks, refresh } = useContext(ScheduledContext)!;
  const open = useOpenWorkflows();
  const [id] = value.split("@");
  const {
    data,
    receipt: run,
    watching,
    isLoading,
  } = useWorkflows(kind === "schedule" ? undefined : viewer, {
    runId: kind === "run" ? id : undefined,
  });
  const task = kind === "schedule" && tasks?.find((t) => t.id === id);
  // A schedule made in this chat may be newer than the loaded list.
  const missing = kind === "schedule" && !!tasks && !task;
  useEffect(() => {
    if (missing) refresh();
  }, [missing, refresh]);
  const wf = kind === "workflow" && data?.workflows.find((w) => w.id === id);
  const name = task ? task.intent : wf ? wf.name : run ? run.name : null;
  const Icon = task ? ClockIcon : wf ? FlowArrowIcon : ReceiptIcon;
  if (!name) {
    const pending = kind === "schedule" ? !tasks : isLoading;
    return (
      <span className="text-aomi-muted">
        {pending
          ? "Loading…"
          : kind === "run" && watching
            ? "Waiting for run details…"
            : "Reference unavailable"}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="border-aomi-border hover:bg-aomi-fill-hover text-aomi-fg rounded-control type-control inline-flex max-w-full items-center gap-2 border px-2.5 py-1.5 align-middle"
      onClick={() => {
        if (task) open("schedules", task.id);
        if (wf) open("saved", value);
        if (run) open("runs", run.thread_id);
      }}
    >
      <Icon size={15} />
      <span className="truncate font-medium">{name}</span>
      <span className="text-aomi-muted">
        {wf ? "Workflow" : run ? "Run" : "Schedule"}
      </span>
      <ArrowUpRightIcon size={14} />
    </button>
  );
}
