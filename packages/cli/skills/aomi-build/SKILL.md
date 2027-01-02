---
name: aomi-build
description: Build, brand, check, publish and try an Aomi package or agent with the `aomi build` commands. Use when someone wants a protocol, an API or a company workflow to work in Aomi chats.
---

# Build an Aomi package

- A **package** teaches Aomi one protocol or service: skills (Markdown the
  model follows), contracts with rules, and optional Rust tools.
- An **agent** is a chat persona that uses packages.
- A **project** is a folder whose root `aomi.yaml` lists both under one
  publisher.

This skill matches the CLI that printed it (`aomi build guide`). Every field of
`aomi.yaml` is described in `aomi.schema.json`, which `init` writes beside your
manifest. Read a field there before you use it. Guides: https://aomi.dev/docs/build.

## Finish line

Do not call a package done until all of these are true:

1. It has a `display_name`, a one-sentence `description` and an `icon`.
2. Every contract has a `name`, and every token it touches is under `tokens`.
3. Every function the agent may send has rules for who is paid and what is
   spent.
4. `aomi build doctor` prints no errors and no warnings.
5. `aomi build test` passes with at least one case for each tool.
6. Someone tried it in a chat: aomi.build → the package → **Try it**.

## 1. Set up

```sh
npm install -g @aomi-labs/cli
aomi build whoami                       # your publisher slug (needs a builder key)
aomi build init my-project --publisher <slug> --name <package>
cd my-project
```

The publisher is the GitHub login you use on aomi.build. A builder key comes
from aomi.build → Keys. Export it as `AOMI_BUILDER_KEY`; never commit it. You
need no key until you publish.

Tools in Rust also need Rust 1.98 or later from rustup, and
`rustup target add wasm32-wasip2`. Homebrew's Rust cannot build them.

## 2. Decide what it needs

Start with text. The agent can already stage contract calls, read contracts and
look up tokens, so a skill plus contracts covers most protocols.

| It needs                                                    | Add                            |
| ----------------------------------------------------------- | ------------------------------ |
| Steps and advice                                            | a skill                        |
| Calls to known contracts                                    | `contracts`, `tokens`, `calls` |
| An HTTP API, or maths the model gets wrong                  | a Rust tool                    |
| Deposits, debts or stakes that are not plain token balances | a portfolio reader             |

## 3. Contracts

```sh
aomi build contracts add pool 0xA238…d1c5 --chain base --package <package>
aomi build contracts add pool --file pool.json --address base=0xA238…d1c5 --package <package>
```

The first form reads the ABI from Aomi's registry. Then edit
`packages/<package>/aomi.yaml`:

```yaml
package:
  name: lend
  display_name: Lend on Base
  description: Supply USDC to Aave V3 on Base and withdraw it.
  version: 0.1.0
  engine: ^2.0
  icon: icon.svg
  tags: [lending]
  skills:
    - id: lend
      path: skills/lend.md
      description: Use when someone wants to supply USDC to Aave on Base or withdraw it.
contracts:
  pool:
    name: Aave V3 pool
    abi: abi/pool.json
    addresses: { base: "0xA238Dd80C259a72e81d7e4664a9801593F98d1c5" }
  usdc:
    addresses: { base: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }
  receipt:
    addresses: { base: "0x4e65fE4DbA92790696d040ac24Aa414708F5c0AB" }
tokens:
  usdc: aomi/tokens
  receipt:
    { symbol: aBasUSDC, name: Aave Base USDC, decimals: 6, underlying: usdc }
calls:
  pool:
    spender: [usdc]
    functions:
      "supply(address,uint256,address,uint16)":
        { asset: $usdc, onBehalfOf: $wallet, amount: $nonzero }
      "withdraw(address,uint256,address)": { asset: $usdc, to: $wallet }
```

This pool's ABI has more than one `supply` and `withdraw`, so they are written
with their types. A function with one version needs only its name: `deposit`.

Quote every address. YAML anchors and aliases are refused.

**Icon.** A square, single-colour SVG of static shapes that uses
`currentColor`, up to 32 KB. Use the protocol's real mark. Without one, people
see a drawn placeholder.

**Contract names.** What a person would call it ("Aave V3 pool"), 1 to 32
characters. Without one, a review shows the label or an address.

**Tokens.** List every token the package touches, under its contract's label.

- In Aomi's list: `usdc: aomi/tokens`. It is matched by address.
- Issued by the protocol: `{ symbol, name, decimals }`, exactly as on chain.
- A receipt, share or wrapper: add `underlying: <label>`. It shows the
  underlying token's logo with your icon in the corner.

