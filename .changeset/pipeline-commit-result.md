---
"@aomi-labs/client": patch
---

The Pipeline client matches Build v4. A Build carries `family` and
`version: 4`. Its origin is `{ agent, thread, packages? }`, and its actions
are the thread's staged records (`EvmStagedAction`, `SvmStagedAction`).
EVM and Solana commits return one `PipelineCommitResult`
(`family`, `status`, `digest`, `result`, `thread_id`, `commits`).
`commits()` follows the views in `commits` and fails closed on an empty
list, a foreign thread or the other family.
