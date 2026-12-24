#!/usr/bin/env bash
# Run against a local Build dev server and a sibling product-mono checkout.
# BUILD_URL=http://127.0.0.1:3000 bash apps/build-runner/test-create.sh IMAGE
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
backend=${PRODUCT_MONO:-"$root/../product-mono"}
case "${BUILD_URL:?Set BUILD_URL to the local Build frontend}" in
  http://127.0.0.1:*|http://localhost:*) ;;
  *) echo "Use a local Build server" >&2; exit 1 ;;
esac
export AOMI_DRAFT_TEST_DIR=$(mktemp -d)
export BUILD_COMPILE_SECRET=$(openssl rand -hex 32)
export PORT=${COMPILE_TEST_PORT:-18691}
export BUILD_COMPILE_URL=http://127.0.0.1:$PORT/api/_internal/build/compile
cd "$root"
bun apps/build-runner/compile-docker.mjs "${1:?Pass an offline runner image}" --serve &
server=$!
cleanup() { kill "$server" 2>/dev/null || true; rm -rf "$AOMI_DRAFT_TEST_DIR"; }
trap cleanup EXIT
cd "$backend"
aomi-dev cargo --env AOMI_DRAFT_TEST_DIR="$AOMI_DRAFT_TEST_DIR" \
  --env BUILD_COMPILE_SECRET="$BUILD_COMPILE_SECRET" --env BUILD_COMPILE_URL="$BUILD_COMPILE_URL" \
  --env PROVIDERS_TOML="$PWD/aomi/bin/commit-service/tests/fixtures/providers.toml" \
  test -p backend --lib -- builder_draft_round_trip --ignored
test -s "$AOMI_DRAFT_TEST_DIR/checked.tar"
unset BUILD_COMPILE_SECRET BUILD_COMPILE_URL PORT
cd "$root"
pnpm exec playwright test --project=build-versioning -g 'recovers a checked draft' --timeout=90000
cmp "$AOMI_DRAFT_TEST_DIR/checked.tar" "$AOMI_DRAFT_TEST_DIR/uploaded.tar"
cd "$backend"
aomi-dev cargo --env AOMI_DRAFT_TEST_DIR="$AOMI_DRAFT_TEST_DIR" \
  test -p manager --lib -- checked_draft_publishes_once_without_promotion --ignored
