import {
  replyFacts,
  type Event,
  type UserInputAction,
  type ToolStep,
  type CommitHandle,
} from "@aomi-labs/client";
import {
  traceFromEvents,
  buildTraceItems,
  scriptDisplay,
  traceDetails,
  parseRecord,
  phaseTimeMs,
  portfolioReadDisplay,
  portfolioReadScope,
  type PortfolioWalletInfo,
  traceSegments,
  contextDisplay,
  activeWorkDurationMs,
  chipLabel,
  chipTitle,
  groupRows,
  hasWorked,
  leadOf,
  placeMoves,
  settleFailures,
  showToolStep,
  namedDisplay,
  stepOutcome,
  unopenedWallet,
  isFinished,
  closeFrame,
  replyFrame,
  selectTaskRuns,
  type TaskRunStatus,
  type TraceItem,
  type TraceRun,
  type StepView,
  type TraceToolPart,
} from "@aomi-labs/client/trace";
import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { paint, plain, plainText, statusGlyph } from "../trace";
import { questionReceipt } from "@aomi-labs/client/viem";
import { References, type Labels } from "./references";
import { reply } from "./reply";

export type TurnView = {
  text?: string;
  note?: string;
  past?: boolean;
  steps: ToolStep[];
  started: number;
  ms?: number;
  reply?: string;
  commits: CommitHandle[];
  decision?: string;
  error?: string;
  events?: readonly Event[];
  open?: Set<string>;
  rendered?: ReturnType<typeof timeline>;
};

type Run = TraceRun & {
  title: string;
  status: TaskRunStatus;
  children: string[];
};
type Item = TraceItem<TraceToolPart, Run>;
function runs(events: readonly Event[]): Run[] {
  // A continued agent keeps one row per call.
  const calls = Map.groupBy(events, (e) => ("call_id" in e ? e.call_id : ""));
  return [...calls.values()].flatMap((call) =>
    Object.values(selectTaskRuns(call)).map((run) => ({
      agentId: run.agentId,
      callId: run.callId,
      title: run.label || run.agent || "Agent",
      status: run.status,
      children: run.steps.flatMap((s) => {
        if (s.kind === "note") return [s.text];
        const script = s.toolName === "run_code";
        const display = script
          ? scriptDisplay(s.resultPreview, s.display)
          : s.display;
        if (script && !display) return [];
        const { running, done } = display?.title ?? {};
        return [(s.running ? running : done) ?? s.toolName];
      }),
    })),
  );
}

function step(item: Item, wallets: readonly PortfolioWalletInfo[]) {
  const tool =
    item.kind === "tool"
      ? item.tool
      : item.kind === "read"
        ? item.parts.at(-1)
        : item.kind === "agent"
          ? item.tool
          : undefined;
  let display =
    item.kind === "context" ? contextDisplay(item.step) : tool?.display;
  const run = item.kind === "agent" ? item.run : undefined;
  const done = run
    ? run.status !== "running"
    : tool
      ? isFinished(tool)
      : item.kind !== "context" || item.step.kind !== "compacting";
  if (tool?.toolName === "portfolio_read" && display) {
    if (!done) display = portfolioReadScope(display, tool.args, wallets);
    else if (stepOutcome(display, tool.result) === "success")
      display = portfolioReadDisplay(display, tool.result, wallets);
  }
  if (tool && display)
    display = namedDisplay(
      tool.toolName,
      display,
      done && stepOutcome(display, tool.result) === "failed",
    );
  const unopened = done && display && unopenedWallet(display, tool?.result);
  if (unopened) display = { ...display!, details: unopened.details };
  const view: StepView = {
    tool: tool?.toolName,
    done,
    display,
    icon: display?.icon ?? "glyph:tool",
    title:
      ((unopened && unopened.title) ||
        (done ? display?.title.done : display?.title.running)) ??
      run?.title ??
      tool?.toolName ??
      "Agent",
    quiet: !!display?.quiet,
    chips: (unopened && unopened.chips) || (display?.chips ?? []),
    outcome: !done
      ? "waiting"
      : run && run.status !== "completed"
        ? "failed"
        : stepOutcome(display, tool?.result),
  };
  return { view, item, groupable: item.kind === "tool", run };
}

