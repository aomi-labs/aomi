"use client";

import type { Event } from "@aomi-labs/client";
import {
  selectTaskRuns,
  type TaskRunState,
  type ThreadTaskRuns,
} from "@aomi-labs/client/trace";

import { useAomiRuntime } from "../interface";

export {
  EMPTY_TASK_RUNS,
  selectTaskRuns,
  type TaskRunState,
  type TaskRunStatus,
  type TaskRunStep,
  type ThreadTaskRuns,
} from "@aomi-labs/client/trace";

type Scope = "thread" | "turn";
const selected = new WeakMap<
  readonly Event[],
  Partial<Record<Scope, ThreadTaskRuns>>
>();

/** Every message row asks for these, so one event list is read once. */
export function useThreadTaskRuns(scope: Scope = "thread"): ThreadTaskRuns {
  const { events } = useAomiRuntime();
  let runs = selected.get(events);
  if (!runs) selected.set(events, (runs = {}));
  return (runs[scope] ??= selectTaskRuns(events, scope));
}

export function useTaskRun(
  agentId: string | undefined,
): TaskRunState | undefined {
  const runs = useThreadTaskRuns();
  return agentId ? runs[agentId] : undefined;
}
