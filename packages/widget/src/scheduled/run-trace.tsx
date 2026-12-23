"use client";
import { useState, useEffect } from "react";
import type { WorkflowRun } from "@aomi-labs/client";
import { CaretDownIcon, CircleNotchIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { activityItems } from "@/thread/trace-display";
import { Fold, Grow, StepWindow } from "@/thread/trace-motion";
import { useTraceAttribution } from "@/thread/trace-attribution";
import { activityRows, RowView } from "@/thread/trace-burst";
import { formatDuration } from "@/thread/working-trace";
import { foldRow } from "./dialog";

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
    <span className="text-aomi-muted type-meta font-mono tabular-nums">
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
  const { rows, steps } = activityRows(
    activityItems(
      receipts.map((step, i) => ({
        kind: "tool_call",
        childSeq: step.index ?? i,
        toolName: step.tool,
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
    <div className="min-w-0">
      <button
        type="button"
        disabled={!steps.length}
        aria-expanded={open}
        className={cn(
          "aui-working-trace-header disabled:cursor-default",
          live
            ? "type-row text-aomi-muted flex w-full items-center gap-2.5 text-left"
            : foldRow,
        )}
        onClick={() => setChosen(!open)}
      >
        {live ? (
          <>
            <CircleNotchIcon
              aria-hidden
              className="text-aomi-accent size-4 animate-spin motion-reduce:animate-none"
            />
            <span role="status" className="text-aomi-accent font-medium">
              Working
            </span>
            <Elapsed start={run?.preparing_at ?? run?.started_at ?? start} />
          </>
        ) : seconds && seconds > 0 ? (
          <span>Worked for {formatDuration(seconds)}</span>
        ) : (
          <span>Activity</span>
        )}
        {!!steps.length && (
          <>
            <span className="text-aomi-muted ml-auto font-normal">
              {steps.length} {steps.length === 1 ? "step" : "steps"}
            </span>
            <CaretDownIcon
              size={14}
              className={cn("text-aomi-muted", open && "rotate-180")}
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
            return (
              <Grow key={entry.key} animate={live}>
                <RowView row={entry.row} active={live} live={live} />
              </Grow>
            );
          })}
        </StepWindow>
      </Fold>
    </div>
  );
}
