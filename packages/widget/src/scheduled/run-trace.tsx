"use client";
import { useState, useEffect } from "react";
import type { WorkflowRun } from "@aomi-labs/client";
import { AomiMark } from "@/ui/aomi-mark";
import {
  CaretRightIcon,
  WarningCircleIcon,
  CheckCircleIcon,
  ClockIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { activityViews, stepView } from "@/thread/trace-display";
import { Fold, Grow, StepWindow } from "@/thread/trace-motion";
import { ToolStepRow } from "@/thread/working-trace-rows";
import { formatDuration } from "@/thread/working-trace";

function Elapsed({ start }: { start: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.floor(now / 1000) - start;
  return (
    <span className="text-aomi-muted type-meta tabular-nums">
      {seconds > 0 ? formatDuration(seconds) : "0s"}
    </span>
  );
}

export function RunTrace({ run, live }: { run?: WorkflowRun; live: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [chosen, setChosen] = useState<boolean>();
  const steps = run?.steps ?? [];
  const open = !!steps.length && (chosen ?? live);
  const [start] = useState(() => Date.now() / 1000);
  const views = activityViews(steps, (step) =>
    step.display && step.tool
      ? stepView(
          step.tool,
          step.display,
          step.status !== "running",
          step.status === "error"
            ? { is_error: true }
            : step.status === "running"
              ? undefined
              : "Completed",
        )
      : undefined,
  );
  if (!live && !steps.length) return null;
  const seconds =
    run && run.last_active_at - (run.preparing_at ?? run.started_at);
  return (
    <div
      className={cn(
        "min-w-0",
        !live && "border-aomi-border-soft border-t pt-3",
      )}
    >
      <button
        type="button"
        disabled={!steps.length}
        aria-expanded={open}
        className="aui-working-trace-header type-row text-aomi-muted flex w-full items-center gap-2.5 text-left disabled:cursor-default"
        onClick={() => setChosen(!open)}
      >
        <AomiMark className="text-aomi-fg" size={live ? 26 : 20} />
        {live ? (
          <>
            <span role="status" className="aui-working-shimmer font-medium">
              Working
            </span>
            <Elapsed start={run?.preparing_at ?? run?.started_at ?? start} />
          </>
        ) : seconds && seconds > 0 ? (
          <span>
            Worked for{" "}
            <span className="text-aomi-fg font-medium">
              {formatDuration(seconds)}
            </span>
          </span>
        ) : (
          <span>Activity</span>
        )}
        {!!steps.length && (
          <>
            <span className="type-meta">
              {steps.length} {steps.length === 1 ? "step" : "steps"}
            </span>
            <CaretRightIcon
              size={14}
              className={cn(
                "ml-auto transition-transform",
                open && "rotate-90",
              )}
            />
          </>
        )}
      </button>
      <Fold open={open}>
        <StepWindow
          open={open}
          live={live}
          flat
          count={steps.length}
          expanded={expanded}
          onExpandedChange={setExpanded}
        >
          {steps.map((step, i) => {
            const view = views[i];
            const key = run!.thread_id + ":" + (step.index ?? i);
            const active = step.status === "running";
            const failed = ["error", "failed", "interrupted"].includes(
              step.status,
            );
            const Icon = failed
              ? WarningCircleIcon
              : active
                ? ClockIcon
                : CheckCircleIcon;
            return (
              <Grow key={key} animate={live}>
                {view ? (
                  <ToolStepRow
                    viewKey={key}
                    active={active}
                    animate={false}
                    animateUpdates={live}
                    view={view}
                    detailText={step.detail ?? undefined}
                  />
                ) : (
                  <div className="type-meta flex items-start gap-2.5 py-2.5">
                    <Icon
                      size={16}
                      className={cn(
                        "shrink-0",
                        failed ? "text-aomi-danger" : "text-aomi-muted",
                      )}
                    />
                    <span className="min-w-0 break-words">{step.label}</span>
                  </div>
                )}
              </Grow>
            );
          })}
        </StepWindow>
      </Fold>
    </div>
  );
}
