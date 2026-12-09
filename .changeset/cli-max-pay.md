---
"@aomi-labs/cli": minor
"@aomi-labs/client": minor
---

`--max-pay <usdc>` caps each x402 payment a local key makes, EVM or Solana
USDC (default 1 USDC). A Build priced above it is refused before anything is
signed, and the error names the price and the `--max-pay` that would pay it.
`new Aomi({ signer, paymentTerms })` passes the same terms to the signer's
payment client.
