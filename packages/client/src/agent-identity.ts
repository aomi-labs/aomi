// How an agent is named wherever it is shown (composer, CLI). Agents are
// `publisher/name`; their artwork belongs to their packages.
import type { AgentCard } from "./types";

export type AgentInfo = {
  /** Exact agent id received from the backend or caller. */
  id: string;
  /** The name of an Aomi agent or a bare built-in, which picks Aomi's own
   * mark; empty for another publisher's agent. */
  brandId: string;
  displayName: string;
};

/** The agent card's display name when there is one, else the slug's name. */
export function resolveAgentIdentity(value: string | AgentCard): AgentInfo {
  const id = typeof value === "string" ? value : value.agent;
  const name = id.split("/").at(-1) ?? id;
  return {
    id,
    brandId: id.startsWith("aomi/") || !id.includes("/") ? name : "",
    displayName:
      typeof value === "string"
        ? name
            .split(/[-_\s]+/gu)
            .filter(Boolean)
            .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
            .join(" ") || "Unknown Agent"
        : value.display_name,
  };
}
