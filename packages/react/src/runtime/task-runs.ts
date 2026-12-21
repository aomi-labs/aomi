"use client";

import { useMemo } from "react";
import type {
  Display,
  Event,
  TaskActivityEvent,
  TaskCompletedEvent,
  TaskPhaseEvent,
  TaskStartedEvent,
} from "@aomi-labs/client";

import { useAomiRuntime } from "../interface";
import { parseTimestamp } from "./timestamp";

export type TaskRunStep =
  | {
      kind: "tool_call";
      toolName: string;
      toolCallId?: string;
      sourceCallId?: string;
      args: unknown;
      resultPreview: string;
      /** Code emits a pending and a settled event with one shared index. */
      codeStep?: number;
      running?: boolean;
      failed?: boolean;
      /** The child's own trace display, when the host made one. */
      display?: Display;
      childSeq: number;
    }
  | { kind: "note"; text: string; childSeq: number };

export type TaskRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "stalled"
  | "cancelled";

export type TaskRunState = {
  turnId?: string;
  agentId: string;
  callId: string;
  /** Parent tool, available before its result for new runs. */
  toolName?: string;
  label: string;
  /** The agent's `publisher/name`; empty until its first task event. */
  agent: string;
  status: TaskRunStatus;
  startedAt: number;
  /** When the newest step arrived (epoch ms); absent before the first step. */
  lastActivityAt?: number;
  phase?: string;
  elapsedMs?: number;
  steps: TaskRunStep[];
  message?: string;
  stagedCount?: number;
  durationMs?: number;
  stepCount?: number;
};

export type ThreadTaskRuns = Readonly<Record<string, TaskRunState>>;

export const EMPTY_TASK_RUNS: ThreadTaskRuns = Object.freeze({});

type TaskEvent =
  | TaskStartedEvent
  | TaskPhaseEvent
  | TaskActivityEvent
  | TaskCompletedEvent;

const isTaskEvent = (event: Event): event is TaskEvent =>
  event.type === "task_started" ||
  event.type === "task_phase" ||
  (event.type === "task_activity" &&
    !(event.kind === "code" && event.parent_tool === "run_code")) ||
  event.type === "task_completed";

const emptyRun = (event: TaskEvent): TaskRunState => ({
  ...(event.turn_id && { turnId: event.turn_id }),
  agentId: event.agent_id,
  callId: event.call_id,
  label: "",
  agent: "",
  status: "running",
  // The wire sends epoch seconds; consumers compare against Date.now() ms.
  startedAt: parseTimestamp(event.occurred_at),
  steps: [],
});

// Replayed production events carry `app` and name main `default`.
const taskAgent = (event: TaskStartedEvent | TaskPhaseEvent): string => {
  const stored = event as { agent?: string; app?: string };
  const agent = stored.agent ?? stored.app ?? "";
  return agent === "default" ? "aomi/main" : agent;
};

const insertStep = (
  steps: TaskRunStep[],
  event: TaskActivityEvent,
): TaskRunStep[] => {
  if (steps.some((step) => step.childSeq === event.child_seq)) return steps;
  if (event.kind === "code") {
    const prior = steps.find(
      (step) => step.kind === "tool_call" && step.codeStep === event.step_index,
    );
    if (
      prior?.kind === "tool_call" &&
      (!prior.running || event.ok === undefined)
    )
      return steps;
    const step: TaskRunStep = {
      kind: "tool_call",
      toolName: event.tool_name,
      args: undefined,
      resultPreview: "",
      codeStep: event.step_index,
      running: event.ok === undefined,
      failed: event.ok === false,
      display:
        event.display ??
        (prior?.kind === "tool_call" ? prior.display : undefined),
      childSeq: prior?.childSeq ?? event.child_seq,
    };
    return [...steps.filter((s) => s !== prior), step].sort(
      (a, b) => a.childSeq - b.childSeq,
    );
  }
  const step: TaskRunStep =
    event.kind === "note"
      ? { kind: "note", text: event.text, childSeq: event.child_seq }
      : {
          kind: "tool_call",
          toolName: event.tool_name,
          ...(event.tool_call_id && { toolCallId: event.tool_call_id }),
          ...(event.source_call_id && { sourceCallId: event.source_call_id }),
          args: event.args,
          resultPreview: event.result_preview,
          ...(event.display && { display: event.display }),
          childSeq: event.child_seq,
        };
  return [...steps, step].sort((left, right) => left.childSeq - right.childSeq);
};

export function selectTaskRuns(
  events: readonly Event[],
  scope: "thread" | "turn" = "thread",
): ThreadTaskRuns {
  let scopedEvents = events;
  if (scope === "turn") {
    const start = events.findLastIndex(
      (event) => event.type === "message" && event.sender === "user",
    );
    const turnId =
      start >= 0
        ? events[start]?.turn_id
        : events.findLast((event) => event.turn_id)?.turn_id;
    scopedEvents = events
      .slice(Math.max(0, start))
      .filter((event) => !turnId || event.turn_id === turnId);
  }
  // Older task_started events only identify the child. Recover the parent
  // tool by call ID when its result is present in the transcript.
  const tools = new Map<string, string>();
  for (const event of scopedEvents) {
    if (event.type === "message" && event.tool_call_id && event.tool_name)
      tools.set(event.tool_call_id, event.tool_name);
  }
  const seenInvocations = new Set<string>();
  return scopedEvents
    .filter(isTaskEvent)
    .reduce<Record<string, TaskRunState>>((runs, event) => {
      const previous = runs[event.agent_id];
      const invocation = JSON.stringify([event.agent_id, event.call_id]);
      // Late activity from a previous invocation cannot overwrite the current
      // continuation. Its transcript remains the source for historical rows.
      if (
        previous?.callId !== event.call_id &&
        seenInvocations.has(invocation)
      ) {
        return runs;
      }
      seenInvocations.add(invocation);
      const current =
        previous?.callId === event.call_id ? previous : emptyRun(event);
      switch (event.type) {
        case "task_started":
          runs[event.agent_id] = {
            ...current,
            callId: event.call_id,
            toolName: event.tool_name ?? tools.get(event.call_id),
            label: event.label ?? "",
            agent: taskAgent(event),
            startedAt: parseTimestamp(event.occurred_at),
          };
          break;
        case "task_phase":
          runs[event.agent_id] = {
            ...current,
            agent: taskAgent(event),
            phase: event.phase,
            elapsedMs: event.elapsed_ms,
          };
          break;
        case "task_activity":
          runs[event.agent_id] = {
            ...current,
            ...(event.kind === "code" && { toolName: event.parent_tool }),
            steps: insertStep(current.steps, event),
            lastActivityAt: Math.max(
              current.lastActivityAt ?? 0,
              parseTimestamp(event.occurred_at),
            ),
          };
          break;
        case "task_completed":
          runs[event.agent_id] = {
            ...current,
            status: event.status,
            // Script completion carries status. Only a child agent writes prose.
            message: current.agent === "program" ? undefined : event.message,
            stagedCount: event.staged_count,
            stepCount: event.steps,
            durationMs: event.duration_ms,
          };
          break;
      }
      return runs;
    }, {});
}

export function useThreadTaskRuns(
  scope: "thread" | "turn" = "thread",
): ThreadTaskRuns {
  const { events } = useAomiRuntime();
  return useMemo(() => selectTaskRuns(events, scope), [events, scope]);
}

export function useTaskRun(
  agentId: string | undefined,
): TaskRunState | undefined {
  const runs = useThreadTaskRuns();
  return agentId ? runs[agentId] : undefined;
}
