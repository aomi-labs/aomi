# Golden image for /build sandbox runners (ship plan Phase 3).
#
# One sandbox per build run boots from this image and executes
#   bun packages/smither/dist/cli.js run-plan --plan-b64 … --run-id …
# writing run state to SQLite (Container) or shared Postgres (Vercel Sandbox).
#
# Everything slow is baked here so runs start in seconds: Rust toolchain,
# Bun + Node, the claude CLI, a pinned aomi-sdk checkout with prebuilt
# aomi-openapi and aomi-build-core release binaries and warm cargo caches, and the built
# @aomi-labs/smither package with its node_modules.
#
# Build (see README.md for the VCR push flow):
#   docker build -t build-runner \
#     --build-arg AOMI_SDK_REF=<host pin, product-mono aomi/Cargo.toml> \
#     --build-arg AOMI_REF=<aomi repo sha> \
#     --secret id=gh_token,env=GH_TOKEN \
#     infra/build-runner
#
# Runtime env injected per sandbox by the BFF (never baked):
#   SMITHER_DATABASE_URL, AOMI_BUILDER_API_KEY, AOMI_ALLOW_STALE_SDK=1

# Sandbox custom images are plain OCI images (linux/amd64) — no base-OS
# requirement, so use Debian slim for smaller layers and apt tooling.
FROM debian:bookworm-slim AS build-runner-runtime

