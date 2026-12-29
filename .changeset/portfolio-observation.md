---
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
---

Portfolio names stale, partial and unsupported wallets in Balance details,
dates balances by the oldest successful read, and keeps raw reader errors out of
coverage messages. Network lists leave out testnets. A perpetual position's sheet adds a read-only What if price
scenario. `PortfolioPerp` names its `market`, `side` and `size`, and its dollar
amounts can be null.

Chat sessions keep one ordered event ledger across Start, history, poll, stream
and Stop pages: a gap reads again from the last contiguous cursor, and a changed
`stream_epoch` replays from the beginning without resubmitting anything.

A typed-data signature keeps a string or hex chain id in its EIP-712 domain and
refuses a domain chain that differs from the prepared signing chain. A failed
linked wallet selection returns to the picker for a retry.
