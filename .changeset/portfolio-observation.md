---
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
---

Portfolio shows stale, partial and unsupported wallets beside the known total,
dates balances by the oldest successful read, and keeps raw reader errors out of
coverage messages. A perpetual position's sheet adds a read-only What if price
scenario.

Chat sessions keep one ordered event ledger across Start, history, poll, stream
and Stop pages: a gap reads again from the last contiguous cursor, and a changed
`stream_epoch` replays from the beginning without resubmitting anything.
