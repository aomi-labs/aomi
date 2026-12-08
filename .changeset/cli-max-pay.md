---
"@aomi-labs/cli": minor
"@aomi-labs/client": minor
---

`--max-pay <usdc>` caps each x402 payment a local key makes, EVM or Solana
USDC (default 1 USDC). A larger challenge is refused before anything is
signed. `new Aomi({ signer, paymentTerms })` passes the same terms to the
signer's payment client.
