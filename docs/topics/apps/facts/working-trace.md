---
title: Working Trace Presentation Contract
owner: frontend
status: authoritative
area: apps
review_after_days: 30
sources_of_truth:
  - packages/client/src/trace/items.ts
  - packages/client/src/trace/failures.ts
  - packages/widget/src/thread/trace-display.ts
  - packages/widget/src/thread/trace-icons.tsx
  - packages/widget/src/thread/trace-burst.tsx
  - packages/widget/src/thread/trace-motion.tsx
  - packages/widget/src/scheduled/run-trace.tsx
  - packages/widget/src/scheduled/use-run.ts
  - packages/widget/src/thread/trace-line.tsx
  - packages/widget/src/thread/working-agent.tsx
  - packages/widget/src/thread/working-trace-rows.tsx
  - packages/widget/src/thread/trace-outcome.ts
  - packages/widget/src/ui/living-mark.tsx
  - packages/widget/src/sidebar/activity/transactions.tsx
---

# Working Trace Presentation Contract

The shared widget presents tool calls in one chronological trace. For individual
steps, the host supplies the title, icon and chips. Each `tool_update`, `tool_complete` and
inline tool message carries `display` (OpenAPI `Display`), and so does every
`CommitView`. The widget supplies group headings and counts. Portal and
embedded widgets consume the same implementation.

A contract reference can name a verified token issued by that contract.
For a stored answer the widget also checks its original call's subject
and detail chips. It uses a token label only when the network, address
and full name agree and every matching copy is vouched and consistent.
The contract preview and package mark stay attached to the reference.

In the activity sidebar and the signing page, a later transaction that is
waiting on its predecessor shows Queued. An available signature stays
actionable. The wallet plan includes the transport of an existing attempt,
so a member already sent as part of a bundle keeps the group's progress
even when the current wallet no longer supports bundling. An unavailable
or legacy review that cannot be signed does not become a queued action.

Main chat, subagents, instruction workflows and scripts share tool rows.
Within each attempt, successful output pages join their producer by call ID.
Failed or unmatched pages remain visible. Notes separate groups of repeated
reads. Simulations can still attribute movements across a note. Overview
chips come from the complete snapshot at execution time, so a clipped
preview or a receipt can show the same wallet, token and position marks.
Older full results can supply missing counts. A partial preview never draws
on today's balances.

In the standalone workflow sheet one run starts expanded. Its steps align
with the trace header. Chat and the sheet share a scrolling window, edge
fades, follow behavior and the control to reveal all steps. The sheet has room
for four steps before folding the overflow. The authenticated activity stream
merges starts and finishes by step index. A reconnect replays the same
indices. Completed activity stays visible while a wallet request arrives and
the host finishes persisting the receipt. The receipt then supplies the steps.
The workflow header follows the run outcome. A run's steps follow the rules of
“When something fails”. The
parent presents the final report once. Only the outer trace shows elapsed
time, anchored to the active turn on rerun. The live timer keeps the initial
wait when the provisional message receives a turn ID. It excludes time spent
waiting for approval. Grouped steps reserve space for each result value
before shortening the subject.

The wallet review keeps its place while the commit catches up to a newer
receipt version. Signing pauses during this gap. Changes to the signer,
network, thread or ordered batch fail verification. Confirmed receipts count
each transaction hash once and price actual gas using nearby historical
prices when available. The exact native fee remains available.

A completed turn folds once the answer is ready and the pointer and keyboard
focus have left the steps. Opening a step preserves its expansion inside the
folded trace. Reopening the finished trace keeps it open. Waiting, failed and
interrupted turns do not auto-fold.

## Questions

A pending user input action opens above the composer. Its controls are keyed
by thread, action and revision. The trace shows “Waiting for your input” and
does not repeat the form. Folding preserves local drafts. Continuing submits
all fields together, while skipping rejects the request. Only a confirmed
action with the same turn and call ID supplies an answer or skip receipt.
These controls never approve a wallet action.

## Rows

The widget omits internal `tool_search` calls from main and delegated traces
unless they fail. Filtering happens before grouping and counting, after
identifying the final answer. The transcript retains all calls. Package
activation stays visible. A script (`run_code`) is never a
row or a count, whether it runs, ended or failed: the tools it called are its
steps, and Working covers the rest. When it threw away prepared transactions,
one row says “Prepared transactions were discarded”, without the script or its
output (`scriptDisplay`). The same holds for helpers, workflow runs and the CLI.

