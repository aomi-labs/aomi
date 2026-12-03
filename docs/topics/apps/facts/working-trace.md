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

A step's row is `display.icon`, then `display.title.running` while the call runs
and `display.title.done` after, on one line cut with an ellipsis, then at most
three of `display.chips` in the host's order. `title.by` shows on hover. A
`quiet` step (context: activated package, chain context, saved output) is
greyed. A failed step (`result.kind = problem` or a `failed` status chip)
ends with a red X; a step awaiting a signature or approval ends with a clock.

An event without `display` is a plain row: its tool name and how it ended.
Child-agent steps arrive without display and render this way.

Icon keys resolve to monochrome marks in the text colour: `glyph:<name>`
(Phosphor), `chain:<caip2>`, `wallet:<brand>`, `package:<id>` (the Library's
icon, else `/api/packages/<id>/icon`) and `token:<id>` (`/api/tokens/<id>/icon`
as a mask, the default coin until it loads or when there is none). A token the
host does not vouch for (`address` chip, unvouched `amount`) shows a warning
glyph, never a logo. Labels never wrap.

## Bursts

Steps between two pieces of the agent's prose form a burst. A burst of one step
is just its row. A longer burst folds to one line: a lead icon, a sentence, at
most one Result chip, and the step count.

- The sentence joins the steps' `phrase` (verb, noun, owner) from the highest
  `tier` present (0 sign, 1 stage/simulate/package write, 2 package read,
  3 host read; `quiet` and `absorb` steps never join). One clause of the next
  tier joins when it is about the same owner. Same verb and noun for several
  owners: "Prepared Morpho, Aave and Spark withdrawals" (three names, then
  "Prepared 4 withdrawals"); different nouns: "Prepared Aave withdrawal and
  USDT swap", then "N transactions" for writes or "+N" for reads. Two verbs at
  most, no comma before "and", at most 56 characters before names turn into
  counts. Verbs are muted.
- The lead icon is the first lead step's icon.
- The Result chip shows on the folded line only: a problem first, then money
  that moves (amounts of one token summed), then what reads found.
- While the burst runs, the line is the running step's title.

## Groups

Three or more steps of one burst sharing `group.key` (never failed ones) fold
into one row at the first one's place, titled `group.done` (`running` while
any runs) with `{n}` counted. Its chips are the chains (a count from three),
the sum of one vouched token and how many found nothing. Opening the row lists
the members, the ones that found something first. The line counts members as
steps.

## Sidebar cards

To-sign and History cards keep their layout. A committed card takes its icon
and heading from `CommitView.display`; a staged one takes the staged label's
first line and the staging step's icon. The full label shows on hover.

## Verification

`trace-display.test.ts` covers joining, the Result chip, grouping and plain
rows. `trace-scenarios.test.tsx` renders six EVM and Solana scenarios from
host-shaped fixtures (`src/test/trace-fixtures.ts`): lines, Result chips,
one-step bursts, group members, counterparty contract chips and no-wrap.
`tests/e2e/journeys/tool-turn-trace.spec.ts` and `tx-review-sign.spec.ts`
cover the trace and review on the Portal and embedded widget.
