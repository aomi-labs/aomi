---
title: Agent wallet rules
owner: frontend
status: authoritative
area: development
review_after_days: 30
sources_of_truth:
  - packages/client/src/account/rules.ts
  - packages/client/src/commit-lifecycle.ts
  - packages/widget/src/account/rules/rules-page.tsx
  - packages/widget/src/account/rules/rule-change-card.tsx
  - packages/widget/src/account/rules/rule-note.tsx
  - packages/widget/src/sidebar/activity/transaction-review.tsx
  - packages/widget/src/sidebar/activity/guard-steps.tsx
  - packages/widget/src/sidebar/activity/rules-check.tsx
  - packages/widget/src/commit/approval.tsx
  - packages/widget/src/commit/gas.tsx
  - packages/cli/src/commands/rules.ts
---

# Agent wallet rules

An agent wallet's **rules** say what the agent may do without asking the
owner. A rule is one sentence: an action (`spend`, `take_out`, `borrow` or
`send`), an optional token, an optional limit (`amount` in token units, `per`
`day`, `week`, `transaction` or `total`), a place and the chains it counts on.
A place is `any_app`, one `app`, one Portfolio `position`, one `address` or
`any_address`. Rules have an optional name and end date. There are no modes,
no on-chain limits and no per-chat safety level: Aomi checks every commit
against the wallet's rules.

The SDK's `aomi.account.rules` reads and writes them:

| Call                                          | Route                                              |
| --------------------------------------------- | -------------------------------------------------- |
| `get`, `change`, `save`, `remove`, `allow`    | `GET`/`POST /v1/account/agent-wallets/:id/rules`   |
| `history`                                     | `GET /v1/account/agent-wallets/:id/rules/history`  |
| `catalog`                                     | `GET /v1/account/rules/catalog`                    |
| `getChange`, `approveChange`, `declineChange` | `/v1/account/rule-changes/:id[/approve\|/decline]` |

A write sends the full new list with the `revision` it read, and fails with
`rules_changed` when the rules moved since. `save` puts a rule in place of the
one with its `id`, or adds it, in the rules as read. `allow` saves the rule a
review offered, while the limit it raises is still the one reviewed. Every signed-in connection reads rules. Only the
owner's own session (the Portal or a key-signed CLI session, `OWNER_SESSION` in
`packages/account/src/policy.ts`) writes them. An OAuth `aomi:act` client
proposes a change with `POST …/rules/propose`.

## Rule changes

A write that only takes power away applies at once. One that gives the agent
more is filed as a **rule change** and waits for the owner, signed in on Aomi or
in their own Telegram chat. Each line of a change carries its `text`, whether it `loosens`, and
the rule `before` and `after` it. The change card has one row per rule with the
value before → after (amber when it gives more), and Decline and Approve rule
change. It appears on `/rules/:id` and, when the agent filed the change, in the
chat's To sign group. The wallet and the exact lines follow, behind "Rule
checked", open when the change gives the agent more. In chat its steps
(Proposed, Approve, Active) are on top.

The Rules page has no approval step: a change the owner makes there is approved
by saving it. It is written over the rules on screen: when they moved meanwhile
nothing is saved and they are read again.

When the agent changes rules at once (`rules_tighten`, or `rules_propose` with
`status: applied`), its answer ends with a small card naming the rule and what
happened, with Undo and Open. It reads the tool result's `changes`, the lines of
the change. Undo puts the rules back as they were and is offered only to the
owner's own session, while the wallet still holds what the agent left. A change
that waits has no such card, only its approval in To sign.

## The Rules page

Rules is a page of the frame (`{ name: "rules", wallet? }`), at `/rules` in the
Portal with `?wallet=<id>` to pick a wallet; `/rules/:id` is a rule change. It
lists the rules of every agent wallet that has some, one group per wallet, or
of the picked one, with the tabs Rules and History and a search. A row shows the
app or address, what the agent may do, the limit, the chains and what it used,
and opens the rule to edit or delete. The two rules without a limit that every
wallet starts from are not rows: the group's heading says them as "Otherwise:
apps go ahead, sends ask", and its menu changes them. While no wallet has a rule
the page offers three to start from. A form offers Take out and Borrow only at
an app whose catalog `actions` include them; Take out also offers the wallet's
Portfolio positions.

## To sign

The card has one check line with two parts. The first is what the guards cover,
from `assessment.coverage`: "Full coverage", "Partial coverage" or "No
coverage". The second is the rules: "Within your rules", what a request asks
("Over your Aave limit", "New address"), or "Simulation passed" where no rules
apply. The line is open when there is an ask and folded otherwise. It opens to
the limit the request counts against, one row per step with what its guards made
sure of (a check's `says`) or what they leave out, and the gas. A send to one of
the person's own wallets says so.

The buttons are Reject / Send transaction. With an ask they are one split
button, Approve once and Approve and raise (or Always allow), over Reject:
approving once lets this commit through and changes no rule. The second half is
there when it is the only ask: it saves the ask's `allow`, approves the
resulting change, then approves the commit. A limit changed since the review is
not raised: the card says so and leaves Approve once. A rule that can't be saved
leaves nothing waiting; the card says why and stays open. An MCP or OAuth
session that approves a commit that asks gets 403 `commit_approval_forbidden`.

A simulation's `positions` appear under "What changes", and the receipt tokens
that stand for a position carry its token and app. An allowance the batch itself
uses up is not listed.

An agent wallet that can't pay for an ordinary EVM transaction shows "Needs ETH
on Base for gas" with Add ETH in place of Send. Smart-account and Solana
transactions may be sponsored, so they show nothing.

An approved commit reads as signed only once the network took it. One that came
to nothing stays in To sign as "Not sent" with the reason until it is dismissed
or a new turn starts:

| `failure_code`                   | The card                                        |
| -------------------------------- | ----------------------------------------------- |
| `commit_send_insufficient_funds` | "Test has no ETH on Base", with Add ETH         |
| `commit_wallet_key_missing`      | "Test's key is missing"; Dismiss rejects it     |
| `commit_invalid_payload`         | "Aomi can't sign with Test right now", as above |

Any other code before the commit ends, or 30 seconds without a signature, shows
"Signing is slower than usual".

`aomi tx review`, `aomi tx approve` and the terminal chat's card use the same
words for coverage and print the asks (`Over your Uniswap limit: 200 USDC a day`,
then what is used and what fits). `aomi tx approve` asks `Approve once? [y/N]`. Outside a
terminal it exits 3 with the asks and approves nothing, even with `--yes`.
`aomi rules` lists, adds, removes, shows history and approves or declines
changes.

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
