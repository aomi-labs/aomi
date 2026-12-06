---
"@aomi-labs/client": patch
---

Pay x402 `exact` challenges on Solana from the person's own wallet.
`withSvmPayment(client, wallet, terms)` registers a `solana:*` scheme on an
x402 client (or a new one). It builds the scheme's v0 transaction with the
facilitator as fee payer, has the wallet sign it, and refuses a challenge
on another cluster, another USDC mint or a higher amount than `terms`.
`svmPayment`, `svmPaymentTransaction`, `rpcBlockhash`, `SOLANA_MAINNET` and
`SOLANA_DEVNET` are exported with it.
