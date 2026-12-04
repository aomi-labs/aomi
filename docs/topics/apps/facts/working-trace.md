---
title: Working Trace Presentation Contract
owner: frontend
status: authoritative
area: apps
review_after_days: 30
sources_of_truth:
  - packages/client/src/trace/items.ts
  - packages/widget/src/thread/trace-display.ts
  - packages/widget/src/thread/trace-icons.tsx
  - packages/widget/src/thread/trace-burst.tsx
  - packages/widget/src/thread/working-trace-rows.tsx
  - packages/widget/src/sidebar/activity/transactions.tsx
---

# Working Trace Presentation Contract

The shared widget presents tool calls in one chronological trace. Every word,
icon and chip comes from the host: each `tool_update`, `tool_complete` and
inline tool message carries `display` (OpenAPI `Display`), and so does every
`CommitView`. The widget draws it as given and invents no wording. Portal and
embedded widgets consume the same implementation.

## Rows

A step's row is `display.icon` (always a kind-of-action glyph: read, coins,
search, quote, prepare, stage, simulate, sign, approve, package, web, wallet,
clock, agent, network, prohibit, tool; brands only inside chips), then
`display.title.running` while the call runs and `display.title.done` after, on
one line cut with an ellipsis, then every chip of `display.chips` in the host's
order (chain, target, subject, amounts, then a status that informs; a row may
have none). A call runs until its
`tool_complete` (or transcript result): a `tool_update` is progress, never the
answer (`TraceToolPart.running`, `isFinished`). A
`quiet` step (context: activated package, chain context, saved output) is
greyed. The lead icon always stays the host's; a failed step
(`result.kind = problem`, a `failed` status chip or an error result) adds a
muted X after the title, a step awaiting a signature or approval a muted clock,
and every row carries a readable status (Running, Done, Failed, Waiting,
Finished). Amount labels arrive formatted by the host (about four significant
digits); the hover shows the exact value (`whole`, else `units` raw). An amount
chip held by several values shows it (`5 USDC ×2`); one with a `direction`
arrives signed (`+`/`−`), and its exact value keeps the sign. A contract chip's
hover adds the contract's own `name`. A passed simulation that folds into a
step (`absorb.kind = simulate`) shows its moved result on that step's row
after its chips: `−54.79 USDT → +54.51 USDC` (`result.chip`, `result.received`).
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
The delegated agent row is monochrome and its name shrinks before the count.

Icon keys resolve to monochrome marks in the text colour: `glyph:<name>`
(Phosphor), `chain:<caip2>`, `wallet:<brand>`, `package:<id>` (the Library's
icon, else `/api/packages/<id>/icon`) and `token:<id>` (`/api/tokens/<id>/icon`
as a mask; `token:generic`, or a mark that fails to load, is the generic disc: a neutral
disc with up to three characters of the token's on-chain symbol, `?` without
one). Chips draw the icon the host sends: an unvouched token or amount chip
shows its claimed symbol with the generic disc, never a logo; a `lookalike`
token chip shows its short address with the warning glyph; an `address` chip
(nothing names it) shows `glyph:contract`. A `count` chip with `marks` draws
up to three of those token marks overlapping before its label (`3 tokens`).
Wallet chips draw the provider's logo (`wallet:<brand>`) and name. Labels never
wrap.

## Bursts

Steps between two pieces of the agent's prose form a burst. A burst of one step
is just its row. A longer burst folds to one line: a lead icon, a sentence, at
most one Result chip, and the step count.

