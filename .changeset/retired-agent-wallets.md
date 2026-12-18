---
"@aomi-labs/client": patch
"@aomi-labs/account": patch
"@aomi-labs/widget": patch
"@aomi-labs/cli": patch
---

Agent wallets Aomi can no longer sign with come back with `retired: true`.
They are left out of every wallet choice, and Settings lists them collapsed
under Retired, marked when funds are left on them. `isLiveAgentWallet` says
whether a wallet can be used, and a balance network carries `partial` and
`unlisted` when its assets are not the whole picture.
