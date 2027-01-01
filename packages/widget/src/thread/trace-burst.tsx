"use client";

import { type FC, useEffect, useMemo, useReducer, useRef } from "react";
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
  hasWorked,
  isFailedStep,
  leadOf,
  placeMoves,
  settleFailures,
  type StepView,
  type TraceRow,
  withoutRepeats,
} from "@aomi-labs/client/trace";

import { TraceLine } from "./trace-line";
import {
  useTraceAttribution,
  type TraceAttribution,
} from "./trace-attribution";
import {
  type activityItems,
  stepView,
  traceArgs,
  withCommitState,
} from "./trace-display";
import { Arrive, Grow, StepWindow } from "./trace-motion";
import { Fold } from "@/ui/aomi/fold";
import { useOnboarding } from "@/frame/onboarding";
import {
  toDetailString,
  ToolStepRow,
  useStepDetail,
} from "./working-trace-rows";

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
  commits: TraceAttribution["commits"] = [],
): Step {
  switch (item.kind) {
    case "tool": {
      const { tool } = item;
      const done = isFinished(tool);
      const said = stepView(
        tool.toolName,
        !done && tool.toolName === "portfolio_read"
          ? portfolioReadScope(tool.display, tool.args, wallets)
          : tool.display,
        done,
        tool.result,
        wallets,
        tool.args,
      );
      const view = done ? withCommitState(said, tool.result, commits) : said;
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
      if (item.tries && view.display?.details?.length) {
        view.display = {
          ...view.display,
          details: [
            ...view.display.details,
            { label: "Tries", value: String(item.tries) },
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
  state?: Parameters<typeof settleFailures>[1],
  commits?: TraceAttribution["commits"],
) =>
  placeMoves(
    settleFailures(
      items.map((item) => toStep(item, wallets, commits)),
      state,
    ),
  );

/** A step of these failed and nothing after it made up for that. */
export const burstFailed = (items: readonly Step["item"][]) =>
  stepsOf(items, []).some(
    ({ view }) => view.done && view.outcome === "failed" && !view.quiet,
  );

const didFail = ({ tool }: Extract<BurstItem, { kind: "tool" }>) =>
  isFinished(tool) && isFailedStep(tool.display, tool.result);

/** Run chat's step preparation within an attempt. A note splits groups, but
 * does not break the relationship between a draft and its simulation. */
export function activityRows(
  items: ReturnType<typeof activityItems>,
  wallets: TraceAttribution["wallets"],
  scope: string,
  running = false,
  commits?: TraceAttribution["commits"],
) {
  const scoped = items.flatMap((item): Step["item"][] => {
    const key = `${scope}:${item.key}`;
    if (item.kind !== "agent") return [{ ...item, key }];
    return item.tool ? [{ kind: "tool", tool: item.tool, key }] : [];
  });
  const steps = stepsOf(
    scoped.filter((item) => item.kind !== "note"),
    wallets,
    { running },
    commits,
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

/** One open row: a step or a group whose members open beneath it. */
export const RowView: FC<{
  row: TraceRow<Step>;
  active: boolean;
  live: boolean;
  /** The only row of a line that already says it. */
  alone?: boolean;
}> = ({ row, active, live, alone }) => {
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
        alone={alone}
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
      alone={alone}
      animate={false}
      animateUpdates={live}
    />
  );
};

/** How long the closed line keeps a step before it names another. */
const LINE_HOLD_MS = 1000;

/** The line to show. Calls that land together would run through it faster than
 * anyone reads, so a line that is `held` stays for a second and then goes to
 * the newest. A change to the step it already names always shows. */
function useHeldLine<T extends { lineId: string }>(line: T, held: boolean): T {
  const last = useRef({ line, at: Date.now() });
  const [, wake] = useReducer((n: number) => n + 1, 0);
  const wait =
    held && line.lineId !== last.current.line.lineId
      ? last.current.at + LINE_HOLD_MS - Date.now()
      : 0;
  useEffect(() => {
    if (wait > 0) {
      const timer = setTimeout(wake, wait);
      return () => clearTimeout(timer);
    }
    if (line.lineId !== last.current.line.lineId) last.current.at = Date.now();
    last.current.line = line;
  });
  return wait > 0 ? last.current.line : line;
}

/** One burst of tool calls, one step or many: a header that opens into its
 * steps. Closed, it shows the newest row that came to something on one line
 * (icon, title, the pills that fit), each new step rolling in, and how many
 * steps there are. It changes step at most once a second; the open list never
 * waits. */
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
  /** The bursts after it: what they did can make up for a failure in this. */
  later?: readonly (readonly BurstItem[])[];
}> = ({ viewKey, items, above, live, animate, later }) => {
  const { wallets, commits } = useTraceAttribution();
  const steps = useMemo(() => {
    const after = items.some((item) => item.kind === "tool" && didFail(item))
      ? (later ?? []).flat()
      : [];
    return stepsOf(
      items,
      wallets,
      {
        running: animate,
        newest: live,
        recovered: after.some(hasWorked),
        later: after.map((item) => toStep(item, wallets, commits).view),
      },
      commits,
    );
  }, [items, wallets, commits, animate, live, later]);
  const said = useMemo(
    () =>
      (above ?? []).flatMap(
        (items) =>
          rowView(leadOf(groupRows(stepsOf(items, wallets)), rowView)!).chips,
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
  const latest = leadOf(rows, rowView)!;
  const key = rowKey(latest);
  const view = burstView(rowView(latest), steps);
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
  const failed = view.outcome === "failed";
  // A guest never reads a step twice: a single one opens straight to what it
  // found, and one that has nothing more to say does not open.
  const guest = Boolean(useOnboarding());
  const alone = rows.length === 1 && (guest || !live);
  const only = useStepDetail(rowView(latest));
  const empty =
    guest &&
    alone &&
    latest.kind === "step" &&
    !only.view.chips.length &&
    !only.view.display?.details?.length;
  const line = useHeldLine(
    {
      lineId: key,
      heading,
      icon: view.icon,
      failed,
      chips,
      count: steps.length,
      running: live && (!open || (guest && alone)) && !view.done,
    },
    live && !open && !failed,
  );
  return (
    <Arrive animate={animate} className="aui-trace-burst -ml-[1.5px]">
      <TraceLine
        {...line}
        open={open && !empty}
        expandable={!empty}
        animate={animate}
        onToggle={() => {
          setOpen((value) => !value);
        }}
      />
      <Fold keep open={open && !empty}>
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
                  alone={alone}
                />
              </Grow>
            ))}
          </StepWindow>
        </div>
      </Fold>
    </Arrive>
  );
};
