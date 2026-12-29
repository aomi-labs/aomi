---
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
---

Typed data whose EIP-712 domain names a chain the wallet has no network for, such as a Hyperliquid order, is signed without a network switch. `EvmWallet` takes an optional `supportsChain`; without it every typed-data signature still switches first. A wallet that refuses the domain reports its own error, and the request can be tried again.
