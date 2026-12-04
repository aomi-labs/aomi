"use client";

import { type FC, useEffect, useMemo, useRef, useState } from "react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { CaretDownIcon, CaretRightIcon } from "@/icons/ui-icons";
import { useChatViewFlag, type TaskRunState } from "@aomi-labs/react";
import {
  contextDisplay,
  contextStepDetail,
  isFinished,
  readOutputDetail,
  type TraceItem as TraceRowItem,
  type TraceToolPart,
} from "@aomi-labs/client/trace";

import { cn } from "@/lib/cn";
import { ToolChipView } from "./tool-chip";
import { useTraceAttribution } from "./trace-attribution";
import { traceIcon } from "./trace-icons";
import {
  burstHeading,
  groupMembers,
  groupRows,
  resultChip,
  stepView,
  type LineSegment,
  type StepView,
  type TraceRow,
} from "./trace-display";
import {
  Arrive,
  Fold,
  Grow,
  StepWindow,
  Swap,
  useFit,
  useFlip,
} from "./trace-motion";
import { agentStepCount, WorkingAgent } from "./working-agent";
import { toDetailString, ToolStepRow } from "./working-trace-rows";

export type DisplayToolPart = ToolCallMessagePart &
  Pick<TraceToolPart, "display" | "running">;
type TraceItem = TraceRowItem<DisplayToolPart, TaskRunState>;

type Step = {
  item: TraceItem;
  view: StepView;
  /** A tool step may fold into a group row. */
  groupable: boolean;
  argsText?: string;
  detailText?: string;
};

/** A line stays this long before it may change again. */
const DWELL_MS = 900;
/** Calls that arrive together settle into one change. */
const SETTLE_MS = 160;

/** How many steps the line speaks for, in calm beats. */
function useBeat(count: number, live: boolean): { from: number; to: number } {
  const [beat, setBeat] = useState({
    from: 0,
    to: live ? Math.min(count, 1) : count,
  });
  const changed = useRef(0);
  const started = useRef(false);
  useEffect(() => {
    if (!live) {
      setBeat({ from: 0, to: count });
      return;
    }
    if (count === beat.to) return;
    const wait = Math.max(SETTLE_MS, changed.current + DWELL_MS - Date.now());
    const timer = setTimeout(() => {
      changed.current = Date.now();
      // The first call of a batch shows at once; its batch keeps it.
      const first = !started.current;
      started.current = true;
      setBeat((before) => ({
        from: first ? 0 : Math.min(before.to, count - 1),
        to: count,
      }));
    }, wait);
    return () => clearTimeout(timer);
  }, [count, live, beat.to]);
  return live
    ? {
        from: Math.min(beat.from, Math.max(0, count - 1)),
        to: Math.min(beat.to, count),
      }
    : { from: 0, to: count };
}

const argsTextOf = (tool: DisplayToolPart) =>
  tool.argsText && tool.argsText !== "undefined" ? tool.argsText : undefined;

function toStep(item: TraceItem): Step {
  switch (item.kind) {
    case "tool": {
      const { tool } = item;
      const done = isFinished(tool);
      return {
        item,
        view: stepView(tool.toolName, tool.display, done, tool.result),
        groupable: true,
        argsText: argsTextOf(tool),
        detailText: done ? toDetailString(tool.result) : undefined,
      };
    }
    case "read": {
      const last = item.parts[item.parts.length - 1]!;
      const done = item.parts.every(isFinished);
      return {
        item,
        view: stepView(last.toolName, last.display, done, last.result),
        groupable: false,
        detailText: readOutputDetail(item.parts),
      };
    }
    case "context":
      return {
        item,
        view: stepView(
          "context",
          contextDisplay(item.step),
          item.step.kind !== "compacting",
        ),
        groupable: false,
        detailText: contextStepDetail(item.step),
      };
    case "agent": {
      const done = item.run?.status !== "running";
      return {
        item,
        view: {
          ...stepView(
            item.run?.label || item.tool?.toolName || "task",
            item.tool?.display,
            done,
          ),
          outcome: item.run?.status === "failed" ? "failed" : "success",
        },
        groupable: false,
      };
    }
    case "note":
      throw new Error("notes are not steps");
  }
}

const LineText: FC<{ segments: readonly LineSegment[] }> = ({ segments }) => (
  <>
    {segments.map((segment, index) => (
      <span
        key={index}
        className={
          segment.quiet
            ? "text-aomi-muted group-hover/line:text-aomi-fg font-normal transition-colors"
            : "text-aomi-fg font-medium"
        }
      >
        {segment.text}
      </span>
    ))}
  </>
);

/** One open row: a step, an agent, or a group whose members open beneath it. */
const RowView: FC<{ row: TraceRow<Step>; active: boolean; live: boolean }> = ({
  row,
  active,
  live,
}) => {
  if (row.kind === "group")
    return (
      <ToolStepRow
        viewKey={`group:${row.steps[0]!.item.key}`}
        view={row.view}
        members={groupMembers(row.steps).map((step) => ({
          key: step.item.key,
          view: step.view,
          argsText: step.argsText,
          detailText: step.detailText,
        }))}
        active={active && !row.view.done}
        animate={false}
        animateUpdates={live}
      />
    );
  const { item, view, argsText, detailText } = row.step;
  if (item.kind === "agent")
    return (
      <div className="py-[7px]">
        <WorkingAgent
          agentId={item.agentId}
          run={item.run}
          tool={item.tool}
          active={active}
          animate={false}
        />
      </div>
    );
  return (
    <ToolStepRow
      viewKey={item.key}
      view={view}
      argsText={argsText}
      detailText={detailText}
      active={active && !view.done}
      animate={false}
      animateUpdates={live}
    />
  );
};

