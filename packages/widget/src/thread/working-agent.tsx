"use client";

import { cn } from "@/lib/cn";
import { type FC, useEffect, useMemo, useRef, useState } from "react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import type { DisplayChip } from "@aomi-labs/client";
import { activityRows, RowView, type DisplayToolPart } from "./trace-burst";
import { TraceLine } from "./trace-line";
import { Grow, StepWindow } from "./trace-motion";
import { Fold } from "@/ui/aomi/fold";
import {
  useChatViewFlag,
  type TaskRunState,
  type TaskRunStatus,
  type TaskRunStep,
} from "@aomi-labs/react";
import { useTraceAttribution } from "./trace-attribution";
import { leadOf, showToolStep, type StepView } from "@aomi-labs/client/trace";
import { activityItems, stepView } from "./trace-display";
import { ToolStepRow, WorkingNote, toDetailString } from "./working-trace-rows";
import { plural } from "@/lib/format";
import { STATES } from "@/ui/aomi/states";
import { runLabel } from "@/scheduled/inputs";

/**
 * A delegated child agent, as one row of the working trace.
 *
 * The row is a live surface joined from two sources (see the reconciliation
 * contract in `@aomi-labs/react`'s `TaskRunState`):
 *   • while the child runs there is **no** transcript part — the trace renders
 *     a synthetic row straight off the `taskRuns` sidecar (`run`);
 *   • when the parent's `task` tool-call part lands it renders the same row
 *     (`tool`), with the sidecar still supplying steps and the summary;
 *   • on reload of an older thread there is no sidecar at all, so the row
 *     degrades to what the transcript carries — label from the args, staged
 *     count from the result, no steps.
 *
 * Each child starts folded. Only the reader changes its disclosure.
 */

const STATUS_TEXT: Record<TaskRunStatus, string> = {
  running: STATES.working.label,
  completed: STATES.done.label,
  failed: STATES.failed.label,
  stalled: "Stalled",
  cancelled: "Cancelled",
};

/**
 * Quiet time after the newest step before the row says the child is still
 * working. Steps land only when complete, so a long model reply shows no new
 * step until it finishes.
 */
const IDLE_HINT_SECONDS = 10;

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const asText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim().length > 0 ? value : undefined;

const asCount = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const summaryValue = (value: unknown): string | undefined => {
  if (typeof value === "string") return asText(value)?.trim();
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (item) =>
        typeof item === "string" ||
        typeof item === "number" ||
        typeof item === "boolean",
    )
  ) {
    return value.map(String).join(", ");
  }
  return undefined;
};

const summaryLabel = (key: string): string => {
  const words = key.replace(/[_-]+/g, " ").trim();
  return words.length > 0 ? `${words[0]!.toUpperCase()}${words.slice(1)}` : key;
};

/**
 * `thread_return.value` may be structured for the parent orchestrator. The
 * task-completion event carries that value as a string, but the compact agent
 * row is a prose surface: preserve ordinary text, extract an explicitly named
 * human summary. When there is no explicit summary field, flatten scalar fields
 * into readable `Input: … · Output: …` prose instead of leaking JSON syntax.
 */
const completionSummary = (value: unknown): string | undefined => {
  const text = asText(value)?.trim();
  if (!text || (!text.startsWith("{") && !text.startsWith("["))) return text;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "string") return asText(parsed);
    const record = asRecord(parsed);
    const namedSummary =
      asText(record?.summary) ??
      asText(record?.message) ??
      asText(record?.reason);
    if (namedSummary) return namedSummary.trim();
    if (!record) return undefined;
    const facts = Object.entries(record).flatMap(([key, field]) => {
      const rendered = summaryValue(field);
      return rendered ? [`${summaryLabel(key)}: ${rendered}`] : [];
    });
    return facts.length > 0 ? facts.join(" · ") : undefined;
  } catch {
    // TaskCompleted has a small wire budget, so a structured return can arrive
    // clipped into invalid JSON. Its opening delimiter still identifies it as
    // parent-only data; never fall back to rendering that fragment as prose.
    return undefined;
  }
};

