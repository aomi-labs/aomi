"use client";

import { type FC, useEffect, useMemo, useRef } from "react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { useChatViewFlag, type TaskRunState } from "@aomi-labs/react";
import {
  contextDisplay,
  contextStepDetail,
  isFinished,
  readOutputDetail,
  type TraceItem as TraceRowItem,
  type TraceToolPart,
  portfolioReadScope,
  groupMembers,
  groupRows,
  placeMoves,
  type StepView,
  type TraceRow,
  withoutRepeats,
} from "@aomi-labs/client/trace";

import { TraceLine } from "./trace-line";
import {
  useTraceAttribution,
  type TraceAttribution,
} from "./trace-attribution";
import { type activityItems, stepView, traceArgs } from "./trace-display";
import { Arrive, Fold, Grow, StepWindow } from "./trace-motion";
import { toDetailString, ToolStepRow } from "./working-trace-rows";

export type DisplayToolPart = ToolCallMessagePart &
  Pick<TraceToolPart, "display" | "running" | "codeCallId" | "codeTopic">;
export type BurstItem = Exclude<
  TraceRowItem<DisplayToolPart, TaskRunState>,
  { kind: "agent" }
>;

type Step = {
  item: Exclude<TraceRowItem, { kind: "agent" }>;
  view: StepView;
  /** A tool step may fold into a group row. */
  groupable: boolean;
  argsText?: string;
  detailText?: string;
};

function toStep(
  item: Step["item"],
  wallets: TraceAttribution["wallets"],
): Step {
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
      const reads = item.reads && readOutputDetail(item.reads);
      if (reads && view.display?.details?.length) {
        view.display = {
          ...view.display,
          details: [
            ...view.display.details,
            { label: "Tool output", value: reads },
          ],
        };
      }
      return {
        item,
        view,
        groupable: true,
        argsText: view.portfolio
          ? undefined
          : traceArgs(tool.toolName, tool.argsText),
        detailText:
          [done && !view.portfolio && toDetailString(tool.result), reads]
            .filter(Boolean)
            .join("\n\n") || undefined,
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
    case "note":
      throw new Error("notes are not steps");
  }
}

const rowKey = (row: TraceRow<Step>) =>
  row.kind === "group" ? `group:${row.steps[0]!.item.key}` : row.step.item.key;

const rowView = (row: TraceRow<Step>) =>
  row.kind === "group" ? row.view : row.step.view;

const stepsOf = (
  items: readonly Step["item"][],
  wallets: TraceAttribution["wallets"],
) => placeMoves(items.map((item) => toStep(item, wallets)));

/** Run chat's step preparation within an attempt. A note splits groups, but
 * does not break the relationship between a draft and its simulation. */
export function activityRows(
  items: ReturnType<typeof activityItems>,
  wallets: TraceAttribution["wallets"],
  scope: string,
) {
  const scoped = items.flatMap((item): Step["item"][] => {
    const key = `${scope}:${item.key}`;
    if (item.kind !== "agent") return [{ ...item, key }];
    return item.tool ? [{ kind: "tool", tool: item.tool, key }] : [];
  });
  const steps = stepsOf(
    scoped.filter((item) => item.kind !== "note"),
    wallets,
  );
  const rows: (
    | { key: string; row: TraceRow<Step> }
    | { key: string; text: string }
  )[] = [];
  let start = 0;
  let end = 0;
  const flush = () => {
    for (const row of groupRows(steps.slice(start, end)))
      rows.push({ key: rowKey(row), row });
    start = end;
  };
  for (const item of scoped) {
    if (item.kind === "note") {
      flush();
      rows.push({ key: item.key, text: item.text });
    } else end++;
  }
  flush();
  return { rows, steps };
}

/** Keep movements on the staged rows. Summarize consecutive simulations
 * together without attributing the last network's amounts to the others. */
