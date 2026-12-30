---
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
---

An owner sees what an agent wallet's Swig vault holds, withdraws it to their
own wallet and removes the agent's permissions, for archived wallets too.
`aomi.account.wallets.withdrawVault` and `removeVaultRole` prepare, ask the
owner's Solana wallet to sign and confirm. Agent wallets carry `vaults`, and
`agentWalletBalances` answers each vault's balance, state and permissions.