/**
 * The `ChildTaskRequest` the mother sent for *this* child: `{label, agent,
 * prompt}`.
 *
 * A `task` call carries a batch — `{ tasks: [ChildTaskRequest, …] }` — so the
 * row reads the array item that belongs to it: its own wire index (batch
 * children are `<call id>:<one-based n>`), else the position of its result
 * among the batch's results, else a lone item. Without this a batched child
 * finds no `label` and falls back to the bare "agent" placeholder.
 */
const readArgs = (
  tool: ToolCallMessagePart | undefined,
  agentId: string,
  run: TaskRunState | undefined,
): Record<string, unknown> | undefined => {
  if (!tool) return undefined;
  const parse = () => {
    const direct = asRecord(tool.args);
    if (direct && Object.keys(direct).length) return direct;
    if (tool.argsText && tool.argsText !== "undefined") {
      try {
        return asRecord(JSON.parse(tool.argsText));
      } catch {
        return undefined;
      }
    }
    return undefined;
  };
  const parsed = parse();
  const tasks = Array.isArray(parsed?.tasks) ? parsed.tasks : undefined;
  if (!tasks) return parsed;

  const wireIndex = Number(run?.callId.match(/:(\d+)$/)?.[1]);
  let index = Number.isInteger(wireIndex) ? wireIndex - 1 : -1;
  if (index < 0) {
    const results = asRecord(tool.result)?.results;
    if (Array.isArray(results)) {
      index = results.findIndex((entry) => {
        const child = asRecord(entry);
        return (
          asText(child?.agent_id) === agentId ||
          asText(asRecord(child?.error)?.agent_id) === agentId
        );
      });
    }
  }
  if (index < 0 && tasks.length === 1) index = 0;
  return asRecord(tasks[index]) ?? parsed;
};

const toStatus = (value: unknown): TaskRunStatus | undefined => {
  switch (value) {
    case "running":
    case "completed":
    case "failed":
    case "stalled":
    case "cancelled":
      return value;
    default:
      return undefined;
  }
};

/** The saved workflow's name, with the run started when that is not `main`. */
const workflowLabel = (tool?: ToolCallMessagePart, live?: string) => {
  const name =
    asText(asRecord(tool?.result)?.workflow_name) || live || "Run workflow";
  const run = asText(readArgs(tool, "", undefined)?.run);
  return run && run !== "main" ? `${name} · ${runLabel(run)}` : name;
};

/** The public transcript records per-child status and counts, never private answers. */
export function transcriptAgent(
  agentId: string,
  tool?: ToolCallMessagePart,
  run?: TaskRunState,
): TaskRunState {
  const batch = asRecord(tool?.result);
  const result = Array.isArray(batch?.results)
    ? (batch.results
        .map(asRecord)
        .find(
          (child) =>
            (child?.agent_id ?? asRecord(child?.error)?.agent_id) === agentId,
        ) ?? batch)
    : batch;

  const workflow = tool?.toolName === "run_workflow";
  const status: TaskRunStatus =
    (workflow && batch?.status === "failed" ? "failed" : undefined) ??
    toStatus(result?.status) ??
    (workflow
      ? tool.result === undefined
        ? "running"
        : result?.error
          ? "failed"
          : "completed"
      : tool
        ? "completed"
        : "running");
  const steps: TaskRunStep[] = [];
  if (workflow && Array.isArray(result?.steps)) {
    for (const raw of result.steps) {
      const step = asRecord(raw);
      const toolName = asText(step?.tool);
      if (!toolName) continue;
      steps.push({
        kind: "tool_call",
        toolName,
        args: {},
        resultPreview:
          step?.ok === false ? STATES.failed.label : STATES.done.label,
        failed: step?.ok === false,
        childSeq: steps.length + 1,
      });
    }
  }
  return {
    agentId,
    status,
    agent: workflow ? "workflow" : "",
    callId: tool?.toolCallId ?? "",
    startedAt: 0,
    steps,
    label: workflow
      ? workflowLabel(tool)
      : (asText(readArgs(tool, agentId, run)?.label) ?? ""),
    stagedCount: asCount(result?.staged_count),
  };
}

