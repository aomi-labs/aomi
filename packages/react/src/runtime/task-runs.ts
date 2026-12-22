"use client";

import { useMemo } from "react";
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
