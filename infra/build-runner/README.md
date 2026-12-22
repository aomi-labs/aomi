# /build sandbox runner image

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
the runner Worker. The optional Vercel Sandbox uses shared Postgres for run state.

The image builds `aomi-openapi` and `aomi-build-core` with the SDK's locked
dependencies at one full Git SHA. Product-mono passes its SDK pin through the required `AOMI_SDK_REF` build argument. Both sandbox paths use the prebuilt tools.
A package is generated under `/workspace/aomi-sdk/smither-project/packages/`
and its release component is checked and fixture-tested before download.

## Offline browser compilation

The compile-only container sends draft JSON to `aomi-build-core build --draft - --offline --out <file>`. Build Core owns validation, scaffolding, compilation and fixture checks. The adapter returns the tested archive with its SHA-256 and fixture count. The image build runs skill and Rust fixture tests without network access, seeding a Cargo target directory. Each Rust request gets a private copy and deletes it after use. Compile-only containers accept a single compile request. The compiler runs without the supervisor’s user ID or run credentials. The image build repeats the tests under that user with networking disabled.

## Build & push to Vercel Container Registry

Sandbox only boots images with a `linux/amd64` manifest (anything else shows
as `Unoptimized` in VCR and is rejected), so always build via buildx with an
explicit platform — a plain `docker build` on an Apple Silicon Mac produces
arm64. Vercel recommends zstd compression for VCR pushes.

```bash
# from the repo root (see vercel.com/docs/container-registry for login)
docker buildx build \
  --platform linux/amd64 \
  --build-arg AOMI_SDK_REF=<aomi-sdk rev in product-mono aomi/Cargo.toml> \
  --build-arg AOMI_REF=<aomi sha with the smither package> \
  --secret id=gh_token,env=GH_TOKEN \
  --output "type=image,name=vcr.vercel.com/<team>/<project>/build-runner:v1,push=true,oci-mediatypes=true,compression=zstd,compression-level=3,force-compression=true" \
  infra/build-runner
```

After the push, wait for the repository to report `Ready` in VCR (it prepares
an optimized image first); `Sandbox.create()` returns `image_not_ready` until
then.

Base tooling layers are cached independently of the source refs. A cold build
resolves base tooling again; warm builds reuse those layers until their inputs
change or the builder evicts them. The SDK and Smither builds still use the
explicit refs supplied by the caller.

`AOMI_SDK_REF` has no default. It is the host's aomi-sdk pin in product-mono
`aomi/Cargo.toml`, so the runner never builds a package the host cannot judge.
product-mono CI reads it from there (`ci/images.py runner-sdk`) and labels the
image `build.aomi.runner-sdk`. Release / Staging in aomi-labs/release rebuilds
the runner when that label is not the deployed SHA's pin, so a pin bump in
product-mono reaches the runner with no edit here. Runs execute with
`AOMI_ALLOW_STALE_SDK=1` and never `git fetch`.

## Wiring the package (staging first)

| Env | Value |
| --- | --- |
| `AOMI_BUILD_RUNNER` | `vercel-sandbox` |
| `AOMI_RUNNER_IMAGE` | `build-runner:v1` (or fully-qualified VCR URL) |
| `SMITHER_DATABASE_URL` | shared Postgres for run state |
| `SMITHER_OPENROUTER_API_KEY` | OpenRouter key billed for curate/repair agents (default path — cheap Kimi via OpenRouter's Anthropic-compatible endpoint) |
| `SMITHER_OPENROUTER_MODEL` | optional, default `moonshotai/kimi-k2.7-code` |
| `SMITHER_ANTHROPIC_API_KEY` | Anthropic key — backup billing path, used only when the OpenRouter key is absent |
| `AOMI_SANDBOX_VCPUS` | optional, default 4 |
| `AOMI_SANDBOX_SDK_ROOT` | optional, default `/workspace/aomi-sdk` |
| `AOMI_SANDBOX_SMITHER_DIR` | optional, default `/workspace/aomi/packages/smither` |

Sandbox auth is ambient on Vercel (OIDC); local testing of the dispatch path
needs `vercel link` + `vercel env pull` for a dev OIDC token.

## Lifecycle notes

- Sandboxes are created at the 5-minute ceiling and extended lazily from the
  page's poll path. An abandoned run lets its sandbox lapse; re-creating the
  same package resumes the run (same run id) in a fresh sandbox from store state.
- Cancel = durable store write (the in-sandbox engine polls it); stopping the
  sandbox is best-effort cleanup.
- Known gaps until Phase 4: the Files panel and crate download read the
  server's local filesystem, so they're empty for sandbox runs (fix: read the
  tree via `sandbox.readFile`/store artifacts); per-user quotas and the
  `build_runs` registry (cross-instance sandbox extend/stop) need the
  registry-table decision.
