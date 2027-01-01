# Build runner image

When Smithers exits unsuccessfully, the Cloudflare runner reports its last
recorded step and distinguishes signal termination from a regular exit. The
status response uses fixed labels and excludes child-process output.
The runner registers its model egress handler through the Container library's
`outboundByHost` setter so the proxy routes requests back to the owning run.
The proxy uses Workers' manual redirect mode and returns an error on provider
redirects without following them or returning their destination. Runner retry
reports name the failed supervisor step. Completed crate archives are read
with a size limit and saved to R2 as bytes.

Build starts one Cloudflare Container per run. Its supervisor invokes Smither's
`run-plan`, reads the local SQLite result, and returns the crate archive to
the runner Worker.

The image builds `aomi-openapi` and `aomi-build-core` with the SDK's locked
dependencies at one full Git SHA. Product-mono passes its SDK pin through the required `AOMI_SDK_REF` build argument. Runs use the prebuilt tools.
A package is generated under `/workspace/aomi-sdk/smither-project/packages/`
and its release component is checked and fixture-tested before download.

## Offline browser compilation

The compile-only container sends draft JSON to `aomi-build-core build --draft - --offline --out <file>`. Build Core owns validation, scaffolding, compilation and fixture checks. The adapter returns the tested archive with its SHA-256 and fixture count. The image build runs skill and Rust fixture tests without network access, seeding a Cargo target directory. Each Rust request gets a private copy and deletes it after use. Compile-only containers accept a single compile request. The compiler runs without the supervisor’s user ID or run credentials. The image build repeats the tests under that user with networking disabled.

## Image builds

Base tooling layers are cached independently of the source refs. A cold build
resolves base tooling again; warm builds reuse those layers until their inputs
change or the builder evicts them. The SDK and Smither builds still use the
explicit refs supplied by the caller.

The Smither layer changes with every aomi commit, so each release uploads it.
It holds only the packages `run-plan` can reach: the image builds Smither,
deletes `node_modules`, and installs production dependencies again. The build
fails when that checkout reaches 1,000 MB uncompressed.

`AOMI_SDK_REF` has no default. It is the host's aomi-sdk pin in product-mono
`aomi/Cargo.toml`, so the runner never builds a package the host cannot judge.
product-mono CI reads it from there (`ci/images.py runner-sdk`) and labels the
image `build.aomi.runner-sdk`. Release / Staging in aomi-labs/release rebuilds
the runner when that label is not the deployed SHA's pin, so a pin bump in
product-mono reaches the runner with no edit here. Runs execute with
`AOMI_ALLOW_STALE_SDK=1` and never `git fetch`.
