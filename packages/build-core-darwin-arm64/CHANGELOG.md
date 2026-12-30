# @aomi-labs/build-core-darwin-arm64

## 3.1.0

- `aomi-build-core` 8.1.0: `record` writes a test case from one live call, `doctor` warns about missing icons, names and tokens and about rules that check nothing, `same_as` gives a contract another's rules, and `gen` names the functions it makes no call types for.

## 2.1.0

- `aomi-build-core` 8.1.0 built from aomi-sdk a04cc2d: `check --tokens <aomi/tokens folder or bundle>` and `test --tokens` hold `[onchain]` token entries against that registry (`test` without it now refuses a package that has token entries, as `check` does). A Rust package folder without its component (`--wasm` or `package.wasm`) is refused (`component_missing`) by `check`, `pack` and `test`, and an explicit `--tokens` registry that owns no token deployments is refused. Repacking 1.0 packages preserves their descriptor titles, and packing refuses files that resolve outside the package root.

## 2.0.2

- `aomi-build-core` built from aomi-sdk 8b4abbd: reads package versions and `[package] engine` (2.0.1 refused them with `missing field 'world'`).

## 2.0.1

### Major Changes

- First release: the `aomi-build-core` binary that `aomi build` runs on darwin-arm64. `@aomi-labs/cli` installs it as an optional dependency.
