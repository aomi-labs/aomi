---
"@aomi-labs/client": patch
---

`withSvmPayment(client, wallet, terms)` from `@aomi-labs/client/solana` pays
x402 `exact` challenges on Solana from the person's own wallet, and refuses
a challenge on another cluster, another USDC mint or above `terms.amount`.