/**
 * One burst of tool calls: a single quiet line that opens into its steps.
 * A burst of one step is just its row.
 */
export const TraceBurst: FC<{
  viewKey: string;
  items: readonly TraceItem[];
  /** The newest burst of a running turn. */
  live: boolean;
  /** The turn is still running, so new rows may animate. */
  animate: boolean;
  /** The reader opened or closed this line. */
  onTouch?: () => void;
}> = ({ viewKey, items, live, animate, onTouch }) => {
  const steps = useMemo(() => items.map(toStep), [items]);
  const { packages } = useTraceAttribution();
  const [open, setOpen] = useChatViewFlag(`${viewKey}:line`, false);
  const [all, setAll] = useChatViewFlag(`${viewKey}:all`, false);
  const beat = useBeat(steps.length, live);
  const mounted = useRef(0);
  useEffect(() => {
    mounted.current = steps.length;
  });

  const shown = steps.slice(0, Math.max(1, beat.to));
  const plain = live && !open;
  const [from, to] = plain
    ? [beat.from, Math.max(beat.from + 1, beat.to)]
    : [0, Math.max(1, beat.to)];
  const part = plain ? steps.slice(from, to) : shown;
  const rows = useMemo(() => groupRows(steps), [steps]);
  // The visible slice's rows: the whole burst's when nothing is cut off.
  const partRows = useMemo(
    () =>
      from === 0 && to >= steps.length
        ? rows
        : groupRows(steps.slice(from, to)),
    [from, to, steps, rows],
  );
  // While it runs, the line says what is happening now; context never leads.
  const running = plain
    ? part.findLast((step) => !step.view.done && !step.view.quiet)
    : undefined;
  const line = running
    ? {
        text: running.view.title,
        segments: [{ text: running.view.title, quiet: false }],
        icon: running.view.icon,
      }
    : burstHeading(partRows);
  const result = open ? undefined : resultChip(partRows);
  const Icon = traceIcon(line.icon, packages);
  const count = shown.reduce(
    (total, { item }) =>
      total + 1 + (item.kind === "agent" ? agentStepCount(item.run) : 0),
    0,
  );
  const failed = live
    ? 0
    : steps.filter((step) => step.view.outcome === "failed").length;
  // Fit first, so what slides starts from the final layout.
  const fit = useFit<HTMLButtonElement>(
    line.text,
    // What else sets the line's width.
    [line.icon, result?.label ?? "", count, failed].join("\u0000"),
  );
  const flip = useFlip<HTMLButtonElement>();

  if (steps.length === 1)
    return (
      <Arrive animate={animate} className="aui-trace-burst">
        <RowView row={rows[0]!} active={live} live={live} />
      </Arrive>
    );

  return (
    <Arrive animate={animate} className="aui-trace-burst -ml-[1.5px]">
      <button
        ref={(node) => {
          fit.current = node;
          flip.current = node;
        }}
        type="button"
        aria-expanded={open}
        onClick={() => {
          onTouch?.();
          setOpen((value) => !value);
        }}
        className="group/line focus-visible:outline-aomi-accent rounded-control type-row relative flex min-h-7 w-fit max-w-full items-center gap-2.5 text-left font-normal outline-offset-[3px] focus-visible:outline-2"
      >
        <span className="text-aomi-muted group-hover/line:text-aomi-fg flex w-4 shrink-0 justify-center transition-colors">
          <Swap id={line.icon}>
            <span className="flex size-4 items-center justify-center">
              <Icon className="block size-4 shrink-0" />
            </span>
          </Swap>
        </span>
        <Swap id={line.text} fitText>
          <LineText segments={line.segments} />
        </Swap>
        {result && (
          <span data-fit-box className="flex shrink-0 gap-1.5">
            <span
              data-fit
              data-flip={`pill:${result.label}`}
              data-testid="trace-result-chip"
              className="flex shrink-0"
            >
              <ToolChipView chip={result} compact />
            </span>
          </span>
        )}
        {count > 1 && !("neutral" in line) && (
          <span
            data-flip="count"
            className="text-aomi-muted type-meta shrink-0 whitespace-nowrap tabular-nums"
          >
            {count} steps
          </span>
        )}
        {failed > 0 && (
          <span
            data-flip="failed"
            className="text-aomi-muted type-meta shrink-0 whitespace-nowrap"
          >
            {failed} failed
          </span>
        )}
        <span data-flip="arrow" className="shrink-0">
          <CaretRightIcon
            className={cn(
              "text-aomi-muted group-hover/line:text-aomi-fg duration-slow size-3 opacity-75 transition-[rotate,opacity,color] group-hover/line:opacity-100",
              open && "rotate-90",
            )}
          />
        </span>
      </button>
      <Fold open={open}>
        <div className="pb-1 pt-1.5">
          <StepWindow
            open={open}
            live={live}
            count={rows.length}
            expanded={all}
            onExpandedChange={setAll}
            more={(expanded) => (
              <>
                <CaretDownIcon
                  className={cn(
                    "duration-slow mx-0.5 size-3 opacity-75 transition-[rotate]",
                    expanded && "rotate-180",
                  )}
                />
                {/* Every step, group members included, as the line counts them. */}
                {expanded ? "Show fewer" : `Show all ${steps.length} steps`}
              </>
            )}
          >
            {rows.map((row, index) => (
              <Grow
                key={
                  row.kind === "group" ? `group:${row.key}` : row.step.item.key
                }
                animate={
                  animate &&
                  open &&
                  index >= mounted.current &&
                  mounted.current > 0
                }
              >
                <RowView
                  row={row}
                  active={live && index === rows.length - 1}
                  live={live}
                />
              </Grow>
            ))}
          </StepWindow>
        </div>
      </Fold>
    </Arrive>
  );
};
