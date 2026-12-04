---
title: CLI
owner: sdk
status: authoritative
area: client-runtime
review_after_days: 30
sources_of_truth:
  - packages/cli/package.json
  - packages/cli/src/app.ts
  - packages/cli/src/context.ts
  - packages/cli/src/tui/chat.ts
  - packages/cli/src/commands/release.ts
---

# CLI

The `aomi` terminal client is published from `@aomi-labs/cli`. It is a thin
client of `new Aomi()` from `@aomi-labs/client`: no transport, auth or signer
code of its own.

## Entrypoint

- `packages/cli/package.json` exposes the `aomi` bin as `./dist/bin.js`.
- `packages/cli/src/app.ts` is the Stricli route table. Root `--help` prints
  it in groups with aliases; flags are scoped to the commands that use them
  and internal ones show only under `--help-all`. Retired commands (`session`,
  `wallet`, `app`, `byok`, top-level `publish` and the like) are usage errors
  with no aliases.
- `aomi` with no command, or root flags such as `-p`, runs `chat`.

## Sign-in

- `aomi login`: one OAuth device grant for the `/v1` resource, stored in
  `~/.aomi/grants.json` by `fileGrants()`. The SDK registers a public device
  client on first sign-in. Wallet and provider choice is on the web page.
- `--private-key` / `AOMI_PRIVATE_KEY`: the SDK's `wallet()` strategy (SIWE)
  and the EVM signer (`viemSigner`).
- Otherwise a guest, whose bearer is kept in `~/.aomi/cli.json`.

## Packages

- `aomi library` (`src/commands/packages.ts`) drives `aomi.account.packages`
  on `/v1/account/packages` after device sign-in and `/api/account/packages` for first-party sessions. `list [--thread <id>]` prints each package as
  `publisher/name`, on or off with the reason, verification, supported chains and missing
  slots. A package is named by `publisher/name` or its numeric id.
- Family wildcards display as “All EVM chains” or “All Solana chains”. A named chain filter includes packages that support its whole family. JSON retains the chain strings supplied by the host.
- `on <id>` enables verified packages immediately. For an unverified release it
  prints the live capabilities and asks, or takes `--yes`, before turning it on.
  `show` includes the running release. `off <id>` on an agent-listed package prints the reason and exits 1
  without calling the backend. `reset <id>` clears the choice.
- `connect <id> <slot>` reads the value from stdin or a hidden prompt, never
  an argument, and never prints it; `disconnect <id> <slot>` clears it.
- `library activate` reads an activation code from stdin or a hidden prompt. `library list --agent` and `library show --agent` read the pipeline package directory. `--instructions` prints the package’s skill files.
- Device sign-in asks for `account:packages:read` and `account:packages:write`.

## Releases

`aomi build list <name>` and `unlist <name>` change the public Library listing.
`build publish --list` lists each successfully published package. Listing and
verification are independent.

