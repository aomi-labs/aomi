# Aomi CLI

The Aomi agent in your terminal. Install `@aomi-labs/cli` for the `aomi`
command. It is a thin client of `new Aomi()` from `@aomi-labs/client`.

```sh
npm install -g @aomi-labs/cli
aomi                                  # the chat screen
aomi -p "swap 0.1 eth to usdc on base"  # ask once, print the answer
aomi --help                           # every command
```

`aomi <command> --help` lists a command's flags; `--help-all` adds the hidden
ones (`--backend-url`, `--api-key`, `--build-url`).

## Sign in

Two ways, nothing else:

- `aomi login` shows a device code and opens the approval page. Pick the wallet
  or provider there. One approval covers chat, Pipeline and account settings;
  the grant refreshes silently and lives in `~/.aomi/grants.json`.
  `aomi logout` revokes it.
- `--private-key <hex>` (or `AOMI_PRIVATE_KEY`) signs in with SIWE using that
  key, without a browser, and signs what the agent prepares. For agents.
  `--solana-private-key <key>` (or `AOMI_SOLANA_PRIVATE_KEY`, base58 or a
  `solana-keygen` JSON array) does the same with SIWS, on `--cluster`
  (`mainnet`, `devnet` or `testnet`; default the signer's saved cluster, else
  mainnet).

What a local key signs goes out on `--rpc-url`, which is kept for this backend
and chain, else on production's public RPC. Another backend's chains may be
local copies, so there a key sends nothing.

A local key also pays x402 challenges, EVM or Solana USDC, at most
`--max-pay <usdc>` each (default 1). A larger challenge is refused before
anything is signed.

`tx sign`, `tx approve` and `tx reject` show the commit and decide it only when
they show all of it: every call from its bytes, every amount and fee, the full
message, every member of a batch. Anything else, such as a call they can't
decode, an EVM transaction Aomi sends itself (its review has no fee limit) or a
batch a local key would sign, is for the sign page (exit 3). They ask; a script
passes `--yes --version <n>` with the version it reviewed in `tx review --json`.

Without either you are a guest: chat and public reads work, and the guest's
threads stay yours on this machine.

## Output

`aomi -p` writes the reply (and only the reply) to stdout. The trace goes to
stderr, one line per step:

```
✓ Stage transaction     Base · 1 tx · Native transfer · Staged
✓ Simulate transaction  Base · 1 tx
◐ Commit transactions   Base · 1 tx · Awaiting approval

Transfer is ready.

Waiting for you  aomi tx approve 7f3c…
https://aomi.chat/sign/7f3c…
```

`--json` makes stdout NDJSON: `step`, `reply` and `commit` events.

Exit codes: 0 ok, 1 error, 2 usage, 3 waiting for a signature, a saved rule or a
sign-in, 4 not settled yet.

## Commands

| Command                     | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chat [message]`            | Ask once (`-p`) or open the chat screen. `--thread`, `--new`, `--agent`, `--model`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `threads`                   | `list`, `show [id]`, `open <id>`, `new`, `rename <id> <title>`, `archive <id>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `login`, `logout`, `whoami` | Sign in and out                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `account`                   | Profile; `connections`, `unlink`, `credits`, `fund`, `statement`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `wallets`                   | Agent wallets: `list`, `balance <id>`, `use <id>`, `create <name> [--family evm\|svm]`, `rename <id> <name>`, `archive <id>`; the local `signer` (`show`, `set`, `clear`)                                                                                                                                                                                                                                                                                                                                                                                             |
| `portfolio`                 | Each wallet's total, tokens, positions by package and exchange balances, as stored. `--refresh` reads the chains now, `--wallet <id>` (repeatable)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `workflows`                 | `list`, `show <id>`, `pull <id> [dir]`, `save [dir]`, `run <id>`, `runs [id]`, `prepare <run-id>`, `schedule <id>`, `schedules`, `pause`, `resume` and `unschedule <schedule-id>`, `remove <id>`                                                                                                                                                                                                                                                                                                                                                                      |
| `rules`                     | Each agent wallet's rules with what they used. `set <place> [<amount> <token> <per>]` (`everywhere`, `other-apps`, an app or an address; `--ask`, `--no-ask`, `--on <chain>`, `--action`, `--market`, `--name`), `raise <limit-id> <amount>`, `remove <place> [<token>]`, `protection`, `changes`, `approve <change-id>`, `decline <change-id>`. With your own key a change is saved. Signed in with `aomi login`, the CLI files it, prints the page to save it on and exits 3. The CLI never signs for a chain that checks the rules: it prints the page and exits 3 |
| `tx`                        | `list`, `review <ref>`, `approve <ref>`, `reject <ref>`, `sign <ref>`, `export <ref>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `library`                   | `list [--agent --search --chain --tag --on]`, `show <id> [--agent --instructions]`, `on <id>`, `off <id>`, `reset <id>` (each with `--thread`), `activate`, `remove <id>`, `connect <id> <slot>`, `disconnect <id> <slot>`                                                                                                                                                                                                                                                                                                                                            |
| `pipeline`                  | `run`, `ops`, `op`, `invoke`, `stage [--commit]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `build`                     | Author packages and agents: `init`, `new package\|agent`, `contracts add`, `tool add`, `gen`, `doctor`, `test`, `pack`                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `build publish`             | Build and upload the root `aomi.yaml`'s packages and agents. `--promote`, `--package`, `--agent`, `--no-build`, `--wasm name=path`                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `build promote`             | `<package\|agent> <name> <number>`: make any release live, including an earlier one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `build codes`               | `create <package> [--agent <id>]`, `list <package>`, `revoke <package> <id>`: activation codes for a private package                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `build secret`              | `set <package> <slot>` (stdin or hidden prompt), `clear <package> <slot>`, `list <package>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `build whoami`              | Publisher, builder-key capabilities, packages and agents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `build releases`            | `<package\|agent> <name>`: every release, newest first                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `model`, `chain`            | `current`, `list`, `set`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `model-keys`                | Your own model provider keys: `list`, `set <provider>`, `remove <provider>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `secrets`                   | `list`, `add NAME…`, `clear`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `config`                    | `current`, `set-backend <url>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `completion`                | `eval "$(aomi completion)"`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

