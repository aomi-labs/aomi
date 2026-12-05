"use client";

import { type FC, useEffect, useMemo, useRef, useState } from "react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import type { DisplayChip } from "@aomi-labs/client";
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
  foldMoved,
  groupMembers,
  groupRows,
  stepView,
  type StepView,
  type TraceRow,
} from "./trace-display";
import { Arrive, Fold, Grow, StepWindow, Swap, useFlip } from "./trace-motion";
import { useRowFit } from "./row-fit";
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

/** A header stays this long before the next step rolls in. */
const DWELL_MS = 900;
/** Calls that arrive together settle into one change. */
const SETTLE_MS = 160;

/** How many steps have rolled into the header, in calm beats. */
function useBeat(count: number, live: boolean): number {
  const [beat, setBeat] = useState(live ? Math.min(count, 1) : count);
  const changed = useRef(0);
  useEffect(() => {
    if (!live || count === beat) return;
    const wait = Math.max(SETTLE_MS, changed.current + DWELL_MS - Date.now());
    const timer = setTimeout(() => {
      changed.current = Date.now();
      setBeat(count);
    }, wait);
    return () => clearTimeout(timer);
  }, [count, live, beat]);
  return live ? Math.min(beat, count) : count;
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

const rowKey = (row: TraceRow<Step>) =>
  row.kind === "group" ? `group:${row.steps[0]!.item.key}` : row.step.item.key;

const rowView = (row: TraceRow<Step>) =>
  row.kind === "group" ? row.view : row.step.view;

/** The pills a row shows in the list; an agent's row shows none. */
const rowChips = (row: TraceRow<Step>) =>
  row.kind === "step" && row.step.item.kind === "agent"
    ? []
    : rowView(row).chips;

/** One open row: a step, an agent, or a group whose members open beneath it. */
const RowView: FC<{
  row: TraceRow<Step>;
  /** The pills of the row above, if any. */
  above?: readonly DisplayChip[];
  active: boolean;
  live: boolean;
}> = ({ row, above, active, live }) => {
  if (row.kind === "group")
    return (
      <ToolStepRow
        viewKey={rowKey(row)}
        view={row.view}
        above={above}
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
      above={above}
      argsText={argsText}
      detailText={detailText}
      active={active && !view.done}
      animate={false}
      animateUpdates={live}
    />
  );
};

/** One burst of tool calls, one step or many: a header that opens into its
 * steps. Closed, it shows the newest non-quiet step's own row on one line
 * (icon, title, every pill that fits), each new step rolling in, and how
 * many steps there are. */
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
  const steps = useMemo(() => foldMoved(items.map(toStep)), [items]);
  const { packages } = useTraceAttribution();
  const [open, setOpen] = useChatViewFlag(`${viewKey}:line`, false);
  const [all, setAll] = useChatViewFlag(`${viewKey}:all`, false);
  const beat = useBeat(steps.length, live);
  const mounted = useRef(0);
  useEffect(() => {
    mounted.current = steps.length;
  });

  const rows = useMemo(() => groupRows(steps), [steps]);
  const shown = steps.slice(0, Math.max(1, beat));
  const shownRows = shown.length === steps.length ? rows : groupRows(shown);
  // A quiet (context) step never leads: the newest row that isn't, if any.
  const latest =
    shownRows.findLast((row) => !rowView(row).quiet) ?? shownRows.at(-1)!;
  const key = rowKey(latest);
  const view = rowView(latest);
  const Icon = traceIcon(view.icon, packages);
  const firstKey = useRef(key);
  const count = shown.reduce(
    (total, { item }) =>
      total + 1 + (item.kind === "agent" ? agentStepCount(item.run) : 0),
    0,
  );
  const flip = useFlip<HTMLButtonElement>();
  const chips = open ? [] : view.chips;
  const fit = useRowFit(flip, view.title, chips, false);

  return (
    <Arrive animate={animate} className="aui-trace-burst -ml-[1.5px]">
      <button
        ref={flip}
        type="button"
        aria-expanded={open}
        onClick={() => {
          onTouch?.();
          setOpen((value) => !value);
        }}
        className={cn(
          "group/line focus-visible:outline-aomi-accent rounded-control type-row relative flex min-h-7 w-fit max-w-full items-center gap-x-2.5 gap-y-1 text-left font-normal outline-offset-[3px] focus-visible:outline-2",
          fit.rowClass,
        )}
      >
        <span className="text-aomi-muted group-hover/line:text-aomi-fg flex w-4 shrink-0 justify-center transition-colors">
          <Swap id={key}>
            <span className="flex size-4 items-center justify-center">
              <Icon className="block size-4 shrink-0" />
            </span>
          </Swap>
        </span>
        <Swap id={key}>
          <span
            ref={fit.title}
            data-testid="trace-burst-title"
            className="text-aomi-fg block truncate"
          >
            {view.title}
          </span>
        </Swap>
        {/* Open, the list below shows the pills. */}
        {chips.length > 0 && (
          <span
            ref={fit.chips}
            data-testid="trace-burst-chips"
            className={cn("flex shrink-0 items-center gap-1.5", fit.chipsClass)}
          >
            {chips.map((chip, index) => (
              <ToolChipView
                // A new row's pills remount and cascade in.
                key={`${key}:${index}`}
                chip={chip}
                index={index}
                compact
                inControl
                animate={animate && key !== firstKey.current}
              />
            ))}
          </span>
        )}
        {count > 1 && (
          <span
            data-flip="count"
            className="text-aomi-muted type-meta shrink-0 whitespace-nowrap tabular-nums"
          >
            {count} steps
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
                key={rowKey(row)}
                animate={
                  animate &&
                  open &&
                  index >= mounted.current &&
                  mounted.current > 0
                }
              >
                <RowView
                  row={row}
                  above={index > 0 ? rowChips(rows[index - 1]!) : undefined}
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