- The sentence joins the steps' `phrase` (verb, noun, owner) from the highest
  `tier` present (0 sign, 1 stage/simulate/package write, 2 package read,
  3 host read; `quiet` steps never join). A step with `absorb` folds into
  another step of the burst whose `refs` hold one of `absorb.into` (never into
  itself: an approval of a token to its own contract names its own target),
  never by position; with nothing to fold into it joins like any step, and so
  does a display from before typed targets (`absorb` as a string). One clause of the next
  tier joins when it is about the same owner. Same verb and noun for several
  owners: "Prepared Morpho, Aave and Spark withdrawals", then three names and
  +N ("Prepared Morpho, Aave, Spark +1 withdrawals"); different nouns:
  "Prepared Aave withdrawal and USDT swap", then three names and +N over every
  phrase ("Sent 2 transactions +3"); the renderer never makes up a
  transaction count. Repeated reads count once; repeated writes each count.
  Two verbs at most, no comma before "and", at most 56 characters before one
  name and +N. Verbs are muted.
- The lead icon is the first lead step's icon. A burst of context only (or of
  plain rows) reads as a neutral "N steps".
- The Result chip shows on the folded line only: a problem from any step
  (folded ones too) first, then money that moves, then what reads found. Only
  exact amounts (`units` + `decimals`, or `whole`) of one vouched asset (one
  chain, one token address, one direction: money in never adds to money out)
  add, times their `count`; a single moved result shows both sides
  (`−54.79 USDT → +54.51 USDC`); answers add only when
  every one carries the same host group key (a balance and an allowance never
  add) and is about a different subject (its chain, target and subject chips
  differ; EVM addresses compared in one case, Solana as written); token counts never add. Anything else shows no chip.
- While the burst runs, the line is the running step's title, never a context
  step's.

## Groups

Two or more consecutive successful reads (tier 2 and up) sharing `group.key`
(the host's tool + target + title; opaque, `g:` + 16 hex: compared for
equality only, never parsed) fold into one row, titled `group.done`
(`running` while any runs: the first step's own title + ` ×{n}`) with `{n}`
counted; writes, failures and waiting steps stay their own rows, and a
different step in between starts a new run. Its chips are the ones every
member shares (chain, target) and, when every member is about a different
subject, the exact total of one asset. Opening the row lists the members, the
ones that found something first, each with its own subject (else its title)
and amount (what the shared chips do not already say), and its own details
toggle keyed by call id. The line and
"Show all" count members as steps.

## Sidebar cards

To-sign and History cards keep their layout. A card's heading and icon come
from one source (`ActivityTransaction.face`): `CommitView.display` when the
card is that commit's only row and stands for every source the commit declares
(its batch sources or stage ids, so a leg loaded alone keeps its own heading);
else the card's own label (each leg of a shared commit keeps its own heading);
else the display of the stage step that staged just that record. The full
label shows on hover. Trace token logos come from `/api/tokens/<id>/icon`,
which the edge proxies on Portal and Build like package icons. The wallet
review card's balance rows draw the simulation's `icon` (`token:<id>`, vouched
tokens only) as the asset mark in neutral ink, else the generic disc with the
host's symbol; symbol and decimals come only from the host (it reads an
unknown token's on chain), so without decimals the row reads "Amount
unavailable" and the widget makes no RPC reads of its own; the amount red (out) or green
(in), formatted by the same rule as chips; approval rows keep the
key or prohibit mark and show the token logo in its corner badge; the spender
reads its name from the card's `Spender` detail (a package contract's `name`,
else the chip label), else its short address. Without a key
the rows keep the local glyph (ETH, NFT or coin).

## Verification

`trace-display.test.ts` covers joining, the Result chip, grouping and plain
rows, plus the review cases (absorbed failures, cross-chain and same-wallet
sums, dust, multiplicity, transaction counts, write grouping).
`transactions.test.tsx` renders card headings for a two-leg Solana commit and an
EVM single stage. `trace-scenarios.test.tsx` renders six EVM and Solana scenarios from
host-shaped fixtures (`src/test/trace-fixtures.ts`): lines, Result chips,
one-step bursts, group members, counterparty contract chips and no-wrap.
`tests/e2e/journeys/tool-turn-trace.spec.ts` and `tx-review-sign.spec.ts`
cover the trace and review on the Portal and embedded widget.
