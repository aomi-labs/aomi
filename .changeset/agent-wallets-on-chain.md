---
"@aomi-labs/client": patch
"@aomi-labs/cli": patch
"@aomi-labs/widget": patch
---

Agent wallets are accounts on chain. An address in `agentWallets()` is the
wallet's own, and `operating_address` is deprecated.

- `pending` on a wallet names the families that are still being made, and
  `deposits_stopped` the ones that take no deposits for now.
- `createAgentWallet` can fail with `agent_wallet_limit` (five a day) and
  `solana_wallets_stopped`.
- Gas is free except on Ethereum, where it comes from the wallet's own ETH.
  Send and the transaction review say so.
- `aomi wallets list` and `create` show an address being made or stopped.
