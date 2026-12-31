---
"@aomi-labs/widget": patch
---

Typed data signed by a Privy embedded wallet now always carries its EIP-712 domain type in the standard order. Before, a payload whose domain keys were in another order, such as a Hyperliquid order, was signed over a different digest from the one that gets verified.
