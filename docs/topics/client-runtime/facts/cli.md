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
  - packages/cli/src/commands/workflows.ts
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
- `pipeline run` prefers a saved REST grant for the target backend even when a local signing key is set. Wallet sessions can preview chat Builds but need REST OAuth for checkout.
- Otherwise a guest, whose bearer is kept in `~/.aomi/cli.json`.

## Packages

- `aomi library` (`src/commands/packages.ts`) drives `aomi.account.packages`
  on `/v1/account/packages` after device sign-in and `/api/account/packages` for first-party sessions. `list [--thread <id>]` prints each package as
  `publisher/name`, on or off with the reason, verification, supported chains and missing
  slots. A package is named by `publisher/name` or its numeric id.
- Portfolio rows use the same USD formatter as the widget, with a leading minus for negative net balances.
- Terminal asset suggestions and chat references use the same network labels as the widget, including separate Solana Devnet and Testnet labels.
- Family wildcards display as “All EVM chains” or “All Solana chains”. A named chain filter includes packages that support its whole family. JSON retains the chain strings supplied by the host.
- `on <id>` enables verified packages immediately. For an unverified release it
  prints the live capabilities and asks, or takes `--yes`, before turning it on.
  `show` includes the running release. `off <id>` on an agent-listed package prints the reason and exits 1
  without calling the backend. `reset <id>` clears the choice.
- `connect <id> <slot>` reads the value from stdin or a hidden prompt, never
  an argument, and never prints it; `disconnect <id> <slot>` clears it.
- `library activate` reads an activation code from stdin or a hidden prompt. `library list --agent` and `library show --agent` read the pipeline package directory. `--instructions` prints the package’s skill files.
- Device sign-in asks for `account:packages:read` and `account:packages:write`.

## Workflows and portfolio

- `aomi workflows` (`src/commands/workflows.ts`) drives `aomi.workflows` with
  the normal device sign-in. `pull` and `save` move a workflow between the
  account and a folder of its files plus `workflow.json`. `run` follows the
  run until it ends or needs the person, then prints the `aomi tx` command for
  each batch. Its exit code is 3 when it waits for a decision and 4 when
  Ctrl-C stopped following; the run itself goes on.
- `schedule` takes a time or a condition. With `--edit <schedule-id> --version <n>`
  it replaces the schedule at the version shown by `schedules --json`. The CLI sends
  the workflow's current version separately. Edits stay on the same workflow
  and default to its saved run and time zone. A schedule made here always asks
  before it signs. Automatic signing is turned on and resumed in the Portal only.
- `aomi portfolio` prints stored balances, positions and exchange balances;
  `--refresh` reads every chain again. The chat's `/portfolio` uses the same
  formatter on stored data.
- `aomi wallets create`, `rename` and `archive` manage agent wallets. Restoring
  one is Portal-only.

## Releases

`aomi build list <name>` and `unlist <name>` change the public Library listing.
`build publish --list` lists each successfully published package. Listing and
verification are independent.

- Every author command is under `aomi build` (`src/commands/build.ts`,
  `release.ts`). Anything about a package or agent runs in `aomi-build-core`
  (`AOMI_BUILD_CORE`, or the platform's optional dependency, published for
  linux-x64 and darwin-arm64 only; another platform gets a clear refusal):
  `init`,
  `new package|agent`, `contracts add` (the CLI fetches a registry lookup
  through the pipeline's `evm_get_contract`/`svm_get_program`), `tool add`,
  `gen`, `doctor`, and `manifest`, which lists the root's packages and agents.
- `aomi build guide` prints `packages/cli/skills/aomi-build/SKILL.md`, the one build guide for coding agents. `scripts/check-build-skill.mjs <agent command>` gives an agent only that guide and an empty folder, then checks the package it made with `doctor` and `test`. It needs a signed-in coding agent, so it is run by hand before a CLI release, not in CI.
- Registry lookups accept an EVM chain word or numeric id for an EVM address and optional `--chain solana` for a Solana program id. The Solana cluster is selected separately.
  Failed registry reads suggest a local ABI or IDL with `--file` and `--address`.
  New agents require sign-in and charge the person chatting. Doctor reports unfinished package and skill text as warnings.
- Before a local package build, Build Core generates the descriptor and TypeScript bindings from contracts and token definitions declared in `aomi.yaml`, including on a fresh checkout.
- PR CI and both native npm platform builds compile the same pinned public
  `aomi-labs/aomi-sdk` commit in `.github/actions/build-core/action.yml` with its tracked
  `Cargo.lock` and `--locked`.
- `aomi build test`, `pack` and `publish` build each package folder with
  `cargo build --release --target wasm32-wasip2` unless it is text-only
  (`--no-build`; `--wasm <name>=<path>` names the component), then pack and
  check it with the core. `test` runs `fixtures/<stem>.json` in the sandbox. Repeat
  `--case <stem>` to select cases. `--json` prints the core’s object for each
  package, including case results on exit 1. `pack` skips fixtures. `publish` runs all fixtures and uploads that same checked bundle only on success, then posts each
  agent's root text and voice file. `--package` and `--agent` select;
  `--promote` promotes each new release with the live number the upload
  answered.
- `aomi build migrate <dir> --out <new-dir>` converts a 1.x project or package into a 2.0 copy. Without `--out` the conversion runs in place. The Build API receives the root `aomi.yaml` with each agent upload. The 2.0 builder handles token references in YAML and has no `--tokens` option.
- `aomi build check [folder-or-bundle]` shows the package version, build-core and SDK versions, and engine requirement. `init` and `new package` scaffold version `0.1.0` and engine `^2.0`.
- Publish qualifies package and agent names with the root manifest’s `project.publisher`, including promotion and listing after upload. Standalone `releases`, `promote`, and `rollback` use the current directory’s project publisher for bare names. Explicit `publisher/name` arguments pass through, and a bare name without a project publisher uses the builder key’s publisher.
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
- Interactive chat runs in a scrollable pi-tui viewport. The TUI subscribes
  to the current Turn’s session and requests ordered events with
  `history({ includeEvents: true })` for replay. Plain history, one-shot
  replies and NDJSON keep their existing formats.
- The terminal and widget use `@aomi-labs/client/trace` to group work, place
  simulated movements, summarize portfolio reads, validate charts and flows,
  and parse trailing suggestions. Agent narration separates groups. The final
  answer stays visible when work folds. Ctrl+O toggles work and Ctrl+T
  selects a group. Ctrl+R inspects references and exact amounts.
- `@` searches the thread catalog. `$` combines stored account positions and
  valued tokens with registry search. Picks still in the draft supply
  capability hints in Auto. `/portfolio` reads stored balances.
- Ctrl+G previews suggested follow-ups. Enter sends a normal message.
  Interactive questions submit a user-input result for the pending action
  revision. A separate commit card handles approval, local signing, rejection
  and opening the sign page. Approval, signing and rejection require a
  second confirmation. Esc closes a picker or interrupts active work.

## Related Topics

- [client-runtime/facts/transport-client.md](../../client-runtime/facts/transport-client.md)
- [development/facts/workspace.md](../../development/facts/workspace.md)

Build's package-generation runner uses the same SDK 8 validators. Smither
generates the client and tools with `aomi-openapi`, builds the package for
`wasm32-wasip2`, and passes the compiled component to `aomi-build-core check`
and `test`. The runner image builds both executables from one locked SDK revision.
