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
import { activityItems } from "@/thread/trace-display";
import { Fold, Grow, StepWindow } from "@/thread/trace-motion";
import { useTraceAttribution } from "@/thread/trace-attribution";
import { activityRows, RowView } from "@/thread/trace-burst";
import { formatDuration } from "@/thread/working-trace";

type Step = WorkflowRun["steps"][number];

function Elapsed({ start }: { start: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.floor(now / 1000 - start);
  if (seconds < 1) return null;
  return (
    <span className="text-aomi-muted type-meta tabular-nums">
      {formatDuration(seconds)}
    </span>
  );
}

const failedStep = (step: Step) =>
  ["error", "failed", "interrupted"].includes(step.status);

/** Chat drops a failed program or read that a later step made good. A write,
 * simulation or signature that failed always stays. */
const recovered = (step: Step, i: number, steps: Step[]) =>
  failedStep(step) &&
  (step.tool === "run_code" || (step.display?.tier ?? 1) > 1) &&
  steps
    .slice(i + 1)
    .some((next) => !failedStep(next) && next.status !== "running");

export function RunTrace({ run, live }: { run?: WorkflowRun; live: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [chosen, setChosen] = useState<boolean>();
  const { wallets } = useTraceAttribution();
  const receipts = (run?.steps ?? []).filter(
    (step, i, steps) => !recovered(step, i, steps),
  );
  // Older receipts carry only a label. Every identified tool uses the chat row.
  const legacy = new Set(
    receipts.flatMap((step, i) =>
      step.tool ? [] : [step.tool_call_id ?? `step:${step.index ?? i}`],
    ),
  );
  const { rows, steps } = activityRows(
    activityItems(
      receipts.map((step, i) => ({
        kind: "tool_call",
        childSeq: step.index ?? i,
        toolName: step.tool ?? step.label,
        toolCallId: step.tool_call_id,
        sourceCallId: step.source_call_id,
        display: step.display,
        args: undefined,
        resultPreview: step.detail ?? "",
        running: step.status === "running",
        failed: failedStep(step),
      })),
    ),
    wallets,
    run?.thread_id ?? "preparing",
  );
  const open = !!steps.length && (chosen ?? live);
  const [start] = useState(() => Date.now() / 1000);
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
          count={rows.length}
          stepCount={steps.length}
          expanded={expanded}
          onExpandedChange={setExpanded}
        >
          {rows.map((entry) => {
            if (!("row" in entry)) return null;
            const { row, key } = entry;
            const view = row.kind === "step" ? row.step.view : row.view;
            const labelOnly =
              row.kind === "step" &&
              row.step.item.kind === "tool" &&
              legacy.has(row.step.item.tool.toolCallId);
            const failed = view.outcome === "failed";
            const Icon = failed
              ? WarningCircleIcon
              : !view.done
                ? ClockIcon
                : CheckCircleIcon;
            return (
              <Grow key={key} animate={live}>
                {!labelOnly ? (
                  <RowView row={row} active={live} live={live} />
                ) : (
                  <div className="type-meta flex items-start gap-2.5 py-2.5">
                    <Icon
                      size={16}
                      className={cn(
                        "shrink-0",
                        failed ? "text-aomi-danger" : "text-aomi-muted",
                      )}
                    />
                    <span className="min-w-0 break-words">{view.title}</span>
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
