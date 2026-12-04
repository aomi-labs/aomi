import type { AgentCard } from "./types";

/** A canonical `publisher/name` agent slug. */
export function isAgentSlug(value: string): boolean {
  return /^[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*$/.test(value);
}

/** Read the key-resolution response; never infer a hosted identity from a name. */
export function normalizeAgentCard(value: unknown): AgentCard | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (
    !Number.isSafeInteger(row.agent_id) ||
    typeof row.agent !== "string" ||
    !isAgentSlug(row.agent) ||
    typeof row.display_name !== "string"
  )
    return null;
  return {
    agent_id: row.agent_id as number,
    agent: row.agent,
    display_name: row.display_name,
    ...(typeof row.includes_unverified === "boolean" && {
      includes_unverified: row.includes_unverified,
    }),
    metadata:
      row.metadata &&
      typeof row.metadata === "object" &&
      !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {},
  };
}
