---
"@aomi-labs/client": major
---

The Pipeline client matches the Build v4 wire. This is breaking.

- A Build is `version: 4` and carries `family`.
- `origin` is `{ agent, thread, packages? }`. `origin.operations` is gone.
- Actions are the thread's staged records (`EvmStagedAction`,
  `SvmStagedAction`). A Solana action no longer has `lane`, `id`,
  `instruction` or `transaction`. Read `pending_ix_id` or `pending_tx_id`.
- EVM and Solana commits return one `PipelineCommitResult`:
  `family`, `status`, `digest`, `result`, `thread_id`, `commits`.
  `requests`, `actions`, `preparation_status`, `provider_invoked` and
  `next_required_action` are gone. Follow `commits` with `commits()`.

`commits()` fails closed on an empty list, a duplicate commit, a foreign
thread, the other family or a batch member outside its slot.
