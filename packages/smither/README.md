# @aomi-labs/smither

Smither generates Rust packages from OpenAPI specs, curates tools and runs the SDK 8 package checks. Preview the plan with `aomi-smither --package <name> --sdk-root <checkout> --dry-run`.

Each SDK checkout has a separate Cargo workspace at `smither-project/`. Generated sources and existing specs live at `smither-project/packages/<name>/`. To reuse a package from an earlier checkout, move its package folder there before running `--existing`. For a shared client, move its `crates/clients/<name>/` folder into the same project.

For discovery or a spec URL, Smither runs `aomi-openapi new <name> --all`. When that exits with 3 (no searched source has a spec), the codegen step records `skipped` and the curate agent writes the package from the API's docs; validation still has to pass. This applies only to the default pipeline: a failed `--openapi-url`, a lookup error, `--shared`, `--builder none` or a custom phase list still fails. For an existing spec, it runs `gen-client` and `gen-tool --all`. The generator emits `world = 1`. The default package-local crate declares SDK 8 dependencies by version so its source archive can be built outside the runner.

Validation builds the current Rust sources for `wasm32-wasip2` and passes that component to `aomi-build-core check` and `aomi-build-core test`. The latter runs any cases in `fixtures/`. Text-only packages go directly to build-core. A successful run returns the source tree and a crate archive.

For unattended generation from a public spec, run with `--builder none` and `--openapi-url <url>`. The runner image executes the same workflow with `aomi-smither run-plan --plan <file>`. Publishing and promotion are separate commands, `aomi build publish` and `aomi build promote`.
