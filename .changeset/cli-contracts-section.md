---
"@aomi-labs/cli": major
"@aomi-labs/build-core-linux-x64": major
"@aomi-labs/build-core-darwin-arm64": major
---

Breaking: `aomi build onchain add` is `aomi build contracts add`, with the same
arguments and no alias. The `aomi.toml` section `[onchain.<label>]` is
`[contracts.<label>]`. `aomi build gen` writes `generated/contracts.ts`
(`export const contracts`) and refuses a package without the section with
`contracts_missing`. `aomi-build-core` is built from aomi-sdk 6cc668c
(aomi-labs/aomi-sdk#157), which refuses an `aomi.toml` that still has `[onchain]`.