**Calls are the rules.** List only the functions the agent may send. For each
argument that decides who is paid or what is spent, say what it must be:

- `$wallet`: the person's own address, for owner, sender, recipient.
- `$<label>`: that contract on the same chain. A list means any one of them.
- `$nonzero`, an exact value, or a range `min..=max`.
- `spender: [usdc]`: the only tokens this contract may be approved to take.
  It is the whole rule for an approval: never write rules for `approve` or
  `transfer` of a token Aomi lists, publishing refuses them.
- `payable: [fn]`: functions that take the chain's own coin.
- `warn`: the same rules, but a mismatch only warns.
- `same_as: <label>`: take another contract's rules, for contracts that work
  the same way.

If a correct rule stops a call, fix the call. Never loosen the rule.

**Where a rule belongs.** Must never be broken: `calls`, or the tool's code.
True for everyone who uses the protocol: the package's skill. One company's
policy: the agent's voice, which guides and does not enforce.

## 4. The skill

In `skills/<name>.md`, write when to use the package, the steps in order, and
the limits. Name contracts by label and the person's address as `wallet`; never
paste addresses. Say what to check before a transaction and what to tell the
person after it.

Name every read and call it needs, with its contract, function and arguments.
Each one the model has to look for costs the person several seconds. Say what
the package cannot do, and what to ask the person at the start.

## 5. Tools and portfolio readers

```sh
aomi build tool add quote --package <package>
aomi build gen --package <package>
```

Keep the `aomi-sdk` line the command writes into `Cargo.toml`. `gen` makes typed
calls for the functions named in `calls` and the ABI's reads; a function you
want typed has to be listed. Return raw integer amounts as strings.

Say what each tool returns: serialize a struct and return
`aomi_sdk::output_schema::<ThatStruct>()` from `output_schema`. Describe the
data, or the summary of a stage or signature. Publish refuses a tool whose whole
reply is untyped. `aomi build test` checks each reply against it.

A tool that calls an API lists the host under `permissions.http`. A key is a
slot under `permissions.secrets`, never text in the code.

For a portfolio reader, implement `aomi_sdk::Portfolio` and pass it to
`package!`. Return raw amounts per position; Aomi adds prices. Batch the reads.

A complete package with an icon, names, tokens, rules and a reader:
https://github.com/aomi-labs/aomi-sdk/tree/main/examples/evm-lend.

## 6. Check

```sh
aomi build doctor
aomi build test
```

Doctor runs publish's checks and warns about what people would miss: a missing
icon, name or token. Fix the warnings too.

A test case is `fixtures/<case>.json`: one tool call, the HTTP replies and chain
reads it needs, and the exact answer. Cover a normal case and a refusal.

Record one from a live call instead of writing it by hand:

```sh
aomi build record position-live --package <package> --tool position \
  --evm-wallet 0x… --rpc base=https://…
```

For a tool with a secret slot, add `--secret <slot>=<environment variable>`; the
file gets a made-up value in its place. Read the file before you commit it. A
call that changes on each run (a new time, a signature) is refused: write that
one by hand.

## 7. Publish and try it

```sh
aomi build publish --promote
```

Bump `version` first: a release never changes and a version is used once. The
command ends by saying what is not active yet:

- **Not in the Library.** Only people with a code can add it
  (`aomi build codes create <package>`), or list it for everyone
  (`aomi build list <package>`).
- **Not verified.** Turning it on shows a warning. Your rules already block bad
  calls. They count as approval, and your token names and logos show in chats,
  once Aomi verifies the package.

Open aomi.build → your package or agent → **Try it** to chat with it. An
agent's own page is `https://aomi.chat/agent/<publisher>/<name>`.

To go back, promote an earlier release:
`aomi build promote package <package> <version>`.

## An agent

```sh
aomi build new agent helper
```

It adds an entry under `agents` in the root `aomi.yaml`: its name, its voice (a
Markdown file), the packages it uses and who may chat with it. Publish it with
`aomi build publish --agent helper --promote`.

## Common errors

- `can't find crate for core`: cargo is not rustup's. Put `~/.cargo/bin` first
  in `PATH`, or run `rustup which cargo`.
- `mismatched types` inside `syn-solidity`: run
  `cargo update -p syn-solidity --precise 1.7.3` and commit `Cargo.lock`.
- A generated type is missing, such as `approveCall`: list the function under
  that contract's `calls`, then run `gen` again.
- `version … already published`: bump `package.version`.
