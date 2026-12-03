---
"@aomi-labs/account": patch
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
---

One Aomi MCP: OAuth names a single MCP resource, `<portal>/v1/mcp`, with the
`mcp`, `aomi:read` and `aomi:write` scopes (agent-locked
`/v1/agents/<agent>/mcp` keeps its agent scopes). The `agentGatewayMcp`
resource is now `/v1/mcp`, and the `pipelineMcp` kind and resources are gone.
`AomiOAuthResource` drops the retired `/v1/agent/mcp` and `/v1/pipeline/mcp`
members, the connections list shows every MCP client as `Aomi MCP`, and the
connect sheet offers one MCP URL.

`@aomi-labs/account/policy` exports `MCP_TOOL_SCOPES` (the scope each unified
MCP tool needs) and `retiredMcpResources`; a dynamically registered client
bound to a retired MCP is rebound to the unified MCP on the same host.
`parseBetterAuthRing` takes an optional secret name for its error messages, so
other versioned key rings (the Edge's `EDGE_BUILD_HANDLE_SECRET`) reuse it.
