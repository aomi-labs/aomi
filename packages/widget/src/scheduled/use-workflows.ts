"use client";
import { useEffect, useState } from "react";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";

const FAST = 3000;
const SLOW = 15000;
// The job id may arrive in the chat before the first receipt exists.
const RECEIPT_WAIT = 45000;

type Demand = { every: number; refetch: () => unknown };
type Poll = {
  demands: Map<symbol, Demand>;
  every?: number;
  timer?: ReturnType<typeof setInterval>;
};
// One timer per viewer, at the fastest interval any mounted reader asks for.
const polls = new Map<string, Poll>();

function schedule(viewer: string, poll: Poll) {
  const demands = [...poll.demands.values()];
  const every = demands.length
    ? Math.min(...demands.map((d) => d.every))
    : undefined;
  if (every === poll.every) return;
  clearInterval(poll.timer);
  poll.every = every;
  poll.timer = undefined;
  if (every === undefined) {
    polls.delete(viewer);
    return;
  }
  poll.timer = setInterval(() => {
    const first = poll.demands.values().next().value;
    if (first && !document.hidden) void first.refetch();
  }, every);
}

function useSharedPoll(
  viewer: string | undefined,
  refetch: () => unknown,
  every: number | undefined,
) {
  const [id] = useState(() => Symbol("workflows"));
  useEffect(() => {
    if (!viewer || every === undefined) return;
    const poll = polls.get(viewer) ?? { demands: new Map() };
    polls.set(viewer, poll);
    poll.demands.set(id, { every, refetch });
    schedule(viewer, poll);
    return () => {
      poll.demands.delete(id);
      schedule(viewer, poll);
    };
  }, [viewer, refetch, every, id]);
}

/**
 * The viewer's workflows and runs. `active` keeps the list fresh while the Hub
 * is open, `pending` polls fast for a requested run, and `runId` waits for one
 * receipt. All readers of a viewer share one poll.
 */
export function useWorkflows(
  viewer?: string,
  {
    active = false,
    pending = false,
    runId,
  }: {
    active?: boolean;
    pending?: boolean;
    runId?: string;
  } = {},
) {
  const { account } = useAomiRuntime();
  const result = useDisplayQuery({
    resource: "scheduled",
    parameters: ["workflows", viewer],
    enabled: !!viewer,
    staleTime: 0,
    fetcher: (signal) => account.listWorkflows(signal),
  });
  const { refetch, data } = result;
  const running = data?.runs.some(
    (run) => run.status === "processing" || run.status === "pending",
  );

  const receipt = runId
    ? data?.runs.find((r) => r.thread_id === runId || r.job_id === runId)
    : undefined;
  const found = !!receipt;
  const waiting =
    receipt?.status === "processing" || receipt?.status === "pending";
  const [expired, setExpired] = useState<string>();
  useEffect(() => {
    if (!viewer || !runId || found) return;
    const timer = setTimeout(() => setExpired(runId), RECEIPT_WAIT);
    return () => clearTimeout(timer);
  }, [viewer, runId, found]);
  const watching = !!runId && (found ? waiting : expired !== runId);

  useSharedPoll(
    viewer,
    refetch,
    pending || watching || (active && running)
      ? FAST
      : active
        ? SLOW
        : undefined,
  );
  return { ...result, receipt, watching };
}
