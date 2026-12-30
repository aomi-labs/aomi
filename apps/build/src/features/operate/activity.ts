import type { OperateObservabilityResult } from "@aomi-labs/deploy";
import { useQuery } from "@tanstack/react-query";

import { useOptionalGitHubSession } from "@/components/control-plane/github-session-context";
import {
  buildQueryKeys,
  buildQueryStaleTime,
  githubAccountKey,
} from "@/lib/query-keys";

import { operateAgentDetailFetch, operateFetch } from "./client";
import type { LiveAgentDetailPayload } from "./live-agent-detail";

type AgentActivity = OperateObservabilityResult["agents"][number];

/**
 * What each agent did in the last 24 hours, by `publisher/name`, from the
 * Health page's own read.
 */
export function useActivity() {
  const session = useOptionalGitHubSession();
  const accountKey = githubAccountKey(session?.account.githubLogin ?? null);
  const { data, isPending } = useQuery({
    queryKey: buildQueryKeys.operate(
      accountKey ?? "unavailable",
      "observability",
    ),
    queryFn: () =>
      operateFetch<Pick<OperateObservabilityResult, "agents">>("observability"),
    enabled: Boolean(session?.account.signedIn) && accountKey !== null,
    staleTime: buildQueryStaleTime.operate,
  });
  return {
    agents: new Map(
      (data?.agents ?? []).map((agent): [string, AgentActivity] => [
        agent.slug,
        agent,
      ]),
    ),
    loading: session !== null && isPending,
  };
}

/** The sum of the values that were read; null when none was. */
export function total(values: (number | null | undefined)[]): number | null {
  const read = values.filter((value) => value != null);
  return read.length ? read.reduce((sum, value) => sum + value, 0) : null;
}

/** Hour by hour over several agents, newest last. */
export function totalHourly(
  series: (number[] | null | undefined)[],
): number[] | null {
  const read = series.filter((values) => values?.length) as number[][];
  if (!read.length) return null;
  const hours = Math.max(...read.map((values) => values.length));
  return Array.from({ length: hours }, (_, hour) =>
    read.reduce((sum, values) => {
      const value = values[values.length - hours + hour];
      return sum + (Number.isFinite(value) ? value : 0);
    }, 0),
  );
}

/** One agent's last 24 hours, by `publisher/name`, from its Health page's read. */
export function useAgentDay(slug: string) {
  const session = useOptionalGitHubSession();
  const accountKey = githubAccountKey(session?.account.githubLogin ?? null);
  const activity = useActivity();
  const agentId = activity.agents.get(slug)?.agentId;
  const { data, isPending } = useQuery({
    queryKey: [
      ...buildQueryKeys.agentDetail(accountKey ?? "unavailable", agentId ?? 0),
      "24h",
    ],
    queryFn: () =>
      operateAgentDetailFetch<LiveAgentDetailPayload>(agentId!, "24h"),
    enabled: accountKey !== null && Boolean(agentId),
    staleTime: buildQueryStaleTime.operate,
  });
  return {
    agentId,
    day: data,
    loading: activity.loading || (Boolean(agentId) && isPending),
  };
}
