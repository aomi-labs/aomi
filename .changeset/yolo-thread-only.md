---
"@aomi-labs/cli": patch
"@aomi-labs/client": minor
---

A Pipeline request can no longer ask for Yolo. `transactionSafetyMode` on build,
stage, run, simulate and commit requests is now `TransactionSafetyRequestMode`
(`strict` or `balanced`). Yolo is set only on a thread, by its owner. `aomi guard
yolo` asks before turning Yolo on; pass `--yes` in a script.
