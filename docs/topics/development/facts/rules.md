---
title: Agent wallet rules
owner: frontend
status: authoritative
area: development
review_after_days: 30
sources_of_truth:
  - packages/client/src/account/rules.ts
  - packages/client/src/account/protection.ts
  - packages/client/src/commit-lifecycle.ts
  - packages/widget/src/account/rules/rules-page.tsx
  - packages/widget/src/account/rules/rule-change-card.tsx
  - packages/widget/src/account/rules/rule-sheet.tsx
  - packages/widget/src/account/rules/rule-note.tsx
  - packages/widget/src/sidebar/activity/transaction-review.tsx
  - packages/widget/src/sidebar/activity/guard-steps.tsx
  - packages/widget/src/sidebar/activity/rules-check.tsx
  - packages/widget/src/commit/approval.tsx
  - packages/widget/src/commit/gas.tsx
  - packages/widget/src/commit/use-owner-sign.ts
  - packages/widget/src/account/protection/use-protection-flow.tsx
  - packages/widget/src/account/protection/use-signing.ts
  - packages/widget/src/account/protection/use-payload-signer.ts
  - apps/owner-page/page.js
  - packages/cli/src/commands/rules.ts
---

# Agent wallet rules

An agent wallet's **rules** say what the agent may do without asking the
owner. They have three places and one answer for the rest:

| Place        | What it holds                                                      |
| ------------ | ------------------------------------------------------------------ |
| `everywhere` | Limits on a token that every app and address counts toward         |
| `apps`       | An app on its chains: `access` `run` or `ask`, and its own limits  |
| `addresses`  | An address on its chains, with a name, `access` and its own limits |
| `other_apps` | `run` or `ask` for every supported app without a row               |

New addresses and unknown contracts always ask. A limit is an `action`
(`spend`, `take_out`, `borrow` or `send`), a `token`, an `amount` in token
units, `per` `transaction`, `day`, `week` or `total`, and optionally one market
of the app (`position`). Aomi checks every commit against the wallet's rules.

The server writes every sentence: a limit's `text`, an access's `text`, a
change's lines and a trade's reasons. Clients show them and build none.

The SDK's `aomi.account.rules` reads and writes them:

| Call                        | Route                                      |
| --------------------------- | ------------------------------------------ |
| `get`, `save`               | `GET`/`POST /v1/account/wallets/:id/rules` |
| `preview`, `propose`        | `POST …/rules/preview`, `…/rules/propose`  |
| `changes`                   | `GET …/rules/changes`                      |
| `catalog`                   | `GET /v1/account/rules/catalog`            |
| `getChange`, `answerChange` | `GET`/`POST /v1/account/rule-changes/:id`  |

A read carries the `rules` and their `coverage`: for each limit what is `used`
and `left`, or `null` when it couldn't be read. A write sends the whole rules
with the `revision` it read (`rulesDraft` makes it), and fails with
`rules_changed` when they moved since. Every signed-in connection reads rules.
Only the owner's own session (the Portal or a key-signed CLI session,
`OWNER_SESSION` in `packages/account/src/policy.ts`) saves them. An OAuth
`aomi:act` client, `aomi login` included, proposes a change instead: new rules, `instant_here` (Instant
for itself, which always waits for the owner) or both. It reads its own request
with `getChange`, and `ask_mode` on the rules is its own on that wallet. In a `coverage`,
`on_chain` names the chains that check that line themselves, `waiting` the ones
the owner still has to sign for, and `you_sign` the ones where the owner signs
every trade. A saved or previewed change lists the signatures it needs in `sign`.
`per_chain` has what each chain counted itself; a chain that wasn't read is missing
there and named in `unread` alone. Clients say "Can't check Base" on the lines it
would check, never off or 0. Where a chain has less left than Aomi counts, the
chain's number is shown with its name. A chain that waits for its first
signatures is in no row: the Rules page adds it where the catalog's `protectable`
says the chain can check that line.

## On-chain protection

With protection a chain checks the rules itself and the owner's own wallet owns
the agent wallet there. `aomi.account.protection` reads and changes it:

| Call                            | Route                                              |
| ------------------------------- | -------------------------------------------------- |
| `get`                           | `GET /v1/account/wallets/:id/protection`           |
| `prepare`, `submit`             | `POST …/protection/prepare`, `…/submit`            |
| `prepareCommit`, `submitCommit` | `POST /v1/account/commits/:id/owner-sign[/submit]` |

`prepare` answers a plan: every signature as a step, and in `next` the one thing
to sign now. `submit` answers the plan with the following `next`. Every
connection with the wallet reads protection; only the owner's own session in the
Portal (`OWNER_SIGNATURE`) prepares and submits. A CLI session gets 403
`owner_session_required`, and the CLI prints the page to sign on.

