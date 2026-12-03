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

Install the CLI with `npm install -g @aomi-labs/cli@2.0.1` (or `@next`). Start
with `aomi build init <dir> --publisher <slug>`, or `aomi-openapi new <name>`
for an OpenAPI source. Sources live under `packages/<name>/`. aomi-sdk 8 is not
on crates.io: pin it by git revision, as aomi-labs/packages does.

Validate with fixtures, not live upstreams: each `fixtures/<case>.json` holds
the tool call, the recorded HTTP exchanges and chain reads, and the expected
outcome. `aomi build doctor` runs publish's checks, `aomi build test` builds the
component and runs its fixtures in the sandbox, and
`aomi_sdk::testing::run_fixtures!("fixtures")` runs the same cases under
`cargo test`.

Publish with `aomi build publish --promote` and a builder key from aomi.build.
Releases are immutable and numbered; rolling back means promoting an older
number. A new package is unlisted until Aomi approves its capability envelope;
share it before then with `aomi build codes create <package>`. A package never
chooses wallets, signs, or bypasses host policy.

For the full loop, use the `package-builder` skill in aomi-sdk:
https://github.com/aomi-labs/aomi-sdk/tree/main/.agents/skills/package-builder
