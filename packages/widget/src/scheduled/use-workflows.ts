"use client";
import { useEffect, useState } from "react";
import { runActive } from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { useAomi } from "@/account/transport";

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
 * The viewer's workflows and runs. `active` keeps the list fresh while it is
 * on screen and `runId` waits for one run to appear. An open receipt follows
 * its own run instead. All readers of a viewer share one poll.
 */
export function useWorkflows(
  viewer?: string,
  {
    active = false,
    runId,
  }: {
    active?: boolean;
    runId?: string;
  } = {},
) {
  const aomi = useAomi();
  const result = useDisplayQuery({
    resource: "scheduled",
    parameters: ["workflows", viewer],
    enabled: !!viewer,
    staleTime: 0,
    fetcher: (signal) => aomi.workflows.list({ signal }),
  });
  const { refetch, data } = result;
  const inFlight = data?.runs.some(runActive);

  const receipt = runId
    ? data?.runs.find((r) => r.thread_id === runId || r.job_id === runId)
    : undefined;
  const found = !!receipt;
  const [expired, setExpired] = useState<string>();
  useEffect(() => {
    if (!viewer || !runId || found) return;
    const timer = setTimeout(() => setExpired(runId), RECEIPT_WAIT);
    return () => clearTimeout(timer);
  }, [viewer, runId, found]);
  const watching = !!runId && !found && expired !== runId;

  useSharedPoll(
    viewer,
    refetch,
    watching || (active && inFlight) ? FAST : active ? SLOW : undefined,
  );
  return { ...result, receipt, watching };
}
