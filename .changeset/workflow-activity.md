---
"@aomi-labs/account": patch
"@aomi-labs/client": patch
"@aomi-labs/cli": patch
"@aomi-labs/react": patch
"@aomi-labs/widget": patch
---

Identify the parent tool on live task starts and show workflow runs separately from subagents in chat activity.

Replace program strings and JSON plans with checked TypeScript in `run_code`, the run SDK and the CLI. Render the tools called from code in live and restored traces.

Share chat tool rows, portfolio marks, grouping and output paging across subagents and instruction and script workflows.

Portfolio tags identify holdings and positions without inferring signing permissions. Linked wallet groups use `walletIds` for account shortcuts and trace labels.

Recover saved wallet reports after a lost response so confirmed transactions don’t prompt another send.

Request a fresh Solana signature on manual retry after the server rejects a changed message.