- A chain is called protected only when its `state` is `on`, which the server
  says after reading it from the chain. A signed step reads "Waiting for Base",
  and the page reads again until it is live. A chain that can't be read right now
  has no shield on any line: they read "Can't check Base".
- `usePayloadSigner` signs exactly the payload it got. An EVM wallet is on the
  payload's chain first, and typed data that names no chain or another one is
  refused; a Solana transaction is signed and not sent.
- `useSigning` asks for at most one signature a click. The sheet opens with a
  `preview`, which leaves nothing open; the first click makes the plan. When what
  it says changed in between, it is shown again and nothing is asked.
- After a no in the wallet the step is red, the button is the same, and the line
  above it is the server's `text`: what is true now.
- A signature that never reached Aomi is kept and sent again on the next click.
  An expired payload is prepared again with `continue`.
- The owner picker leaves smart contract wallets out on EVM and says so.

The Rules page has one line above Everywhere: off with Turn on, what waits for a
signature with Continue, a chain that can't be read with Try again, or
"Protected by on-chain rules on" with the chains and Manage. While protection is
on, each rule says "On chain", "Aomi only" or which chains to sign for, and the
other answer to "Runs without asking" is "You sign". A form says "Continue · 2
signatures" when a chain checks the edit, and "Only Aomi checks this now" while
protection is off. A server without the route shows none of this.

The owner can save a recovery file once protection is on, and later under Manage:
the `recovery` of the protection answer, unchanged. It names an EVM wallet once
for each app wallet it ever had, and on Solana the account of its roles. It holds
addresses only. `tests/owner-page` opens the file this button saves.

An owner changes only by a choice in the owner menu. "Add a wallet" there lists
one family's wallets and hands over the wallet that very sheet added. A wallet
that connects or becomes active later never becomes the owner.

### The page outside Aomi

`apps/owner-page` is a static folder an owner can open without Aomi, from any
static host or a disk. It has no library, no build and no server. `chains.js` has
the networks, tokens and public servers, `bytes.js` numbers and addresses,
`evm.js` and `solana.js` what each chain reads and signs, and `page.js` the page.

- A wallet is shown only when the chain says that the connected owner owns it.
  The search by owner, a file and a typed address are places to look at. Most
  public servers don't search by owner, so the page asks for the file then.
- The file is `{"wallets": [{"address", "app_wallet"}, {"swig"}], "tokens":
[{"chain", "address"}]}`. Nothing else in it is read.
- Taking money out on EVM is a signature of the owner and a transaction the owner
  sends to the EntryPoint. On Solana it is one transaction. The owner pays.
- Ending the access moves on the number of the agent wallet and of its app wallet
  on EVM, and takes every role but the owner's on Solana. It is done when the
  chain says so. An app wallet that isn't known is named as missing.
- "Left the wallet" is said when the balance went down by the amount. A token
  that answers "no" is told apart from one that paid.
- An operation the owner signed earlier and never sent is valid until the time
  limit in it, also after the access ended.
- What can't be read says so. It is never shown as zero.
- The programs and system contracts are constants in the code. A server's answer
  can name a wallet, a token or a role in what gets signed, and never a program
  or who gets the money. The decimals of a token added by address are its own.
- The Content-Security-Policy lets the page ask the servers in use and no other.
  A policy inside a page can't forbid framing, so the page refuses to run in a
  frame, and its host has to send `frame-ancestors 'none'` as a header.

`pnpm run test:owner-page` runs it in a browser on local copies of Base and
Solana. It needs `anvil` and `surfpool`, and CI doesn't run it. CI checks the
bytes and the texts in `tests/contracts/scripts/owner-page*.test.mjs`.

## Rule changes

What the owner saves applies at once. What an agent asks for applies at once
when it gives no more power, and waits for the owner otherwise. A change is
`waiting`, `applied`, `declined`, `expired` or `replaced`, says who made it
(`by`), and has lines. A line has the whole sentence (`text`), whether it is
`looser`, and the same in parts for a row with a logo: `title`, `place`, `from`
(null when there was nothing before), `to` and `mark`. A change of protection
itself has `mark.protection` and a shield. The CLI prints the sentence; the
Changes tab and the card show the parts.
The owner answers with Save or Reject on one card: at `/rules/:id`, from the
page's Changes tab, and in the chat's To sign group when the agent asked there.

When the agent's change applied at once, its answer ends with a small card,
"Rules changed" with the wallet's name and Open. A change that waits has no
such card.

## The Rules page

Rules is a page of the frame (`{ name: "rules", wallet? }`), at `/rules` in the
Portal with `?wallet=<id>` to pick a wallet. It shows one wallet at a time, with
the tabs Rules and Changes. An archived wallet opens only by its own link, to
read.

- **Everywhere**: a tile per limit with what is left, three before "Show more".
- **Apps**: "Other supported apps" first, then five rows before "Show more".
- **Addresses**: "New addresses" first, then three rows.

