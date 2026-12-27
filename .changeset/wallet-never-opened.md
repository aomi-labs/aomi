---
"@aomi-labs/client": minor
"@aomi-labs/widget": patch
"@aomi-labs/cli": patch
---

Say “Couldn’t open MetaMask” and “Nothing was sent” when a signature request ended before the wallet was asked. A line with one step opens straight to its details. Prepared transactions nobody was asked to sign read “Not sent” once the turn is over. Custom renderers can use `unopenedWallet` from `@aomi-labs/client/trace`.
