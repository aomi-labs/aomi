---
"@aomi-labs/account": patch
---

An MCP grant that may spend (`aomi:act` or higher) carries a budget of $20 per
UTC day. `@aomi-labs/account/policy` exports `mcpGrantBudget`, the `GrantBudget`
type and `AOMI_GRANT_BUDGET_CLAIM`, the access-token claim Better Auth now
writes on MCP tokens. An OAuth `Principal` carries it as `budget`.
