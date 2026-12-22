# @aomi-labs/smither

## 0.3.2

- Fit the intake conversation, run picker and approval controls on narrow screens. Honor reduced motion during composition and stop the stage pulse during review.

## 0.3.0

- Generate SDK 8 packages with `aomi-openapi` and validate their WASI components and fixture cases with the matching `aomi-build-core`.
- Generate under `smither-project/packages/<name>/` so downloaded package-local crates can depend on the released SDK by version.

## 0.2.0

### Minor Changes

- Fresh SQLite runs start in isolated containers and reuse the SDK binaries built into the runner image; the unattended CLI exits when execution settles.

## 0.1.2

### Patch Changes

- 5f19e65: Import `BackendClient` from the workspace package `@aomi-labs/internal` instead of `@aomi-labs/deploy`. The package is private, so tsup bundles it into the published library and CLI and it is a devDependency only; the published Smither surface is unchanged.
- Updated dependencies [665e1dc]
- Updated dependencies [cbf4bc6]
- Updated dependencies [bb9e018]
- Updated dependencies [80677a0]
- Updated dependencies [0f3089f]
- Updated dependencies [619659c]
- Updated dependencies [ea42447]
- Updated dependencies
  - @aomi-labs/deploy@1.0.0
