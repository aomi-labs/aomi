import { useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useGitHubSession } from "@/components/control-plane/github-session-context";
import {
  buildQueryKeys,
  buildQueryStaleTime,
  githubAccountKey,
} from "@/features/deploy/query-keys";
import {
  GitHubSignInPanel,
  LoadingPanel,
} from "@/features/deploy/components/deployments/ui/state-panels";
import { AgentHealthView } from "./agent-health-view";
import { operateAgentDetailFetch, type ObservabilityWindow } from "./client";
import {
  liveAgentDetailView,
  type LiveAgentDetailPayload,
} from "./live-agent-detail";
import { PageHeader, pageFrame } from "@/components/control-plane/page";
import { aomiButton } from "@aomi-labs/widget/controls";

function operateHref(
  path: string,
  values: Record<string, string | null>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, value);
  }
  return `${path}${params.size ? `?${params}` : ""}`;
}

export function AgentDetailPage({ agentId }: { agentId: number }) {
  const router = useRouter();
  const [window, setWindow] = useState<ObservabilityWindow>("24h");
  const { account } = useGitHubSession();
  const accountKey = githubAccountKey(account.githubLogin);
  const detailQuery = useQuery({
    queryKey: [
      ...buildQueryKeys.agentDetail(accountKey ?? "unavailable", agentId),
      window,
    ],
    queryFn: () =>
      operateAgentDetailFetch<LiveAgentDetailPayload>(agentId, window),
    enabled: account.signedIn && accountKey !== null,
    staleTime: buildQueryStaleTime.operate,
  });
  const payload = detailQuery.data ?? null;
  const error = detailQuery.error
    ? detailQuery.error instanceof Error
      ? detailQuery.error.message
      : "Detail request failed"
    : null;

  if (account.loading) {
    return <LoadingPanel label="Checking GitHub session..." />;
  }
  if (!account.signedIn) {
    return <GitHubSignInPanel error={null} />;
  }

  if (error) {
    return (
      <div className={pageFrame}>
        <PageHeader
          title="Health unavailable"
          description={<p>{error}</p>}
          actions={
            <>
              {window !== "24h" ? (
                <button
                  type="button"
                  onClick={() => setWindow("24h")}
                  className={aomiButton({ variant: "ghost" })}
                >
                  Return to 24 hours
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void detailQuery.refetch()}
                className={aomiButton()}
              >
                Retry
              </button>
            </>
          }
        />
      </div>
    );
  }

  if (!payload) {
    return (
      <LoadingPanel label="Loading live observability…" />
    );
  }

  const view = liveAgentDetailView(payload);
  const agent = payload.detail.agent.name;
  const projectValue = payload.detail.project
    ? String(payload.detail.project.id)
    : null;
  return (
    <AgentHealthView
      agent={view.agent}
      window={window}
      onWindowChange={setWindow}
      onBack={() =>
        router.navigate({
          href: operateHref("/operate/observability", {
            project: projectValue,
          }),
        })
      }
      onOpenTrace={(tool) =>
        router.navigate({
          href: operateHref("/operate/logs", {
            agent,
            tool,
            project: projectValue,
          }),
        })
      }
      onOpenTx={(tx) =>
        router.navigate({
          href: operateHref("/operate/transactions", {
            agent,
            tx,
            project: projectValue,
          }),
        })
      }
    />
  );
}