Rows that need the owner come first, then those almost used up. A row names its
fullest limit, and "+1" for the others. A click opens the detail; Edit is
there. Removing asks once. "Ask me every time" is one switch and keeps the
limits. A form reads the catalog for the app's chains, actions and markets. When
the rules moved since the page read them, the form closes, the page reads them
again and says so. Rules that can't be read say so with Try again; they never
look like no rules. One line above Everywhere says when the wallet is paused or
archived; a paused wallet's rules can still be edited. An EVM address is the
same one in any case, a Solana address only exactly.

A token's logo is the catalog's `icon` key, which names a release
(`token:usdc-r…`); a token's plain id has no icon route. `null` draws the
generic disc with its symbol.

## To sign

The card has one check line: "Within your rules · Full coverage", or the
judgement's `title` ("20 USDC over Aave limit"). It opens to a list: every reason
that is not already a limit below, then each app of `access` with "Allowed" or
"Not allowed", then each limit the trade counts toward with used and allowed, the
ones it goes over first. A chain that counts a limit itself has its own row with
the same `limit` and its `chain`. The guards' steps and gas follow
in Pro, or when coverage is partial. Without an agent wallet's rules the line is
"Simulation passed" and what the guards cover, from `assessment.coverage`.

The primary button says Sign and what gets signed: Sign transaction, Sign 3
transactions, Sign message. It carries the logo of the wallet that signs. When
another wallet is active it is "Switch to Rabby", "Switch wallet" for a name over
12 characters, or "Switch account" within the same wallet. A rule change says
Save. A `verdict` of `refuse` leaves only Reject request.

A `verdict` of `owner` needs the owner's own wallet. The commit's `owner_sign`
names it, and the button has its logo. `can_approve` is
false for it. A click prepares what is signed for that version of the commit.
Preparing raises the version, and the server takes every version since the card
was shown, so what the card says decides whether it changed, not its number. A
commit that changed is read again and the card says what moved. One whose time is
over (10 minutes, 50 seconds on Solana) is prepared again on the next click. A
second signature takes a second click. An EVM batch is one operation and takes one
signature; a Solana batch takes one for each transaction, each once the one before
it is confirmed. Without `owner_sign`
the button is off, because a tap never stands for the owner. Send from a protected chain works the
same, and Cancel rejects the unsigned send. A Solana wallet that signs v1
transactions says so when it prepares (`can_sign_v1_transaction`).

A switch button also has the short address of the account it asks for.

An agent wallet's EVM trade carries `max_network_fee`, the most the network may
take. Without one the card says "Can’t tell the network fee yet" and shows no
estimate; it can still be signed. The server prices the trade again when it is
approved or prepared. Where the fee went up, or is known only now, it answers 409
`commit_version_conflict`, and the card says which before it is signed again. A
signature is only reused for the same rules, owner and maximum fee.

`rules.loans` is what a trade borrows and pays back at once. Each has its own
line with the server's `text`, outside the limits, because none counts it. With
one, the balance changes start with what the trade comes to (`netImpact`): one
amount per token and position, and only permissions that are still there at the
end. "Every step" lists them all. Money that nothing comes back for keeps
its own line with the address. When the rules don't know every part of the trade,
every step shows from the start.

Who gets the money is always on the card, also when something comes back. The
server names them (`review.details`, "Recipient"); the client hides none.

A commit Aomi signs by itself is in nobody's queue. In `needs_signature` or
`awaiting_broadcast` with a `failure_code` the server tries it again and it says
"Trying again". One that ended unsent says "Not sent" and why, from
`commitReason`, and shows no balance changes. `aomiSignedState` is that word for
the panel, History and the step in the chat: a step whose result names such a
commit shows it in place of the status its own display was written with.

A trade over a limit says Sign once, split with Raise limit when its reasons
carry a `raise`: raising that one limit is enough. Signing once lets this commit through and changes no rule. Raise
limit opens that limit's form with the needed amount filled in; saving it changes
the rule, and the trade is read again and still waits to be signed. An MCP or
OAuth session that approves a commit that asks gets 403
`commit_approval_forbidden`.

A simulation's `positions` appear under "What changes", and the receipt tokens
that stand for a position carry its token and app. An allowance the batch itself
uses up is not listed.

An agent wallet that can't pay for an ordinary EVM transaction shows "Needs ETH
on Base for gas" with Add ETH in place of Sign. Smart-account and Solana
transactions may be sponsored, so they show nothing.

An approved commit reads as signed only once the network took it. One that came
to nothing stays in To sign as "Not sent" with the reason until it is dismissed
or a new turn starts:

