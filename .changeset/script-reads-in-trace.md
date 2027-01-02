---
"@aomi-labs/client": patch
---

The trace treats `evm.read` and `evm.account` as reads, so a failed one is not
shown as a failed action. The generated API types drop the removed `account` and
`encode-call` operations.