/** Keep prior invocations separate. Only the current attempt determines the header. */
export type AgentRun = TaskRunState & { earlier?: readonly TaskRunState[] };

type TerminalNote = { index: number; text: string };

/** Read the child's post-`thread_return` transcript note at its larger budget. */
const terminalReturnNote = (run?: TaskRunState): TerminalNote | undefined => {
  const steps = run?.steps ?? [];
  let returnIndex = -1;
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i]!;
    if (step.kind === "tool_call" && step.toolName === "thread_return") {
      returnIndex = i;
      break;
    }
  }
  if (returnIndex < 0) return undefined;
  for (let i = steps.length - 1; i > returnIndex; i--) {
    const step = steps[i]!;
    if (step.kind !== "note") continue;
    const text = completionSummary(step.text);
    if (text) return { index: i, text };
  }
  return undefined;
};

/**
 * The child steps the row actually shows. Protocol `thread_return` stays
 * hidden, but its resulting message is humanized and kept as the final note.
 */
export const visibleAgentSteps = (
  run?: TaskRunState,
  workflow = run?.toolName === "run_workflow" || run?.agent === "workflow",
): TaskRunStep[] => {
  const source = run?.steps ?? [];
  const terminal = terminalReturnNote(run);
  const visible: TaskRunStep[] = [];

  source.forEach((step, index) => {
    if (step.kind === "tool_call") {
      if (
        step.toolName !== "thread_return" &&
        (step.failed ||
          showToolStep(step.toolName, step.display, step.resultPreview))
      )
        visible.push(step);
      return;
    }
    const text = step.text.trim();
    const structured = text.startsWith("{") || text.startsWith("[");
    if (structured) {
      if (terminal?.index === index) {
        visible.push({ ...step, text: terminal.text });
      }
      return;
    }
    visible.push(step);
  });

  const finalMessage = terminal?.text ?? completionSummary(run?.message);
  const last = visible[visible.length - 1];
  const report = workflow && run?.status === "completed";
  if (finalMessage && last?.kind === "note") {
    const note = last.text.trim();
    // The two channels clip at different lengths. Only the parent renders
    // the workflow report. For other tasks keep the longer copy.
    const coversMessage =
      note === finalMessage ||
      (finalMessage.endsWith("…") &&
        note.startsWith(finalMessage.slice(0, -1)));
    const clippedNote =
      note.endsWith("…") && finalMessage.startsWith(note.slice(0, -1));
    if (coversMessage && !report) return visible;
    if (coversMessage || clippedNote) visible.pop();
  }
  if (finalMessage && terminal === undefined && !report) {
    visible.push({
      kind: "note",
      text: finalMessage,
      childSeq: (source[source.length - 1]?.childSeq ?? 0) + 1,
    });
  }
  return visible;
};

/**
 * The step count shown for an agent row — visible tool calls when we have the
 * step stream, the backend's terminal count otherwise. Shared with
 * the trace header so "N steps" always matches what expanding reveals.
 */
export const agentStepCount = (run?: AgentRun): number => {
  if (!run) return 0;
  return [...(run.earlier ?? []), run].reduce(
    (total, attempt) =>
      total +
      (attempt.steps.length
        ? activityItems(visibleAgentSteps(attempt)).filter(
            (item) => item.kind !== "note",
          ).length
        : (attempt.stepCount ?? 0)),
    0,
  );
};

/**
 * Wall-clock, re-read once a second while the run is live. The tick is
 * information rather than decoration, so it runs under
 * `prefers-reduced-motion` too — only the pulsing marker stands still there.
 */
const useNow = (live: boolean): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  return now;
};

