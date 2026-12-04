---
"@aomi-labs/account": patch
"@aomi-labs/client": patch
"@aomi-labs/cli": patch
---

One Aomi scope ladder: public ⊂ `aomi:read` ⊂ `aomi:act` ⊂ `aomi:execute`,
for MCP and REST alike. `mcp`, `aomi:write`, `agent:*` and `pipeline:*` are
gone; a grant holding a rung holds every rung below it (`withScopeLadder`,
`SCOPE_LADDER` in `@aomi-labs/account/policy`). The SDK and CLI sign in with
the three rungs. `MCP_TOOL_SCOPES` and `MCP_CAP_TOOLS` and the SDK's
`ROUTE_SCOPES` are generated from the contract's `x-aomi-operations`
(`pnpm generate:contracts`). The Agent API contract drops the Task routes
(`/v1/task/build`, `/v1/task/{quoteId}/status`, `/v1/task/{quoteId}/result`)
and their `Task*` schemas from the generated client types.
