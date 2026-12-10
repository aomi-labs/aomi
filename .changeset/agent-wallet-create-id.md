---
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
---

`aomi.account.wallets.createAgentWallet({ id, name })` takes an optional `id`,
a UUID the caller picks. A create repeated with the same id answers the wallet
the first one made, so retrying after a timeout never makes a second wallet.
Another account's id is a 409 `agent_wallet_id_taken`. The widget's New agent
wallet sheet sends one id per sheet, so a double submit makes one wallet.