const secondsSince = (now: number, at: number): number =>
  Math.max(0, Math.round((now - at) / 1000));

/** What the child's newest step says beside its name, or how it ended. */
function agentChips(
  latest: StepView | undefined,
  status: TaskRunStatus,
  stagedCount: number,
): readonly DisplayChip[] {
  if (status !== "running" && status !== "completed")
    return [
      {
        kind: "status",
        status: "failed",
        icon: "glyph:x",
        label: STATUS_TEXT[status],
      },
    ];
  const chips = latest?.chips ?? [];
  if (latest?.outcome === "failed")
    return chips.some(
      (chip) => chip.kind === "status" && chip.status === "failed",
    )
      ? chips
      : [
          {
            kind: "status",
            status: "failed",
            icon: "glyph:x",
            label: STATES.failed.label,
          },
        ];
  return status === "completed" &&
    stagedCount > 0 &&
    !chips.some((chip) => chip.kind === "count" && chip.of === "transactions")
    ? [
        ...chips,
        {
          kind: "count",
          icon: "glyph:receipt",
          of: "transactions",
          n: stagedCount,
          label: plural(stagedCount, "transaction"),
        },
      ]
    : chips;
}

export type WorkingAgentProps = {
  review?: DisplayToolPart;
  viewKey: string;
  agentId: string;
  /** Reconstructed from task events when available. */
  run?: AgentRun;
  /** The parent's `task` tool-call part, once the delegation has landed. */
  tool?: ToolCallMessagePart;
  /** The child is running in the live turn. */
  active: boolean;
  /** Play the entrance animation (false for scrollback / reloaded turns). */
  animate: boolean;
};