A step's row is `display.icon` (always a kind-of-action glyph: read, coins,
search, quote, prepare, stage, simulate, sign, approve, package, web, wallet,
clock, agent, network, prohibit, tool; brands only inside chips), then
`display.title.running` while the call runs and `display.title.done` after, on
one line cut with an ellipsis, then every chip of `display.chips` in the host's
order (chain, target, subject, amounts, then a status that informs; a row may
have none). A call runs until its
`tool_complete` (or transcript result): a `tool_update` is progress, never the
answer (`TraceToolPart.running`, `isFinished`). A
`quiet` step (an already active package, chain context or saved output) is
greyed. The lead icon always stays the host's; a failed step
(`result.kind = problem`, a `failed` status chip or an error result) adds a
muted X after the title, a step awaiting a signature or approval a muted clock,
and every row carries a readable status (Working, Done, To sign, or the
host's word for a failure). Amount labels arrive formatted by the host (about four significant
digits); the hover shows the exact value (`whole`, else `units` raw). An amount
chip with a `direction`
arrives signed (`+`/`−`), and its exact value keeps the sign. A contract chip's
hover adds the contract's own `name`. A passed simulation that folds into a
step (`absorb.kind = simulate`, into another step's `refs`, the last one that
is not an approval) shows its moved result on that step's row after its chips.
One amount out and one in are a single pill, what leaves before what arrives
(`pairMoves`); several moves stay apart. A count chip draws its host `icon` when it has one
(`glyph:receipt`, on a count of transactions, draws the sidebar's transaction mark),
a token pile its marks.
Opened, a row shows the host's `details` (label, then value or a chip named by
the host's resolver) instead of the raw args/result; without details, the raw
args/result. An approve row's chip after the chain is the allowance as the host labels it
(`5 USDC`, `all USDC`); an `all` allowance never adds into a total. An NFT
approval has no amount chip: its text chip (`all items`, `#<id> or <id> raw`)
and title ("Approve all {token} items", "Revoke {token} approval") show as the
host sends them. A `solana:unknown` chain chip (a Solana step whose cluster was
not recorded; its tokens are address chips) reads "Solana" with the generic chain
mark the host contract specifies, never a cluster name: the one chip word the renderer sets itself.

An event without `display` is a plain row: its exact tool name, failed when its
result (also a serialized child preview) is an error, else "Finished", never a
claimed success. Child-agent steps render the child's own `display` from
`task_activity` (plain row only when it has none), and the folded agent row
names the newest step by its done title; the host pushes a child's tool row only
once the call finished, so each is complete (never "Running") even while the
child still works.
Each child starts folded on an independent planet line. It uses the same
header, pill fitting and disclosure as grouped tool calls. The newest
meaningful step supplies the title and chips. Successful simulations show
wallet movements and transaction count. A single preparation whose references
cover those movements can supply the final title after handoff. Failures
stay visible. A quiet successful parent wallet refresh immediately after
a delegation appears in the details.

Expanding shows steps and Markdown notes directly. New steps, completion and
changes in sibling order preserve each disclosure. Consecutive attempts by
the same child share a row, with the latest outcome and earlier activity
inside. Parent narration or another step separates attempts. The main trace
counts each child's visible tools, with a minimum of one. Child headers omit
step counts, elapsed time and return prose.

The Aomi mark beside a reply is the only status icon of a turn, in one colour.
Its small ring sways at one pace while the turn works, is half full while
something waits to be signed, and is a question mark while the turn waits for
input. On the chat's newest reply it stays a star once the work succeeded
(`traceSucceeded`: no failure left standing, nothing rejected, every staged
transaction confirmed) or a broken ring once it failed. Older replies, plain
replies and stopped turns show the plain logo.

Icon keys resolve to monochrome marks in the text colour: `glyph:<name>`
(Phosphor), `chain:<caip2>`, `wallet:<brand>`, `package:<id>` (the Library's
icon, else `/api/packages/<id>/icon`) and `token:<id>` (`/api/tokens/<id>/icon`
as a mask; `token:generic`, or a mark that fails to load, is the generic disc: a neutral
disc with up to three characters of the token's on-chain symbol, `?` without
one). Chips draw the icon the host sends: an unvouched token or amount chip
shows its claimed symbol with the generic disc, never a logo; a `lookalike`
token chip shows its short address with the warning glyph; a raw `address` chip
uses the contract read icon. A `count` chip shows up to three representative
marks and a single total. On EVM holdings reads, `stepChips` in
`@aomi-labs/client/trace` counts valued balances, excluding those priced below
one cent. Different deployments can share a logo. The pile draws it once.
Older reads recover missing marks from network IDs and vouched balance chips.
If the stored result has no verdicts, the count comes from the host.
Opening a multichain read shows each balance beside its network name.
Balances excluded from the total follow the counted ones under “Not counted”.
Wallet chips draw the provider's logo (`wallet:<brand>`) and name. Long amounts can wrap in an expanded row.

## Live text and interruptions

The generation cursor follows visible text updates and disappears after
650 ms of silence. The working timer continues through tool waits.
An `execution_interrupted` notice asks the reader to check the last completed
step and offers Continue. The widget never retries automatically.

## Bursts

The entire heading toggles the burst. Decorative chip icons leave pointer
handling to their wrapper so a redraw during focus cannot consume the click.

A burst groups consecutive steps between child rows and prose. Adjacent
wallet requests form a separate burst. Two or more share one “Wallet
requests” heading and count. Each keeps its own wallet, chain and status
inside. Successful output pages carrying a matching `source_call_id` fold
into their producer even across other steps. Failed and unmatched reads
remain visible. Live child runs belong to their issuing turn or its explicit
continuations. An optimistic new turn cannot inherit an earlier run.
Sibling unsigned expiry receipts appear once with a count.

![Five requests expanded in the Portal browser test](wallet-requests.png)

The sidebar lists packages activated by the main agent or a child, once per
package in first activation order. Multiple skills from one package share a
chip. When the child result is clipped, the host's activation chips identify
the packages. Child previews never create transaction cards.

Package activations appear in order alongside the calls before and
after them. Open the burst to see each activation's package name and icon.
The window follows the newest work while running and opens at the
first step on replay. “Show all” expands the list in place.

A group opens into the standard compact list. The header announces the
number of calls and any coverage warning to screen readers. A quote shows
its short amount and keeps the supplied precision on hover. The click area
of a disclosure extends into the gap around its visible label.

A muted “N steps” counts all steps in the list as they arrive, even while
the heading animates. A single step has no count.
The old title fades up and out as the new row slides in from below. Every
open, close, roll and cascade is over within 250 ms, its delays included.
The open header keeps only the icon, title and count because the list shows
the pills.
An expanded holdings step keeps its own title above the balance chips, even
when it is the only step.

A closed header fits the icon, title, pills, count and caret on one line.
It drops a chain or wallet pill matching the last one named by an earlier
header in the message. On resize, `usePillFit` hides context pills first,
then counts, targets, status and amounts. A failed status takes priority
over a long title, as does the first package name on a successful or running
activation. Open step rows show every chip, wrapping onto further lines.
While its burst runs, a closed header changes step at most once a second, so
calls that land together do not flicker past. A failure and the open list
show at once.

## When something fails

`failures.ts` in `@aomi-labs/client/trace` decides this once for the chat, the
workflow sheet and the CLI. Trying again is part of the work, so the trace says
what the work came to.

A failed try and the same call made again are one step, where the retry is,
and its details count the tries. The same call has the same tool and either the
same arguments (a read's topic aside) or the same title, chain, target and
amounts. A signature or a sent transaction is never folded: two are two events.

What failed for good leads the closed line, ahead of any later success: a
signature or a sent transaction that never succeeded, and anything that was to
be saved, scheduled, sent, run or prepared and never was. A failed preparation
or simulation gives up the line once another one worked, also in a later burst.
Its own row keeps the word “Failed”. A cause leads before what it held up,
which reads “Skipped”.

A read is a listed built-in tool, or a package's tier 2 step that prepares
nothing. A failed one never leads once the work went on: its row says “No
result” quietly. `get_transaction` and `get_run` can answer that something else
failed. That is an answer and stays as it is.

A signature request that ended before any wallet was asked reads “Not
prepared” and the reason, or “Nothing was sent” when the code is unknown, and
opens to why, the money and the wallet. `unopenedWallet` says so only for `preparation_failed`, and not
when the service may already hold the request (a conflict, a lost connection or
an internal error). The reason comes from the error code. A rejected, reverted
or unknown outcome keeps its own words. In the activity panel, a transaction
nobody was asked to sign reads “Not sent”, with a grey path, once the turn ends.
Steps that another one takes in, such as those inside a flash loan, leave the
panel with the result that names them (`consumed`): they go out inside it.

A line with one step opens straight to what that step holds.

While the turn works, a failure that can still be made good is not the news.
The step the turn is on keeps its running title.

Opening the row shows the host's short reason alongside decoded fields. A
generic status leaves the original diagnostics available on request. Pages read
from saved output stay with their producer, including when that step failed.

## Groups

Two or more consecutive successful reads (tier 2 and up) sharing `group.key`
(the host's tool + target + title; opaque, `g:` + 16 hex: compared for
equality only, never parsed) fold silently into one row under the steps' own
title (a running one's while any runs). Writes, failures and waiting steps stay their own rows, and a
different step in between starts a new run. Its chips are the ones every
member shares (chain, target) and, when every member is about a different
subject, the exact total of one asset. Quotes and partial results never contribute to a group total. Opening the row lists the members, the
ones that found something first, each with its own subject (else its title)
and amount (what the shared chips do not already say), and its own details
toggle keyed by call id. The header and
"Show all" count members as steps.

## Sidebar cards

To-sign and History cards keep their layout. A card's heading and icon come
from one source (`ActivityTransaction.face`): `CommitView.display` when the
card is that commit's only row and stands for every source the commit declares
(its batch sources or stage ids, so a leg loaded alone keeps its own heading);
else the card's own label (each leg of a shared commit keeps its own heading);
else the display of the stage step that staged just that record. The full
label shows on hover. Trace token logos come from `/api/tokens/<id>/icon`,
which the edge proxies on Portal and Build like package icons. Grouped
amounts keep their common badge. Chips with different badges stay separate.

The wallet review card uses the host's token icon and optional protocol
badge. Without an icon it falls back to the local glyph or a generic disc.
The host supplies the symbol and decimals and can read them on chain for an
unknown token. Without decimals, or when the amount's sign and direction
disagree, the row reads "Amount unavailable". A package's receipt token reads as
the token it stands for ("USDC", "In Aave"), with its own ticker on hover. The
widget makes no RPC reads of its own.

Ordinary transfers show red outflows and green inflows. Only the host's
`debt` flag identifies a liability. These rows show the asset name, a neutral
signed amount and "Debt increased" or "Debt reduced". A debt reduction never
names a transfer recipient. Approval rows show the token logo with a key or
prohibit mark in its corner. The spender name comes from the
card's `Spender` detail (a package contract's name or the chip label) and
falls back to the short address.

## Verification

`trace-display.test.ts` covers the folded moved result, grouping and plain
rows, plus the review cases (cross-chain and same-wallet sums, dust,
repeated amounts, write grouping).
`transactions.test.tsx` renders card headings for a two-leg Solana commit and an
EVM single stage. `trace-scenarios.test.tsx` renders six EVM and Solana scenarios from
host-shaped fixtures (`src/test/trace-fixtures.ts`): closed headers (the
newest row, rolling in live), one-step bursts, group members, counterparty
contract chips and no-wrap.
`tests/e2e/journeys/tool-turn-trace.spec.ts` and `tx-review-sign.spec.ts`
cover the trace and review on the Portal and embedded widget.

### Transferred amounts

A preparation with one exact planned amount and one matching simulated debit
shows that debit once. This requires a unique link to a single step and the
same verified asset, scale and raw amount. Quotes, allowances, cross-chain
routes and ambiguous batches retain their separate evidence. A simulation
summary gives the first visible incoming amount a place beside the first
outgoing one before measuring pill widths. The expanded detail keeps all
evidence from the host.

A completed, named research task keeps its task heading. The last lookup and
its chips remain together in the expanded rows. A separate continuation adds
“· resumed” to its name. Retries already grouped with the preceding attempt
share one heading. Live activity, workflows, failed lookups and transaction
preparations retain their existing title and status rules.

### Reviewing authority

A permission row says what its spender can do (“LI.FI can spend”) and ends in
the exact limit, never rounded. An unlimited one reads “No limit” in amber. A
limit the host's facts do not settle reads “Limit unknown”, never “0”. Only a
contract on the same network can name the spender. Several approval rows on EVM
follow the order of emitted changes and say so. Solana rows
show differences in account authority. A zero delegate limit and a cleared
delegate are distinct. A cleared NFT approval does not grant permission to a
recipient. Pagination keeps permissions together ahead of balance rows and
counts any left on other pages.

The Permit signature deadline limits submission. A Permit2 expiry describes
the allowance. Times are local and name the year when it is not this one. Long messages can
have a shortened preview. Full message preserves the original signing payload
and shows valid encoded text above it, read as UTF-8.