| `failure_code`                   | The card                                        |
| -------------------------------- | ----------------------------------------------- |
| `commit_send_insufficient_funds` | "Test has no ETH on Base", with Add ETH         |
| `commit_wallet_needs_sol`        | "Test needs more SOL on Solana", with Add SOL   |
| `commit_wallet_key_missing`      | "Test's key is missing"; Dismiss rejects it     |
| `commit_invalid_payload`         | "Aomi can't sign with Test right now", as above |

Any other code before the commit ends, or 30 seconds without a signature, shows
"Signing is slower than usual".

`aomi tx review`, `aomi tx approve` and the terminal chat's card print the
coverage, every reason and, when raising one limit is enough, the
`aomi rules raise` command for it. `aomi tx approve` asks `Sign once? [y/N]`.
Outside a terminal it exits 3 with the reasons and signs nothing, even with
`--yes`. For a `verdict` of `owner` it always exits 3 with the page to sign on.

`aomi rules` lists every place with what it used, and has `set`, `raise`,
`remove`, `protection`, `changes`, `approve` and `decline`. With protection it names the
chains and who checks each line. With the owner's own key a change
is saved; when a chain checks it, the CLI prints the page to sign on and exits 3. Another sign-in files it, prints its page and exits 3.

## Commits and reviews

A review's server safety decision is `eligible`, `asks` or `blocked`; only
`blocked` refuses. Existing wallet attempts use the normal reconciliation path
before any new-eligibility check. Ordered Send all checks the remaining cohort
and stops when any leg is blocked, stale or unavailable. The backend assesses a
Build again at commit, so a rule change made in between applies.

ExecuteEvm Actions may carry server-authored ordered `commitStages`. The SDK
resolves those exact stage references against canonical session CommitViews and
uses the existing Commit Service controller. Missing views require refresh;
they never cause a direct wallet send. The original Action identity remains in
the activity trace, and its linked CommitViews share the same cards. Terminal
cohort delivery completes the original Action once.

The authorization API can explicitly request per-execution signed limits for
network IDs, recipient addresses, native value in wei and token amounts in raw
units. Omitted limits remain unrestricted. Limits are part of the immutable
wallet authorization payload; the reviewed challenge must echo the requested
limits. Removing or widening limits requires a new wallet authorization.
These caps apply to each submitted transaction group and include all its legs.
Token limits sum direct transfer amounts and newly authorized approval amounts;
a transfer and an approval each contribute their full raw amount. Native limits
sum transaction values across the group.
They do not track cumulative spending across separate submissions.
Recipient restrictions include approval spenders. A material effect whose
compliance with an explicit restriction cannot be proven remains blocked.
The backend supplies EIP-712 typed data, including the version 3 constraints
hash; the frontend signs that exact reviewed payload.

Portable Builds may include server-authored `guardEvidence`. SDK mutation calls
carry this evidence unchanged with the sealed Build. Provider provenance alone
does not establish protocol coverage of opaque nested calldata.

For portable Builds, the raw chain transport stages, simulates and commits
the operation. `aomi.commits.fromPipeline(build, result)` checks the digest and opens a
`CommitHandle` on the returned `thread_id` using the Pipeline continuation
routes. Read-only refresh uses `aomi:read`. The client checks that each
commit belongs to the same family and thread, and that one complete ordered
batch accounts for all members. Incomplete or mismatched references fail
before wallet invocation. The caller reviews the handle, explicitly signs
or rejects when permitted, and closes it when finished. The generic wallet
capability rejects requests carrying durable stage references.

The preparation response's `provider_invoked: false` describes that endpoint
call. Returned CommitViews show the actual saved cohort state, including any
previously invoked attempt on replay. A retry returns the original Action and
cohort references before fresh simulation or review; it does not create a new
wallet invocation.

Ordinary manual EVM message-signing execution Actions are unavailable:
the Action result protocol has no durable pre-signature admission claim. The
client disables Submit and refuses wallet execution or a newly signed result;
the server rejects new requests before opening an approval and also refuses
newly signed legacy pending results. Existing completed-result reconciliation,
account authorization consent, hosted Auto signing under its existing admission
locks, and excluded AA/SVM signing keep their existing paths.

### Bridge delivery in Activity

History distinguishes source confirmation from destination receipt. A completed
`bridge_status` result must match the commit, staged source ID, chain and hash
and report `destination_available: true` to show receipt. History updates
when the chat records a new result. A later pending or unknown result cannot
replace a verified receipt.

The session shares concurrent GETs per commit. Failed background reads retry after 2 seconds, doubling up to 60 seconds. A terminal commit only needs polling while continuation delivery is pending or retrying.

## Instant signing

An OAuth client with `aomi:act` can pass `askMode: "instant"` to
`createAgentWallet`. The SDK creates the wallet, then calls `requestInstant`
to propose Instant for the calling connection. The app presents the returned
`/rules/:changeId` path to the wallet's owner. The proposal grants no signing
authority until approved.