Pass secret values on stdin or enter them at a hidden prompt. For `aomi secrets add NAME…`, pipe one line per name. The old `aomi secret` spelling still works. Passing `NAME=value` writes the value to shell history.
`--chain` accepts chain words such as `solana` and `base`, and decimal EVM ids such as `8453`. For a Solana program lookup, `--chain solana` is optional. Use `--cluster` to select the Solana network.

## Workflows

```sh
aomi workflows pull wf_1a2b dca        # dca/workflow.json and its .ts and .md files
aomi workflows save dca                # the next version
aomi workflows run wf_1a2b --input amount=50 --test
aomi workflows schedule wf_1a2b --input amount=50 --at 08:00 --every 1d
```

A folder holds `workflow.json` (`name`, `description`, `runs`, and once saved
`id` and `version`) beside its scripts (`.ts`) and instructions (`.md`). Leave
`id` and `version` out to create a new workflow. `pull` asks before it replaces
a file you changed.

`run` prints each step on stderr and stops when the run ends or needs you; then
it names the `aomi tx` command that decides it (exit 3). A failed run exits 1.
Ctrl-C stops following and the run goes on (exit 4). `runs <id>` follows it again.

A schedule takes `--at` with an optional `--every`, or `--when <file.ts>` with
`--summary`. It asks before each transaction. Automatic signing is set up in
the Portal, and a schedule that uses it can only be changed there.

## Run TypeScript

```sh
aomi pipeline run 'return { answer: 42 }'
aomi pipeline run @swap.ts --sender "$SENDER"
```

Pass a TypeScript body directly, read `@file` or use `-` for stdin. Include simulation
in the code for staged work. Use `aomi login` for account runs. Without
a login, use `--sender` to preview a transaction for an external wallet.
A private key or agent API key does not grant account access to code mode.
The CLI prints the result, Build previews
and warnings as JSON. It never checks out a Build or exports the private
run capability. Use the client SDK to keep that capability for later
retrieval. The existing `pipeline stage` command still produces a portable
Build for local review and signing.

## Build and publish packages