function summary(
  view: StepView,
  refs: References,
  details: boolean,
  width: number,
) {
  const chips = view.chips.map((chip) => {
    const symbols =
      chip.kind === "count"
        ? chip.marks
            ?.map((mark) => mark.symbol)
            .filter(Boolean)
            .join(" / ")
        : undefined;
    const label = plain(chipLabel(chip));
    const exact = plain(chipTitle(chip));
    if (exact !== label) refs.seen.set(exact, { label, detail: exact });
    return symbols ? label + " (" + plain(symbols) + ")" : label;
  });
  const heading = statusGlyph(view.outcome) + " " + plain(view.title);
  if (view.note) chips.push(view.note);
  const caption = chips.join(" · ");
  const lines = [heading];
  if (caption) {
    if (visibleWidth(heading) + 2 + visibleWidth(caption) <= width)
      lines[0] += "  " + paint.dim(caption);
    else
      lines.push(
        ...wrapTextWithAnsi(caption, Math.max(1, width - 2)).map(
          (line) => "  " + paint.dim(line),
        ),
      );
  }
  if (details && view.display)
    for (const d of traceDetails(view.display) ?? []) {
      lines.push(
        "  " +
          paint.dim(plain(d.label)) +
          "  " +
          plain(d.chip ? chipLabel(d.chip) : (d.value ?? "")),
      );
    }
  return lines;
}
const count = (n: number) => n + " step" + (n === 1 ? "" : "s");

/** Pick one answer before adjacent model notes are joined. In a batch of
 * wallet callbacks the last callback to finish has seen the earlier ones. */
function separateAnswer(events: readonly Event[], live: boolean) {
  const finished = new Map<string, number>();
  for (const e of events)
    if (e.type === "turn_state_changed" && e.state === "complete" && e.turn_id)
      finished.set(e.turn_id, e.sequence);
  let index = -1;
  let latest = -Infinity;
  for (const [i, e] of events.entries()) {
    if (
      e.type !== "message" ||
      e.sender !== "agent" ||
      e.tool_result ||
      e.tool_call_id ||
      !e.content.trim()
    )
      continue;
    const completion =
      !live && e.turn_id && e.message_key === e.turn_id + ":response"
        ? finished.get(e.turn_id)
        : undefined;
    const sequence = completion ?? e.sequence ?? i;
    if (sequence >= latest) {
      latest = sequence;
      index = i;
    }
  }
  const answer = events[index];
  if (!answer || answer.type !== "message") return { work: events, answer: "" };
  // An introduction before the first tool is narration, not a final answer.
  if (
    !live &&
    !answer.message_key?.endsWith(":response") &&
    events.slice(index + 1).some((e) => e.type === "tool_complete") &&
    !events.slice(0, index).some((e) => e.type === "tool_complete")
  )
    return { work: events, answer: "" };
  const key = answer.message_key ?? answer.event_id;
  return {
    answer: answer.content,
    work: events.filter(
      (e, i) =>
        i !== index &&
        (!key ||
          e.type !== "message" ||
          e.sender !== "agent" ||
          e.tool_result ||
          (e.message_key ?? e.event_id) !== key),
    ),
  };
}