# Match the Rust version required by the pinned SDK workspace.
ARG RUST_VERSION=1.98.0
ARG NODE_VERSION=24
ARG BUN_VERSION=1.3.5

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      util-linux git build-essential libssl-dev pkg-config \
      curl ca-certificates tar gzip unzip \
    && rm -rf /var/lib/apt/lists/*

# Node (claude CLI host) + Bun (run-plan runtime). Official tarball, not
# nodesource — their setup script stopped shipping npm with nodejs, which
# broke this layer on a cache-evicted rebuild.
RUN NODE_TAR=$(curl -fsSL "https://nodejs.org/dist/latest-v${NODE_VERSION}.x/" \
        | grep -o "node-v${NODE_VERSION}[0-9.]*-linux-x64.tar.xz" | head -1) \
    && curl -fsSL "https://nodejs.org/dist/latest-v${NODE_VERSION}.x/${NODE_TAR}" \
        | tar -xJ -C /usr/local --strip-components=1 \
    && node --version && npm --version \
    && npm install -g pnpm@10.28.0 @anthropic-ai/claude-code @openai/codex \
    && curl -fsSL https://bun.sh/install | BUN_INSTALL=/usr/local bash -s "bun-v${BUN_VERSION}"

# Rust toolchain for the WASI component build and package curation.
ENV CARGO_HOME=/opt/cargo RUSTUP_HOME=/opt/rustup
RUN curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs \
      | sh -s -- -y --default-toolchain "${RUST_VERSION}" --profile minimal \
           --component rustfmt --component clippy --target wasm32-wasip2
ENV PATH="/opt/cargo/bin:${PATH}"

WORKDIR /workspace

# Pinned aomi-sdk checkout with prebuilt release binaries + warm caches.
# The gh_token secret is only needed while the repos are private.
# VCR rejects compressed layers over 500 MB, so the full target dir can't
# ship: keep both executables under target/release plus the crate download
# cache, and drop the rest
# of the build artifacts inside this same RUN so the layer stays small.
# The offline draft smoke test below warms only the WASI package dependencies.
# No default: the caller passes the host's aomi-sdk pin (product-mono
# ci/images.py runner-sdk), so this file never holds a copy that drifts.
ARG AOMI_SDK_REF
ENV AOMI_RUNNER_SDK_REVISION=${AOMI_SDK_REF}
RUN --mount=type=secret,id=gh_token \
    : "${AOMI_SDK_REF:?pass --build-arg AOMI_SDK_REF, the aomi-sdk rev in product-mono aomi/Cargo.toml}"; \
    GH_TOKEN=$(cat /run/secrets/gh_token 2>/dev/null || true); \
    git clone "https://${GH_TOKEN:+${GH_TOKEN}@}github.com/aomi-labs/aomi-sdk.git" aomi-sdk \
    && git -C aomi-sdk remote set-url origin https://github.com/aomi-labs/aomi-sdk.git \
    && git -C aomi-sdk checkout --detach "${AOMI_SDK_REF}" \
    && test "$(git -C aomi-sdk rev-parse HEAD)" = "${AOMI_SDK_REF}" \
    && cargo fetch --locked --target wasm32-wasip2 --manifest-path aomi-sdk/Cargo.toml \
    && cargo build --locked --release --jobs 6 --manifest-path aomi-sdk/Cargo.toml \
         -p aomi-openapi -p aomi-build-core \
    && mkdir -p /tmp/bin-keep \
    && cp aomi-sdk/target/release/aomi-openapi aomi-sdk/target/release/aomi-build-core /tmp/bin-keep/ \
    && rm -rf aomi-sdk/target /opt/cargo/registry/src /opt/cargo/git \
    && mkdir -p aomi-sdk/target/release \
    && mv /tmp/bin-keep/* aomi-sdk/target/release/ \
    && rmdir /tmp/bin-keep

# The aomi repo for @aomi-labs/smither (run-plan lives in its dist).
# Same 500 MB layer cap as the cargo step: a root `pnpm install` drags in
# node_modules for the entire monorepo (~1 GB layer). Install only the
# smither subtree, then drop the pnpm store, git history, and caches
# inside this RUN so only what run-plan needs ships.
ARG AOMI_REF=main
RUN --mount=type=secret,id=gh_token \
    GH_TOKEN=$(cat /run/secrets/gh_token 2>/dev/null || true); \
    git clone "https://${GH_TOKEN:+${GH_TOKEN}@}github.com/aomi-labs/aomi.git" aomi \
    && git -C aomi checkout "${AOMI_REF}" \
    && cd aomi \
    && pnpm install --frozen-lockfile --filter "@aomi-labs/smither..." \
    && pnpm --filter "@aomi-labs/smither..." build \
    && CI=true pnpm install --frozen-lockfile --filter "@aomi-labs/smither..." --prod \
    # Explicit store path — `$(pnpm store path)` expanded empty here and the
    # 1.5 GB store silently shipped in the layer. Also drop the run state
    # that's (erroneously) committed to the repo.
    && rm -rf /root/.local/share/pnpm /root/.cache /root/.npm .git \
         packages/smither/.smithers

# Sanity: the bundle loads under Bun (top-level help exits 0), actually
# ships the run-plan subcommand (grep the bundle — `run-plan --help` is NOT
# a valid probe: on refs with the subcommand it exits 1 wanting --plan, on
# refs without it the unknown-subcommand fallthrough exits 0), and the
# binaries exist.
RUN claude --version && codex --version && cargo clippy --version && cargo fmt --version
RUN bun /workspace/aomi/packages/smither/dist/cli.js --help >/dev/null \
    && grep -q "run-plan" /workspace/aomi/packages/smither/dist/cli.js \
    && /workspace/aomi-sdk/target/release/aomi-openapi --version \
    && /workspace/aomi-sdk/target/release/aomi-build-core --version

# Live-files sidecar: serves packages/<name> on the exposed sandbox port so the
# BFF can show Files/file contents mid-run (dispatch launches it detached).
COPY sidecar.ts /workspace/sidecar.ts
COPY compile.ts /workspace/compile.ts
COPY compile.test.ts /workspace/compile.test.ts
ENV AOMI_SDK_ROOT=/workspace/aomi-sdk
# Build a real draft with the pinned engine. Reuse only these trusted image
# artifacts, copied into a fresh target per Rust request.
RUN --network=none AOMI_BAKE_TARGET=/opt/aomi-target bun test /workspace/compile.test.ts \
    && test -d /opt/aomi-target/wasm32-wasip2/release/deps \
    && cd /opt/aomi-target/wasm32-wasip2/release \
    && rm -rf quote_review.* deps/quote_review.* .fingerprint/quote-review-* \
    && chown 65534:65534 /opt/cargo /opt/cargo/.package-cache* /opt/cargo/.global-cache \
    && test "$(du -sm /opt/aomi-target | cut -f1)" -lt 500
ENV AOMI_TARGET_SEED=/opt/aomi-target
RUN --network=none AOMI_COMPILE_ONLY=1 bun test /workspace/compile.test.ts
COPY container.ts /workspace/container.ts

WORKDIR /workspace/aomi/packages/smither