`aomi build init <dir> --publisher <slug>` starts a project. Each package's
`aomi.yaml` points at `aomi.schema.json` for editor checks. `new`,
`contracts add` (from Aomi's registry or `--file`), `tool add` and `gen` write
the files. `aomi build manifest` lists package folders. Add `--json` for names, contract generation flags and agents. `doctor` runs publish's checks without building. Migrate a 1.x project with `aomi build migrate <dir> --out <new-dir>`. `aomi build guide` walks a
coding agent through the loop. Select a package by its manifest name with `--root <dir> --package <name>`. Without a name, `contracts add`, `tool add` and `gen` use the current package. `doctor` checks the project or the packages named by repeated `--package` flags.

New agents use `audience: signed-in` and `model_cost: person`. Each person pays for their own model usage. To sponsor usage, configure a model key and set `model_cost: builder`. Existing manifests retain their settings.

Replace the TODOs reported by `aomi build doctor` before publishing. Warnings leave the exit status at zero. For offline contract imports, supply an interface file and a named deployment, for example `--file weth.json --address base=0x4200000000000000000000000000000000000006`.

`aomi build test` builds each Rust package, packs and checks it, then runs
its `fixtures/*.json` cases on the component in the local sandbox. To run
`fixtures/price.json` in the package named `hello-reader`, use
`aomi build test --package hello-reader --case price`. Repeat `--case` to
select more stems. The command prints each case and its staged transaction
legs, followed by the checks that run only at publish or when staged.
`--json` prints one object per package. A failed case exits 1 after all
selected packages report, with the case results and `fixtures_failed` in
the same object.

`aomi build record live --tool price` runs one tool call against live HTTP and
RPC and writes it as `fixtures/live.json`. Give a chain with `--rpc base=<url>`
and a secret with `--secret <slot>=<environment variable>`; the case holds a
made-up value instead.

`aomi build publish` builds packages that have a `src/` directory with
`cargo build --release --target wasm32-wasip2`. Text-only packages ship their
manifest and listed files. The CLI uses the platform's optional
`@aomi-labs/build-core-<platform>-<arch>` binary to compile, pack and check each package.
It uploads the exact bundle that passed the fixture suite, then publishes the root's agents. That binary ships for linux-x64 and
darwin-arm64; elsewhere, or for a local build, `AOMI_BUILD_CORE` points to the
executable. Set `AOMI_BUILDER_KEY` or pass `--key-file`. Create the key at
https://aomi.build → **Keys** → **New builder key**, with the **Publish and
promote** access. The CLI talks to `https://aomi.build`; set
`AOMI_BUILD_URL=https://staging.aomi.build` (or pass `--build-url`) to publish to
staging, with a key made on staging. Publishing a package
requires `package:publish` and publishing an agent requires `agent:publish`.
Promotion requires `package:promote` or `agent:promote` for the corresponding
release. Issuing or revoking activation codes requires `package:promote`.
Setting or clearing a builder secret requires `package:secrets`. A refusal
prints `code: message` and exits 1. If a `--promote` run fails part way, it
lists the pointers that already moved and how to put each back. A builder repository can run it from CI with the
reusable workflow `aomi-labs/aomi/.github/workflows/publish-packages.yml`.

During `aomi build publish`, the build scripts of a package's dependencies run
with the builder key in the environment and can read it. Use a builder key that
can only publish and promote that publisher's packages, keep it in CI secrets,
and pin and review your dependencies.

## The chat screen

Run `aomi` to open a full-screen chat. Page Up and Page Down scroll the
conversation. Work expands as it happens and folds when the answer arrives.

| Key                   | Action                                                                 |
| --------------------- | ---------------------------------------------------------------------- |
| Ctrl+O                | Toggle grouped work across the thread                                  |
| Ctrl+T or `/steps`    | Select a group to see all its rows and details                         |
| Ctrl+R or `/refs`     | Inspect an address, result or exact amount                             |
| Ctrl+G or `/followup` | Preview a suggested message and press Enter to send                    |
| `$`                   | Pick a held token or position, or type a symbol to search the registry |
| `/portfolio`          | Read stored wallet balances and positions                              |

Charts use bars and sparklines. Flowcharts show one directed path per edge.
Narrow tables switch to labeled rows. For a question, use ↑/↓ to choose,
Space to toggle multiple answers, Enter to continue, Ctrl+B to go back or
Ctrl+S to skip. You can also type a form answer or amount.

A separate transaction card shows decoded steps, wallet changes, simulation
and guard coverage. Press `s` to sign, or `r` to reject. Each requires a second confirmation. Press `o` to open the
sign page. If the card cannot show everything, only `o` is available. If a
commit changes, the CLI shows it again for review.

A commit over the wallet's rules prints every reason, such as
`Over the limit: 60 USDC left, this takes 80 USDC`, and the `aomi rules raise`
command when raising one limit is enough, then `Sign once? [y/N]`. Signing once
changes no rule. Outside a terminal, `aomi tx approve` exits 3 with the reasons
and signs nothing, even with `--yes`.

Type `/` for `/model` (a list, Auto first), `/library` (search, turn on or off, show, remove;
`/library activate <code>`), `/agent` (pin one for this run, or Auto), `/rpc <url>`,
`/new`, `/help`. `@` tags agents, packages, chains and wallets. In Auto, package
tags are hints. The agent chooses when to load their tools. An agent key (`--api-key`) limits the picker
to the agent it opens. Esc stops a turn and ctrl+c quits.

## State

Everything lives under `~/.aomi` (`AOMI_STATE_DIR` overrides it): `cli.json`
(backend, thread, model, chain, RPCs, local signer keys) and `grants.json`.
`AOMI_BACKEND_URL` or `aomi config set-backend`
point the CLI at another Aomi, e.g. `https://staging.aomi.chat`.