export const WorkingAgent: FC<WorkingAgentProps> = ({
  agentId,
  run,
  tool,
  review,
  viewKey,
  active,
  animate,
}) => {
  const { wallets } = useTraceAttribution();
  const fallback = useMemo(
    () => transcriptAgent(agentId, tool, run),
    [agentId, tool, run],
  );
  const workflow =
    tool?.toolName === "run_workflow" ||
    run?.toolName === "run_workflow" ||
    run?.agent === "workflow";
  const status =
    workflow && fallback.status === "failed"
      ? "failed"
      : (run?.status ?? fallback.status);
  const live = status === "running";
  const taskName = asText(run?.label) || fallback.label;
  const label = workflow
    ? workflowLabel(tool, asText(run?.label))
    : taskName
      ? taskName + (run?.resumed && !run.earlier?.length ? " · resumed" : "")
      : "Subagent";

  const stagedCount = run?.stagedCount ?? fallback.stagedCount ?? 0;
  // Draft IDs belong to one attempt. A retry may use the same IDs.
  const { rows, steps, current } = useMemo(() => {
    const renderSteps = (attempt: TaskRunState) => {
      const { steps, rows } = activityRows(
        activityItems(visibleAgentSteps(attempt, workflow)),
        wallets,
        `${viewKey}:${attempt.callId}`,
        attempt.status === "running",
      );
      // References are local to the attempt, even if a retry reuses IDs.
      const tools = steps.flatMap(({ item }) =>
        item.kind === "tool" ? [item.tool] : [],
      );
      return {
        steps,
        rows: rows.map((row) => ("text" in row ? { ...row, tools } : row)),
      };
    };
    const current = renderSteps(
      run && (run.steps.length || !fallback.steps.length) ? run : fallback,
    );
    const attempts = [...(run?.earlier ?? []).map(renderSteps), current];
    return {
      rows: attempts.flatMap((attempt) => attempt.rows),
      steps: attempts.flatMap((attempt) => attempt.steps),
      current,
    };
  }, [run, wallets, fallback, workflow, viewKey]);
  const expandable = live || rows.length > 0 || !!review;
  const [expanded, setOpen] = useChatViewFlag(`child:${viewKey}`, false);
  const open = expandable && expanded;
  const [all, setAll] = useChatViewFlag(`steps:${viewKey}`, false);
  // A recovered tool error belongs to its own row, not the workflow outcome.
  const latest = leadOf(
    workflow && status === "completed"
      ? current.steps.filter(({ view }) => view.outcome !== "failed")
      : current.steps,
    ({ view }) => view,
  );
  // The last thing a finished helper looked up isn't what its task came to.
  const research =
    !workflow &&
    !!taskName &&
    status === "completed" &&
    stagedCount === 0 &&
    latest?.view.outcome !== "failed";
  const chips =
    open || research ? [] : agentChips(latest?.view, status, stagedCount);
  // Children only animate the first time they are shown, so reopening a folded
  // row replays nothing. A row that mounted already-finished never animates.
  const animatedCount = useRef(animate ? 0 : Number.MAX_SAFE_INTEGER);
  useEffect(() => {
    if (!animate) return;
    animatedCount.current = Math.max(animatedCount.current, rows.length);
  }, [animate, rows.length]);

  const showIdle = !workflow && live && open;
  const now = useNow(showIdle);
  // Between steps the child is waiting on its model or a tool; say so once the
  // quiet outlasts a normal step, so a long reply never reads as a hang.
  const idleSeconds =
    showIdle && run?.lastActivityAt ? secondsSince(now, run.lastActivityAt) : 0;
  const idleHint =
    idleSeconds >= IDLE_HINT_SECONDS
      ? `working · last step ${idleSeconds}s ago`
      : undefined;

  return (
    <div
      className={cn(
        "aui-working-agent -ml-[1.5px] flex flex-col",
        animate &&
          "animate-in fade-in-0 slide-in-from-bottom-1 duration-slow motion-reduce:animate-none",
      )}
      data-agent-id={agentId}
      data-live={live}
      data-open={open}
    >
      <TraceLine
        lineId={viewKey}
        icon={workflow ? "glyph:workflow" : "glyph:agent"}
        heading={label}
        chips={chips}
        failed={
          (!live && status !== "completed") || latest?.view.outcome === "failed"
        }
        count={run?.steps.length ? steps.length : run?.stepCount}
        running={live && active}
        open={open}
        expandable={expandable}
        agent={{
          label,
          status: STATUS_TEXT[status],
        }}
        animate={animate}
        onToggle={() => {
          setOpen(!open);
        }}
      />
      <Fold keep open={open}>
        <div className="aui-working-agent-rail mt-0.5 mb-1.5">
          <StepWindow
            open={open}
            live={live}
            count={rows.length}
            expanded={all}
            onExpandedChange={setAll}
            stepCount={steps.length}
          >
            {rows.map((entry, i) => {
              const newest =
                current.rows.length > 0 && i === rows.length - 1 && !idleHint;
              const childActive = active && live && open && newest;
              const childAnimate = i >= animatedCount.current;
              if ("text" in entry) {
                return (
                  <div key={entry.key} className="aui-trace-row">
                    <WorkingNote
                      text={entry.text}
                      tools={entry.tools}
                      workflow={workflow}
                      animate={childAnimate}
                      active={childActive}
                    />
                  </div>
                );
              }
              return (
                <Grow key={entry.key} animate={childAnimate}>
                  <RowView
                    row={entry.row}
                    active={childActive}
                    live={live && open}
                  />
                </Grow>
              );
            })}
            {review && (
              <ToolStepRow
                viewKey={review.toolCallId}
                view={stepView(
                  review.toolName,
                  review.display,
                  true,
                  review.result,
                  wallets,
                )}
                detailText={toDetailString(review.result)}
                active={false}
                animate={false}
              />
            )}
            {idleHint && (
              <div
                className={cn(
                  "aui-working-agent-idle type-meta py-1 pl-6 leading-5",
                  active ? "aui-working-shimmer" : "text-aomi-muted",
                )}
              >
                {idleHint}
              </div>
            )}
          </StepWindow>
        </div>
      </Fold>
    </div>
  );
};