function burstView(lead: StepView, steps: readonly Step[]): StepView {
  if (
    lead.outcome !== "failed" &&
    steps.length > 1 &&
    steps.every(({ view }) => view.icon === "glyph:sign")
  ) {
    return { ...lead, title: "Wallet requests", chips: [] };
  }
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

// A completed answer may have used a different source, even in a later
// burst. Never infer recovery of a transaction step from a text answer.
function researchFailure(row: TraceRow<Step>) {
  if (row.kind !== "step") return false;
  const { item, view } = row.step;
  if (item.kind !== "tool" || view.outcome !== "failed" || !view.display)
    return false;

  // Failed package actions can default to contract-read or search. Only
  // accept known read tools with their expected host display.
  const { tier, icon } = view.display;
  switch (item.tool.toolName) {
    case "evm_call":
      return tier === 3 && icon === "glyph:contract-read";
    case "portfolio_read":
      return (
        tier === 3 &&
        ["glyph:coins", "glyph:wallet", "glyph:contract-read"].includes(icon)
      );
    case "web_search":
    case "web_fetch":
      return tier === 3 && icon === "glyph:globe";
    case "search_tokens":
    case "price_history":
      return tier === 3 && icon === "glyph:search";
    default:
      return false;
  }
}

/** Reads can give way to later progress. A failed action still leads
 * until its exact retry succeeds, and signing failures always lead. */
function leadOf(all: readonly TraceRow<Step>[], completed = false) {
  const relevant = completed ? all.filter((row) => !researchFailure(row)) : all;
  const rows = relevant.length ? relevant : all;
  const signingFailure = rows.findLast(
    (row) =>
      rowView(row).outcome === "failed" && rowView(row).icon === "glyph:sign",
  );
  if (signingFailure) return signingFailure;
  const progress = rows.findLastIndex((row) => {
    const view = rowView(row);
    return view.done && !view.quiet && view.outcome === "success";
  });
  const failure = rows.findLast((row, index) => {
    if (row.kind !== "step" || row.step.view.outcome !== "failed") return false;
    const { item } = row.step;
    if (item.kind !== "tool") return true;

    if (researchFailure(row) && index < progress) return false;
    const { argsText } = item.tool;
    if (
      !argsText ||
      argsText === "undefined" ||
      argsText === "{}" ||
      argsText === "null"
    )
      return true;
    const retried = (step: Step) =>
      step.item.kind === "tool" &&
      step.item.tool.toolName === item.tool.toolName &&
      step.item.tool.argsText === argsText &&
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

/** One open row: a step or a group whose members open beneath it. */
export const RowView: FC<{
  row: TraceRow<Step>;
  active: boolean;
  live: boolean;
}> = ({ row, active, live }) => {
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
  items: readonly BurstItem[];
  /** The bursts before it in the same message: the chain and wallet their
   * headers last named are not repeated. */
  above?: readonly (readonly BurstItem[])[];
  /** The newest burst of a running turn. */
  live: boolean;
  /** The turn is still running, so new rows may animate. */
  animate: boolean;
  completed?: boolean;
}> = ({ viewKey, items, above, live, animate, completed }) => {
  const { wallets } = useTraceAttribution();
  const steps = useMemo(() => stepsOf(items, wallets), [items, wallets]);
  const said = useMemo(
    () =>
      (above ?? []).flatMap((items) => {
        const lead = leadOf(groupRows(stepsOf(items, wallets)), completed);
        return completed && researchFailure(lead) ? [] : rowView(lead).chips;
      }),
    [above, wallets, completed],
  );
  const [open, setOpen] = useChatViewFlag(`${viewKey}:line`, false);
  const [all, setAll] = useChatViewFlag(`${viewKey}:all`, false);
  const mounted = useRef(0);
  useEffect(() => {
    mounted.current = steps.length;
  });

  const rows = useMemo(() => groupRows(steps), [steps]);
  const latest = leadOf(rows, completed);
  const key = rowKey(latest);
  const view = burstView(rowView(latest), steps);
  const recovered = completed && researchFailure(latest);
  const first = items[0];
  // A program title only describes a burst made entirely of that call.
  // Mixed bursts use the same lead step as a sequence of direct tools.
  const heading =
    first?.kind === "tool" &&
    first.tool.codeTopic &&
    view.outcome !== "failed" &&
    steps.every(
      ({ item, view }) =>
        view.done &&
        item.kind === "tool" &&
        item.tool.codeCallId === first.tool.codeCallId,
    )
      ? first.tool.codeTopic
      : view.title;
  const chips = open ? [] : withoutRepeats(view.chips, said);
  return (
    <Arrive animate={animate} className="aui-trace-burst -ml-[1.5px]">
      <TraceLine
        lineId={key}
        heading={recovered ? "Research details" : heading}
        icon={view.icon}
        failed={!recovered && view.outcome === "failed"}
        chips={recovered ? [] : chips}
        count={steps.length}
        open={open}
        animate={animate}
        onToggle={() => {
          setOpen((value) => !value);
        }}
      />
      <Fold open={open}>
        <div className="pt-1.5 pb-1">
          <StepWindow
            open={open}
            live={live}
            count={rows.length}
            expanded={all}
            onExpandedChange={setAll}
            stepCount={steps.length}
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
