import type { AgentCard, ThreadCatalog } from "./";
const agent: AgentCard = {
  agent_id: 42,
  agent: "publisher/name",
  display_name: "Name",
  metadata: {},
};
const catalog: ThreadCatalog = { packages: [] };
const toolsets: ThreadCatalog = {
  packages: [],
  // @ts-expect-error The backend's thread catalog has packages only.
  toolsets: [],
};
void [agent, catalog, toolsets];
