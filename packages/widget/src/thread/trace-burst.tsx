"use client";

import { type FC, useEffect, useMemo, useRef } from "react";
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
import { portfolioReadScope } from "./portfolio-read";
import { ToolChipView } from "./tool-chip";
import {
  useTraceAttribution,
  type TraceAttribution,
} from "./trace-attribution";
import { traceIcon } from "./trace-icons";
import {
  groupMembers,
  groupRows,
  placeMoves,
  stepView,
  type StepView,
  type TraceRow,
  withoutRepeats,
} from "./trace-display";
import { Arrive, Fold, Grow, StepWindow, Swap, useFlip } from "./trace-motion";
import { usePillFit } from "./use-pill-fit";
import { agentStepCount, WorkingAgent } from "./working-agent";
import {
  DecodedDetails,
  toDetailString,
  ToolStepRow,
} from "./working-trace-rows";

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

const argsTextOf = (tool: DisplayToolPart) =>
  tool.argsText && tool.argsText !== "undefined" ? tool.argsText : undefined;

function toStep(item: TraceItem, wallets: TraceAttribution["wallets"]): Step {
  switch (item.kind) {
    case "tool": {
      const { tool } = item;
      const done = isFinished(tool);
      const view = stepView(
        tool.toolName,
        !done && tool.toolName === "portfolio_read"
          ? portfolioReadScope(tool.display, tool.args, wallets)
          : tool.display,
        done,
        tool.result,
        wallets,
      );
      return {
        item,
        view,
        groupable: true,
        argsText: argsTextOf(tool),
        detailText:
          done && !view.portfolio ? toDetailString(tool.result) : undefined,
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

const stepsOf = (
  items: readonly TraceItem[],
  wallets: TraceAttribution["wallets"],
) => placeMoves(items.map((item) => toStep(item, wallets)));

/** Keep movements on the staged rows. Summarize consecutive simulations
 * together without attributing the last network's amounts to the others. */
function burstView(lead: StepView, steps: readonly Step[]): StepView {
  if (lead.icon !== "glyph:simulate" || lead.outcome !== "success") return lead;
  const chains = new Map<string, string>();
  for (let i = steps.length - 1; i >= 0; i--) {
    const { view } = steps[i];
    if (view.icon !== lead.icon || !view.done || view.outcome !== "success")
      break;
    const chain = view.chips.find((chip) => chip.kind === "chain");
    if (!chain?.label) return lead;
    chains.set(chain.chain, chain.label);
  }
  if (chains.size < 2) return lead;
  return {
    ...lead,
    title: `Simulations · ${[...chains.values()].reverse().join(" + ")}`,
    chips: [],
  };
}

/** Draft cleanup cannot clear an error. A successful retry of the same
 * tool with the same recorded inputs can. Missing inputs prove nothing. */
function leadOf(rows: readonly TraceRow<Step>[]) {
  const failure = rows.findLast((row, index) => {
    if (row.kind !== "step" || row.step.view.outcome !== "failed") return false;
    const { item, argsText } = row.step;
    if (
      item.kind !== "tool" ||
      !argsText ||
      argsText === "{}" ||
      argsText === "null"
    )
      return true;
    const retried = (step: Step) =>
      step.item.kind === "tool" &&
      step.item.tool.toolName === item.tool.toolName &&
      step.argsText === argsText &&
      step.view.done &&
      step.view.outcome === "success";
    return !rows
      .slice(index + 1)
      .some((later) =>
        later.kind === "step" ? retried(later.step) : later.steps.some(retried),
      );
  });
  return failure ?? rows.findLast((row) => !rowView(row).quiet) ?? rows.at(-1)!;
}

/** One open row: a step, an agent, or a group whose members open beneath it. */
const RowView: FC<{ row: TraceRow<Step>; active: boolean; live: boolean }> = ({
  row,
  active,
  live,
}) => {
  if (row.kind === "group")
    return (
      <ToolStepRow
        viewKey={rowKey(row)}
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

/** One burst of tool calls, one step or many: a header that opens into its
 * steps. Closed, it shows the last failure or newest non-quiet row on one line
 * (icon, title, the pills that fit), each new step rolling in, and how many
 * steps there are. */
export const TraceBurst: FC<{
  viewKey: string;
  items: readonly TraceItem[];
  /** The bursts before it in the same message: the chain and wallet their
   * headers last named are not repeated. */
  above?: readonly (readonly TraceItem[])[];
  /** The newest burst of a running turn. */
  live: boolean;
  /** The turn is still running, so new rows may animate. */
  animate: boolean;
  /** The reader opened or closed this line. */
  onTouch?: () => void;
}> = ({ viewKey, items, above, live, animate, onTouch }) => {
  const { packages, wallets } = useTraceAttribution();
  const steps = useMemo(() => stepsOf(items, wallets), [items, wallets]);
  const said = useMemo(
    () =>
      (above ?? []).flatMap(
        (items) => rowView(leadOf(groupRows(stepsOf(items, wallets)))).chips,
      ),
    [above, wallets],
  );
  const [open, setOpen] = useChatViewFlag(`${viewKey}:line`, false);
  const [all, setAll] = useChatViewFlag(`${viewKey}:all`, false);
  const mounted = useRef(0);
  useEffect(() => {
    mounted.current = steps.length;
  });

  const rows = useMemo(() => groupRows(steps), [steps]);
  const latest = leadOf(rows);
  const key = rowKey(latest);
  const view = burstView(rowView(latest), steps);
  const Icon = traceIcon(view.icon, packages);
  const firstKey = useRef(key);
  const count = steps.reduce(
    (total, { item }) =>
      total + 1 + (item.kind === "agent" ? agentStepCount(item.run) : 0),
    0,
  );
  const flip = useFlip<HTMLButtonElement>();
  // Open, the list below shows the pills.
  const chips = open ? [] : withoutRepeats(view.chips, said);
  const fit = usePillFit(flip, key, view.title, chips, view.icon);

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
        className="group/line focus-visible:outline-aomi-ring rounded-control type-row relative flex min-h-7 w-fit max-w-full items-center gap-x-2.5 text-left font-normal outline-offset-[3px] focus-visible:outline-2"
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
        {chips.length > 0 && (
          <span
            key={key}
            ref={fit.pills}
            data-testid="trace-burst-chips"
            className={cn(
              "flex shrink-0 items-center gap-1.5",
              (view.icon === "glyph:package" || view.outcome === "failed") &&
                "max-w-[50%] [&>*]:shrink-0",
            )}
          >
            {chips.map((chip, index) => (
              <ToolChipView
                key={index}
                chip={chip}
                index={index}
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
                {steps.length === 1 &&
                view.portfolio &&
                view.display?.details ? (
                  <div className="ml-[26px] flex min-w-0 flex-col items-start gap-2.5 pb-1">
                    <div className="flex flex-wrap gap-1.5">
                      {view.chips.map((chip, i) => (
                        <ToolChipView key={i} chip={chip} />
                      ))}
                    </div>
                    <DecodedDetails details={view.display.details} flat />
                  </div>
                ) : (
                  <RowView
                    row={row}
                    active={live && index === rows.length - 1}
                    live={live}
                  />
                )}
              </Grow>
            ))}
          </StepWindow>
        </div>
      </Fold>
    </Arrive>
  );
};
