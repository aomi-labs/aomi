# @aomi-labs/build-core-darwin-arm64

## 2.1.0

- `aomi-build-core` built from aomi-sdk 597f55c (Display 1.1): `check --tokens <aomi/tokens folder or bundle>` and `test --tokens` hold `[onchain]` token entries against that registry (`test` without it now refuses a package that has token entries, as `check` does), and `check` replies with `untitled` and a one-line `coverage` (`all titled` / `no title: …`).

## 2.0.2

- `aomi-build-core` built from aomi-sdk 8b4abbd: reads package versions and `[package] engine` (2.0.1 refused them with `missing field 'world'`).

## 2.0.1

### Major Changes

- First release: the `aomi-build-core` binary that `aomi build` runs on darwin-arm64. `@aomi-labs/cli` installs it as an optional dependency.
