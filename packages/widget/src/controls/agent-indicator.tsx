"use client";

import { useAuthEndpoints } from "@aomi-labs/react";
import type { AgentTagRequest } from "@/composer/capability-composer/model";
import { resolveAgentIdentity, type AgentInfo } from "@aomi-labs/client";
import { getAgentIcon } from "@/icons/agent-map";
import { IdentityMark } from "@/icons/identity-mark";
import { cn } from "@/lib/cn";
import { testIds } from "@/test-ids";

/** What a chat calls its agent: the hosted card's name, else its id's. */
export function useAgentIdentity(agent?: string | null): AgentInfo | null {
  const { state } = useAuthEndpoints();
  if (!agent) return null;
  // Hosted identity takes precedence over a name shared by several publishers.
  return resolveAgentIdentity(
    state.agentCards.find((candidate) => candidate.agent === agent) ?? agent,
  );
}

/** The agent's own logo when Aomi draws one, else the round mark of its id. */
export function AgentLogo({
  identity,
  size = 16,
  className,
}: {
  identity: AgentInfo;
  size?: 16 | 48;
  className?: string;
}) {
  const Icon = getAgentIcon(identity.brandId);
  return Icon ? (
    <Icon
      aria-hidden
      className={cn("shrink-0", size === 48 ? "size-12" : "size-4", className)}
    />
  ) : (
    <IdentityMark
      id={identity.id}
      kind="agent"
      size={size}
      className={className}
    />
  );
}

/** Who this chat talks to, beside the composer's model and safety controls. */
export function AgentIndicator({ agent }: { agent?: AgentTagRequest }) {
  const identity = useAgentIdentity(agent?.agent);
  if (!identity) return null;
  return (
    <span
      data-testid={testIds.composerSelectedAgent}
      aria-label={`Selected agent: ${identity.displayName}`}
      title={identity.id}
      className="text-aomi-fg type-control inline-flex h-8 min-w-0 shrink-0 items-center gap-1.5 px-2"
    >
      <AgentLogo identity={identity} />
      <span className="max-w-40 truncate">{identity.displayName}</span>
    </span>
  );
}
