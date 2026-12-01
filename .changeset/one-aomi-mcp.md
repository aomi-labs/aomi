---
"@aomi-labs/account": patch
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
---

One Aomi MCP: OAuth names a single MCP resource, `<portal>/v1/mcp`, with the
`mcp`, `aomi:read` and `aomi:write` scopes (app-locked `/v1/apps/<app>/mcp`
keeps its agent scopes). `AomiOAuthResource` drops the retired
`/v1/agent/mcp` and `/v1/pipeline/mcp` members, the connections list shows
every MCP client as `Aomi MCP`, and the connect sheet offers one MCP URL.