export function timeline(
  turn: TurnView,
  width: number,
  labels: Labels,
  expanded?: boolean,
  wallets: readonly PortfolioWalletInfo[] = [],
  now = Date.now(),
) {
  const events = turn.events ?? [];
  const live = !turn.past && turn.ms === undefined;
  const { work, answer: recorded } = separateAnswer(events, live);
  const items: Item[] = traceFromEvents(work, runs(events));
  if (!items.some((i) => i.kind !== "note"))
    items.push(
      ...buildTraceItems<TraceToolPart, Run>(
        turn.steps.map((s) => ({
          type: "tool-call",
          toolName: s.name,
          toolCallId: s.id,
          result: s.result,
          display: s.display,
        })),
        [],
      ),
    );
  const facts = replyFacts(
    items.flatMap((i) =>
      i.kind === "read" ? i.parts : "tool" in i && i.tool ? [i.tool] : [],
    ),
  );
  const refs = new References(facts, labels);
  const groups = new Map<string, string>();
  const lines: string[] = [];
  if (turn.text) lines.push(paint.cyan("›") + " " + plainText(turn.text), "");
  const visible = items.flatMap<Item>((item) => {
    if (item.kind !== "tool") return [item];
    const { tool } = item;
    if (["ask_user", "ask_options", "elicit_input"].includes(tool.toolName)) {
      const call = tool.toolCallId.startsWith("inline:")
        ? parseRecord(tool.result)?.call_id
        : tool.toolCallId;
      const action = events.findLast(
        (e): e is UserInputAction =>
          e.type === "action" &&
          e.request.type === "user_input" &&
          e.request.call_id === call,
      );
      if (action && action.state !== "pending")
        return [
          {
            ...item,
            tool: {
              ...tool,
              display: questionReceipt(action),
            },
          },
        ];
      if (stepOutcome(tool.display, tool.result) !== "failed") return [];
    }
    return showToolStep(tool.toolName, tool.display, tool.result) ? [item] : [];
  });
  const segments = traceSegments(visible);
  const answer = recorded || (events.length ? "" : (turn.reply ?? ""));
  const steps = segments.flatMap((s) => (s.kind === "burst" ? s.items : []));
  const size = steps.reduce(
    (n, i) => n + 1 + (i.kind === "agent" ? (i.run?.children.length ?? 0) : 0),
    0,
  );
  const open = expanded ?? live;
  if (size || live) {
    const elapsed =
      activeWorkDurationMs(
        events,
        events.flatMap((e) => (e.turn_id ? [e.turn_id] : [])),
        live ? now : phaseTimeMs(events.at(-1)?.occurred_at) || now,
        live ? { start: turn.started } : {},
      ) ??
      turn.ms ??
      now - turn.started;
    const seconds = Math.max(live ? 0 : 1, Math.round(elapsed / 1000));
    const duration =
      (seconds >= 60 ? Math.floor(seconds / 60) + "m " : "") +
      (seconds % 60) +
      "s";
    const mark = live
      ? paint.cyan("⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"[Math.floor(now / 100) % 10]!)
      : paint.dim(open ? "⌄" : "›");
    const header =
      mark +
      " " +
      paint.dim(live ? "Working " : "Worked for ") +
      paint.bold(duration) +
      (size ? paint.dim("  " + count(size)) : "");
    const hint = [
      "   ctrl+o " + (open ? "collapse" : "expand"),
      "  ctrl+o",
    ].find((h) => visibleWidth(header) + h.length <= width);
    lines.push(header + (hint ? paint.dim(hint) : ""));
  }
  const bursts = segments.map((s) =>
    s.kind === "burst" ? s.items.map((item) => step(item, wallets)) : [],
  );
  for (const [index, s] of segments.entries()) {
    if (s.kind === "text") {
      if (open || !size) lines.push("", ...reply(s.text, refs, width).lines);
      continue;
    }
    const own = bursts[index]!;
    const later = bursts.slice(index + 1).flat();
    const settled = settleFailures(own, {
      running: live,
      newest: live && index === segments.length - 1,
      recovered: later.some(({ item }) => hasWorked(item)),
      later: later.map(({ view }) => view),
    });
    // How a delegated run ended is its own news.
    const steps = placeMoves(
      settled.map((s, i) =>
        own[i]!.run
          ? own[i]!
          : s.view.done
            ? s
            : { ...s, view: { ...s.view, outcome: "waiting" as const } },
      ),
    );
    const rows = groupRows(steps);
    if (!rows.length) continue;
    const views = rows.map((r) => (r.kind === "step" ? r.step.view : r.view));
    const lead = leadOf(views, (view) => view)!;
    const all = turn.open?.has(s.key);
    groups.set(s.key, plain(lead.title) + " · " + count(steps.length));
    if (!open) continue;
    lines.push(
      "",
      ...summary(
        steps.length > 1 ? { ...lead, chips: [] } : lead,
        refs,
        !!all && steps.length === 1,
        width,
      ),
    );
    if (steps.length > 1)
      lines[lines.length - 1] += paint.dim("  " + count(steps.length));
    const children: string[] = [];
    if (steps.length > 1) {
      for (const row of rows) {
        if (row.kind === "group" && !all)
          children.push(...summary(row.view, refs, false, width - 4));
        else
          for (const child of row.kind === "group" ? row.steps : [row.step]) {
            children.push(...summary(child.view, refs, !!all, width - 4));
            if (child.run)
              for (const line of child.run.children)
                children.push("  " + refs.text(plain(line)));
          }
      }
    } else if (steps[0]?.run)
      for (const line of steps[0].run.children)
        children.push(refs.text(plain(line)));
    for (const line of all ? children : children.slice(-4))
      lines.push(paint.dim("  │ ") + line);
    if (children.length > 4 && !all)
      lines.push(paint.dim("  ╰ Show all · ctrl+t"));
  }
  const final = reply(
    live ? closeFrame(replyFrame(answer, 0, answer.length)) : answer,
    refs,
    width,
  );
  if (final.lines.length)
    lines.push(...(lines.at(-1) ? [""] : []), ...final.lines);
  if (turn.error) lines.push("", paint.red(plain(turn.error)));
  if (turn.decision) lines.push("", turn.decision);
  return { lines, groups, refs: refs.seen, prompts: live ? [] : final.prompts };
}
