import { isAgentSlug } from "@aomi-labs/client";

/**
 * Host-owned agent routing; users get no agent control. A chat talks to its
 * thread's agent when `agents` lists it, else to `defaultAgent`, else to
 * `aomi/main`. A host's own switcher picks a listed agent for the current
 * thread with `useControl().onAgentSelect`.
 */
export type AomiRoutingConfig = {
  /** Agents a chat may talk to, each `publisher/name`. */
  agents?: readonly string[];
  /** The agent a chat talks to unless its thread picked a listed one; it counts as listed. */
  defaultAgent?: string;
};

export type NormalizedAomiRouting = {
  agents: readonly string[];
  defaultAgent: string | null;
  error: string | null;
};

export function normalizeAomiRouting(
  routing?: AomiRoutingConfig,
): NormalizedAomiRouting {
  const defaultAgent = routing?.defaultAgent ?? null;
  const agents = [
    ...new Set([
      ...(routing?.agents ?? []),
      ...(defaultAgent ? [defaultAgent] : []),
    ]),
  ];
  if (!agents.every(isAgentSlug)) {
    return {
      agents: [],
      defaultAgent: null,
      error: "Routing agents need a publisher/name slug.",
    };
  }
  return { agents, defaultAgent, error: null };
}

/** The agent a thread talks to under `routing`; `null` is `aomi/main`. */
export function routedAgent(
  routing: NormalizedAomiRouting,
  threadAgent: string | null,
): string | null {
  return threadAgent && routing.agents.includes(threadAgent)
    ? threadAgent
    : routing.defaultAgent;
}
