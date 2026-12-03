---
"@aomi-labs/account": patch
"@aomi-labs/client": patch
---

One Aomi pipeline: the MCP scopes are `mcp`, `aomi:read`, `aomi:act` and
`aomi:execute`; `aomi:write` is gone. The rungs form a ladder: a grant holding
`aomi:execute` holds `aomi:act` and `aomi:read`, and `aomi:act` holds
`aomi:read` (`withScopeLadder` in `@aomi-labs/account/policy`).
`MCP_TOOL_SCOPES` is the eight-tool table: `aomi_search` and `aomi_run` are
public, `aomi_read` and `aomi_wallet` need `aomi:read`, `aomi_wallet_set`,
`aomi_chat` and `aomi_retrieve` need `aomi:act`, and `aomi_commit` needs
`aomi:execute`. `MCP_CAP_TOOLS` names the tools a Build `cap` opens without a
token (`aomi_read`, `aomi_retrieve`). The Agent API contract drops the Task
routes (`/v1/task/build`, `/v1/task/{quoteId}/status`,
`/v1/task/{quoteId}/result`) and their `Task*` schemas from the generated
client types.
