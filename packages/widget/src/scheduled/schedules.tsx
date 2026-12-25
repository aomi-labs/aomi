"use client";

import { useContext } from "react";
import type { ScheduledThreadView, Workflow } from "@aomi-labs/client";
import {
  CalendarBlankIcon,
  CheckCircleIcon,
  ClockIcon,
  PauseIcon,
  PulseIcon,
} from "@/icons/ui-icons";
import { ScheduledContext, useOpenWorkflows } from "./frame";
import { WorkflowLedger, type StateLabel } from "./ledger";
import { LoadState } from "./load-state";
import { Mark } from "./mark";
import { cadence, requiresDecision, runState, shortTime } from "./model";
import { TriggerIcon } from "./plan";
import { When } from "./when";

export function scheduleStatus(task: ScheduledThreadView): StateLabel {
  const run = task.last_run;
  if (run && requiresDecision(run)) return runState(run);
  if (task.paused)
    return { label: "Paused", tone: task.last_error ? "warning" : undefined };
  if (task.retired === "dead_lettered" || run?.status === "failed")
    return { label: "Last run failed", tone: "danger" };
  if (task.last_error)
    return {
      label: task.kind === "condition" ? "Check failed" : "Schedule error",
      tone: "danger",
    };
  if (task.retired === "expired") return { label: "Expired" };
  if (run && run.status !== "complete") return runState(run);
  if (task.kind === "condition" && !task.retired)
    return { label: "Watching", tone: "accent" };
  if (task.next_run_at != null) return { label: "Scheduled", tone: "accent" };
  if (run) return { label: "Report ready", tone: "success" };
  return { label: task.retired ? "Finished" : "Scheduled" };
}

/** What still runs comes first, soonest next. */
function byState(tasks: ScheduledThreadView[]) {
  const rank = (t: ScheduledThreadView) => (t.retired ? 2 : t.paused ? 1 : 0);
  return tasks
    .filter((t) => !t.manual)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.next_run_at ?? Infinity) - (b.next_run_at ?? Infinity) ||
        0,
    );
}

export function ScheduleList({
  id,
  workflows,
  tools,
}: {
  id?: string;
  workflows?: Workflow[];
  tools: HTMLElement | null;
}) {
  const { tasks, error, fetching, refresh } = useContext(ScheduledContext)!;
  const open = useOpenWorkflows();
  if (!tasks)
    return (
      <LoadState list what="your schedules" failed={error} retry={refresh} />
    );
  return (
    <>
      {id && !fetching && !tasks.some((t) => t.id === id) && (
        <p role="status" className="type-row text-aomi-muted">
          This schedule is no longer available.
        </p>
      )}
      <WorkflowLedger
        kind="schedules"
        tools={tools}
        filters={[
          { id: "Time", leading: <ClockIcon /> },
          { id: "Condition", leading: <PulseIcon /> },
          { id: "Paused", leading: <PauseIcon /> },
          { id: "Finished", leading: <CheckCircleIcon /> },
        ]}
        rows={byState(tasks).map((t) => {
          const source = t.kind === "condition" ? "Condition" : "Time";
          const next = !t.paused && !t.retired && t.next_run_at;
          const description =
            t.kind === "condition"
              ? (t.condition_summary ?? "Saved condition")
              : (cadence(t) ?? "");
          return {
            id: t.id,
            name: t.intent || "Untitled schedule",
            mark: (
              <Mark
                workflow={workflows?.find((w) => w.id === t.workflow_id)}
                packages={t.workflow_id ? undefined : t.condition_packages}
                kind={t.action_kind}
              />
            ),
            icon: <TriggerIcon kind={t.kind} size={14} />,
            description,
            detail: next && (
              <>
                Next <When at={next} due inline />
              </>
            ),
            time: next ? <When at={next} due /> : "–",
            status: scheduleStatus(t),
            search: [description, source, next && shortTime(next)].join(" "),
            group: t.retired ? "Finished" : t.paused ? "Paused" : "Active",
            filters: t.retired
              ? ["Finished"]
              : t.paused
                ? [source, "Paused"]
                : [source],
            open: () => open("schedules", t.id),
          };
        })}
        empty={{
          icon: <CalendarBlankIcon />,
          title: "No schedules yet",
          description:
            "Schedule a saved workflow, or ask Aomi to run something at a time or on a condition.",
        }}
      />
    </>
  );
}
