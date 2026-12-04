# @aomi-labs/build-core-darwin-arm64

## 2.1.0

- `aomi-build-core` built from aomi-sdk db83a53 (Display 1.1): `check --tokens <aomi/tokens folder or bundle>` and `test --tokens` hold `[onchain]` token entries against that registry (`test` without it now refuses a package that has token entries, as `check` does), and `check` replies with `untitled` and a one-line `coverage` (`all titled` / `no title: …`), counting every compiled tool. A Rust package folder without its component (`--wasm` or `package.wasm`) is refused (`component_missing`) by `check`, `pack` and `test`, and an explicit `--tokens` registry that owns no token deployments is refused.

## 2.0.2

- `aomi-build-core` built from aomi-sdk 8b4abbd: reads package versions and `[package] engine` (2.0.1 refused them with `missing field 'world'`).

## 2.0.1

### Major Changes

- First release: the `aomi-build-core` binary that `aomi build` runs on darwin-arm64. `@aomi-labs/cli` installs it as an optional dependency.
