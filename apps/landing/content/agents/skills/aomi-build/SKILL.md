---
name: aomi-build
description: Build an Aomi package from API documentation, a spec, or a product requirement.
---

# Aomi Build

A package is a `wasm32-wasip2` WebAssembly component built with `aomi-sdk` 8,
or a text-only folder of skills and `[onchain]` contract facts. Its `aomi.toml`
declares identity, secret slots, network hosts, capabilities and limits. Tools
implement `aomi_sdk::Tool` with typed `Args`, return `Outcome::data`,
`Outcome::stage` or `Outcome::sign`, and are exported with
`aomi_sdk::package!(ToolName)`.

Install the CLI with `npm install -g @aomi-labs/cli@2.0.1` (or `@next`) and
start with `aomi build init <dir> --publisher <slug>`. Sources live under
`packages/<name>/`. aomi-sdk 8 is not on crates.io, so pin it by git revision,
as aomi-labs/packages does:

```toml
[dependencies]
aomi-sdk = { git = "https://github.com/aomi-labs/aomi-sdk", rev = "6bbd16f855dca1c257696fed220833951246138d" }

[dev-dependencies]
aomi-sdk = { git = "https://github.com/aomi-labs/aomi-sdk", rev = "6bbd16f855dca1c257696fed220833951246138d", features = ["testing"] }
```

For an OpenAPI source, `aomi-openapi` is a separate tool that the npm package
does not install:
`cargo install --locked --git https://github.com/aomi-labs/aomi-sdk --rev 6bbd16f855dca1c257696fed220833951246138d aomi-openapi`.
Before `aomi-openapi new <name>`, declare the pin above in the root
`Cargo.toml` under `[workspace.dependencies]` so the generated package uses
`{ workspace = true }`.

Validate with fixtures, not live upstreams: each `fixtures/<case>.json` holds
the tool call, the recorded HTTP exchanges and chain reads, and the expected
outcome. `aomi build doctor` runs publish's checks, `aomi build test` builds the
component and runs its fixtures in the sandbox, and
`aomi_sdk::testing::run_fixtures!("fixtures")` runs the same cases under
`cargo test` (it needs the `testing` feature in `[dev-dependencies]`, as above).

Publish with `aomi build publish --promote` and a builder key from aomi.build.
Releases are immutable and numbered; rolling back means promoting an older
number. A new package is unlisted until Aomi approves its capability envelope;
share it before then with `aomi build codes create <package>`. A package never
chooses wallets, signs, or bypasses host policy.

For the full loop, use the `package-builder` skill in aomi-sdk:
https://github.com/aomi-labs/aomi-sdk/tree/main/.agents/skills/package-builder
