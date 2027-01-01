---
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
---

Add a History tab to the portfolio: what the wallets did, on which app and network, what moved and what it cost, with filters and a sheet for each transaction. Hovering a transaction link shows the same decoded transaction, read by the backend instead of from the chat's tool results. `aomi.portfolio.transactions` and `aomi.portfolio.transaction` read them. Token suggestions no longer repeat the token's name under it.
