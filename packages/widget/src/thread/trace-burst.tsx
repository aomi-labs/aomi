"use client";

import { type FC, useEffect, useMemo, useRef } from "react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { useChatViewFlag, type TaskRunState } from "@aomi-labs/react";
import {
  addressKey,
  contextDisplay,
  contextStepDetail,
  isFinished,
  isPackageChip,
  parseRecord,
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
import {
  type activityItems,
  skippedStep,
  stepView,
  traceArgs,
} from "./trace-display";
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
        tool.args,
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

// Display priority also covers workflow, schedule and package writes. Only
// known read operations can give way to a later success.
const reads = new Set([
  "portfolio_read",
  "search_tokens",
  "price_history",
  "evm_call",
  "evm_get_contract",
  "evm_get_account_info",
  "evm_get_context",
  "svm_get_context",
  "svm_get_account_info",
  "svm_get_program",
  "svm_derive_address",
  "get_transaction",
  "list_transactions",
  "get_user_state",
  "read_tool_output",
  "search_docs",
  "web_search",
  "web_fetch",
  "list_skills",
  "tool_search",
  "rules_get",
  "list_schedules",
  "search_workflows",
  "get_workflow",
  "search_runs",
  "get_run",
]);

// Display context can come from the result alone. Compare complete calls
// first, then reject contradictory provider, route or wallet evidence.
function retryScope({ item, view }: Step) {
  if (item.kind !== "tool" || !view.display) return;
  const { toolName, args, argsText, codeCallId } = item.tool;
  const { tier, chips, group, title, result } = view.display;
  // Code activity exposes neither the complete call nor a retry identity.
  if (
    codeCallId ||
    toolName === "run_code" ||
    tier === 0 ||
    view.icon === "glyph:sign" ||
    view.icon === "glyph:send" ||
    view.chips.some((c) => c.kind === "text" && c.icon === "glyph:warning")
  )
    return;
  const input = parseRecord(argsText ?? args);
  if (!input) return;
  const keys = Object.keys(input).sort();
  if (!keys.some((key) => key !== "topic" && input[key] != null)) return;
  // A stale argument preview must never supersede the actual call.
  if (argsText !== undefined && args !== undefined) {
    const actual = parseRecord(args);
    if (
      !actual ||
      Object.keys(actual).length !== keys.length ||
      keys.some(
        (key) => JSON.stringify(actual[key]) !== JSON.stringify(input[key]),
      )
    )
      return;
  }

  const providers = chips.filter(isPackageChip);
  const pkg = providers[0];
  if (
    pkg &&
    (providers.length !== 1 || pkg.kind !== "text" || !pkg.icon.includes("/"))
  )
    return;
  const wallets = chips.filter((c) => c.kind === "wallet");
  const networks = chips.filter((c) => c.kind === "chain");
  if (wallets.length > 1 || networks.length > 1) return;
  const owner = wallets[0]?.address;
  if (wallets.length && !owner) return;
  const network = networks[0];
  const bound =
    owner || (typeof input.wallet_id === "string" && input.wallet_id.trim());
  const portfolio = toolName === "portfolio_read";
  const chain = input.chain_id ?? input.chain;
  if (
    portfolio &&
    owner &&
    typeof input.wallet === "string" &&
    addressKey(input.wallet) !== addressKey(owner)
  )
    return;
  if (
    network &&
    ((typeof chain === "number" && network.chain !== `eip155:${chain}`) ||
      (typeof chain === "string" &&
        chain.includes(":") &&
        network.chain !== chain))
  )
    return;
  const builtin = reads.has(toolName) && tier >= 2;
  // An ungrouped package read can recover only with a complete host
  // answer. A topic or package-supplied "not found" tag cannot prove it.
  const miss = chips.some(
    (chip) =>
      chip.kind === "text" &&
      chip.icon === "glyph:search" &&
      chip.label === "not found",
  );
  const answered =
    !group &&
    miss &&
    title.source === "host" &&
    title.running === "Checking results" &&
    title.done === "Checked results" &&
    result?.kind === "answer" &&
    result.chip.kind === "text" &&
    result.chip.icon === "glyph:search" &&
    result.chip.label === "not found";
  const packageRead =
    pkg &&
    tier === 2 &&
    (view.outcome === "failed" || (group?.key && !miss) || answered) &&
    !["glyph:prepare", "glyph:approve", "glyph:stage"].includes(view.icon);
  const draft =
    tier === 1 &&
    bound &&
    (pkg ||
      ["evm_stage_tx", "svm_stage_tx", "svm_stage_ix"].includes(toolName)) &&
    ["glyph:prepare", "glyph:approve", "glyph:stage"].includes(view.icon);
  const simulation =
    tier === 1 &&
    view.icon === "glyph:simulate" &&
    ["evm_simulate", "svm_simulate"].includes(toolName);
  if (!builtin && !packageRead && !draft && !simulation) return;

  // Walletless package reads require exact arguments, including topic.
  // Never strip a nested topic, filter, null, commitment or transaction ID.
  const ignoreTopic = builtin || (packageRead && bound);
  const fields = keys.filter((key) => !ignoreTopic || key !== "topic");
  return {
    key: JSON.stringify([
      draft || simulation ? view.icon : "read",
      fields.map((key) => [key, input[key]]),
    ]),
    provider: pkg?.kind === "text" ? pkg.icon : undefined,
    route: network && JSON.stringify([network.chain, network.to]),
    wallet: owner && addressKey(owner),
    name: toolName,
    read: builtin || packageRead,
    position:
      portfolio && typeof input.key === "string" && input.key.length > 0,
    portfolio,
  };
}

function recovered(rows: readonly TraceRow<Step>[], index: number, step: Step) {
  const before = retryScope(step);
  if (!before) return false;
  const matches = (later: Step) => {
    if (
      later.item.kind !== "tool" ||
      later.item.tool.toolName !== before.name ||
      !later.view.done ||
      later.view.outcome !== "success"
    )
      return false;
    const after = retryScope(later);
    // A package can learn its chain from the response. A direct portfolio
    // read can also learn the wallet or position's package this way. Never
    // drop evidence already present on a failure, even for an exact retry.
    return Boolean(
      after &&
      before.key === after.key &&
      (before.provider === after.provider ||
        (before.position && !before.provider)) &&
      (before.wallet === after.wallet ||
        (before.portfolio && !before.wallet)) &&
      (before.route === after.route || (before.read && !before.route)),
    );
  };
  return rows
    .slice(index + 1)
    .some((row) =>
      row.kind === "step" ? matches(row.step) : row.steps.some(matches),
    );
}

/** A later result can lead past a lookup. Keep action failures in front,
 * and leave the full history on the steps themselves. */
function leadOf(rows: readonly TraceRow<Step>[]) {
  let read: TraceRow<Step> | undefined;
  let skipped: TraceRow<Step> | undefined;
  let progress = false;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!;
    const view = rowView(row);
    if (view.done && !view.quiet && view.outcome === "success") progress = true;
    if (row.kind !== "step" || view.outcome !== "failed") continue;
    const { item } = row.step;
    const lookup =
      item.kind === "tool" &&
      reads.has(item.tool.toolName) &&
      (view.display?.tier ?? 0) >= 2 &&
      view.icon !== "glyph:sign" &&
      view.icon !== "glyph:send";
    if (lookup && progress) continue;
    if (recovered(rows, i, row.step)) continue;
    // A retry can retire the original error without ever carrying out a
    // sibling. Keep the refusal behind the cause, ahead of any success.
    if (item.kind === "tool" && skippedStep(item.tool.result)) {
      skipped ??= row;
      continue;
    }
    if (item.kind === "tool" && item.tool.toolName === "run_code") {
      const result = parseRecord(item.tool.result);
      const code = parseRecord(result?.error)?.code;
      // Preserve an old refusal in details, but lead with the skipped action.
      if (skipped && code === "invalid_program") continue;
      // The discard stays visible below its cause. Only a failed tool
      // belonging to this program can explain the discard.
      if (result?.step_discarded || code === "program_drafts_discarded") {
        const cause = rows
          .slice(0, i)
          .findLast(
            (candidate) =>
              candidate.kind === "step" &&
              candidate.step.item.kind === "tool" &&
              candidate.step.item.tool.codeCallId === item.tool.toolCallId &&
              candidate.step.view.outcome === "failed",
          );
        if (cause) return cause;
      }
    }
    if (!lookup) return row;
    read ??= row;
  }
  return (
    skipped ??
    read ??
    rows.findLast((row) => {
      const view = rowView(row);
      return !view.quiet && view.outcome !== "failed";
    }) ??
    rows.at(-1)!
  );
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
}> = ({ viewKey, items, above, live, animate }) => {
  const { wallets } = useTraceAttribution();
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
        heading={heading}
        icon={view.icon}
        failed={view.outcome === "failed"}
        chips={chips}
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