- Every author command is under `aomi build` (`src/commands/build.ts`,
  `release.ts`). Anything about a package or agent runs in `aomi-build-core`
  (`AOMI_BUILD_CORE`, or the platform's optional dependency, published for
  linux-x64 and darwin-arm64 only; another platform gets a clear refusal):
  `init`,
  `new package|agent`, `onchain add` (the CLI fetches a registry lookup
  through the pipeline's `evm_get_contract`/`svm_get_program`), `tool add`,
  `gen`, `doctor`, and `manifest`, which lists the root's packages and agents.
- Registry lookups accept an EVM chain word or numeric id for an EVM address and optional `--chain solana` for a Solana program id. The Solana cluster is selected separately.
- Before a local package build, the CLI generates the descriptor and TypeScript bindings from the manifest’s onchain entries, including on a fresh checkout.
- PR CI and both native npm platform builds compile the same pinned public
  `aomi-labs/aomi-sdk` commit with its tracked `Cargo.lock` and `--locked`.
- `aomi build test`, `pack` and `publish` build each package folder with
  `cargo build --release --target wasm32-wasip2` unless it is text-only
  (`--no-build`; `--wasm <name>=<path>` names the component), then pack and
  check it with the core. `test` runs `fixtures/<stem>.json` in the sandbox. Repeat
  `--case <stem>` to select cases. `--json` prints the core’s object for each
  package, including case results on exit 1. `publish` uploads the bundle, then posts each
  agent's root text and voice file. `--package` and `--agent` select;
  `--promote` promotes each new release with the live number the upload
  answered.
- `[onchain]` token entries (in `aomi.toml` or a file it includes) are checked against the `aomi/tokens` registry by `check`, `test`, `pack` and `publish`: `--tokens <folder or bundle>`, else the bundle (a tar) at `<build>/api/build/tokens`, fetched once per run with the builder key (`AOMI_BUILDER_KEY` or `--key-file`; never across a redirect) when the core first refuses for want of it, saved to a temp file for the run and removed after. Anything but `application/x-tar` is refused; a `404 no_token_registry` says no verified release is live; a 401 asks for the key. Offline, pass `--tokens`. The CLI never parses a manifest to decide. `check`, `pack` and `publish` print the core's `Titles  <coverage>` line from its `check` (`--json`: `coverage`); `test` prints none, as the pinned core's fixture report (597f55c) has no coverage; a failed registry fetch is a `check` phase failure in `publish`, before any upload.
- `aomi build check [folder-or-bundle]` shows the package version, build-core and SDK versions, and engine requirement. With a version-aware build-core, `init` and `new package` scaffold version `0.1.0` and engine `^1.0`.
- Publish qualifies package and agent names with the root manifest’s `[project] publisher`, including promotion and listing after upload. Standalone `releases`, `promote`, and `rollback` use the current directory’s project publisher for bare names. Explicit `publisher/name` arguments pass through, and a bare name without a project publisher uses the builder key’s publisher.
- `build publish`, `releases`, and `test` display package provenance. JSON preserves the recorded bundle format, revision, SDK and interface list when supplied. A release from before versioning is identified by its backfilled version and “published before versioning”.
- `aomi build promote <name> <release-or-version>` reads the release list first and sends its live number as `expected_live`. Add `--keep-live` to make that version available to matching agents while keeping the current live pointer. The explicit `promote package <name> <target>` and `promote agent <name> <number>` forms also work.
- `build secret set|clear|list` manages builder secret slots. `build whoami` reports the publisher, key capabilities, packages and agents, with each package's live version when the host supplies it.
- They call the Build edge's `/api/build/{packages,agents}/*` (default
  `https://aomi.build`, `AOMI_BUILD_URL`) through `ManagerClient` from
  `@aomi-labs/internal` with a builder API key from `AOMI_BUILDER_KEY` or
  `--key-file`. A refusal prints `code: message` and exits 1.
- `.github/workflows/publish-packages.yml` is the reusable workflow a builder
  repository calls to run `aomi build publish --promote` on its runner. It
  runs an exact CLI version (`cli-version`) and the caller's
  `rust-toolchain.toml`, or the pinned `rust-toolchain` input without one.
  The caller names the GitHub environment holding `AOMI_BUILDER_KEY`
  (`environment`), the Build to publish to (`build-url`, default `https://aomi.build`; staging uses
  `https://staging.aomi.build`). The workflow also accepts the legacy
  `https://build.aomi.dev` and `https://build-staging.aomi.dev` for one release.
  The caller may pass `AOMI_GIT_READ_TOKEN`, held only by a `cargo fetch` step; the
  builds after it run offline.

## Output

- One-shot: the reply on stdout, the trace on stderr (one line per step: the
  host's `display` title and chip labels, a status glyph; a step without
  display shows its tool name and `·`, or `✗` when its result is an error),
  `--json` NDJSON (`step` lines carry `tool`, `status`
  success/waiting/failed/unknown, `icon`, `title`, `chips`).
- Exit codes: 0 ok, 1 error, 2 usage, 3 approval, signature or sign-in needed.
- The chat screen is pi-tui (`src/tui/chat.ts`): turns, folded steps, a
  commit box (a approve or s sign with the local key, r, o, d), slash
  commands and a status bar. Esc interrupts. `s` signs as `aomi tx sign`
  does (`signable` and `follow` in `src/commands/tx.ts`), so the chat never
  has to be left to sign.

## Related Topics

- [client-runtime/facts/transport-client.md](../../client-runtime/facts/transport-client.md)
- [development/facts/workspace.md](../../development/facts/workspace.md)

Build's package-generation runner uses the same SDK 8 validators. Smither
generates the client and tools with `aomi-openapi`, builds the package for
`wasm32-wasip2`, and passes the compiled component to `aomi-build-core check`
and `test`. The runner image builds both executables from one locked SDK revision.
