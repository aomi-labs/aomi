---
"@aomi-labs/account": patch
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
"@aomi-labs/deploy": patch
---

One Aomi MCP: OAuth names a single MCP resource, `https://<AGENT_MCP_HOST>/`
(or `<portal>/v1/mcp` without an MCP host), with the `mcp`, `aomi:read` and
`aomi:write` scopes. An agent-locked MCP is `<that base>/<publisher>/<name>`
with the same scopes; `mcp:agent` is gone. `Resources.mcp` and the `mcp`
resource kind replace `agentGatewayMcp` and `dedicatedAgentGatewayMcp`, and the
`pipelineMcp` kind and resources are gone. `AomiOAuthResource` drops the
retired `/v1/agent/mcp`, `/v1/pipeline/mcp` and `/v1/agents/<agent>/mcp`
members, the connections list shows every MCP client as `Aomi MCP`, and the
connect sheet offers one MCP URL. The Agent API contract describes `/v1/mcp`
(operation `mcp`) and `/v1/mcp/{publisher}/{name}` (operation `agentMcp`).

`@aomi-labs/account/policy` exports `MCP_TOOL_SCOPES` (the scope each unified
MCP tool needs, matching the contract's `x-aomi-mcp-tool-scopes`). Retired MCP
resources are not rebound.
