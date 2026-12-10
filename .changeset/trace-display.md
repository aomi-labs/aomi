---
"@aomi-labs/client": major
"@aomi-labs/cli": minor
"@aomi-labs/widget": minor
"@aomi-labs/react": patch
---

The trace shows the host's `display`. Tool parts (`TraceToolPart.display`) and
`ToolStep.display` carry it, and `Display` / `DisplayChip` are exported.

**Breaking (client).** The client no longer decodes tool steps:

- The `decode` option of `Turn.steps()` and `Thread.history()` (both
  overloads), the `decode` export and the `StepDecoder` type are removed. `ThreadHistory` and
  `ThreadHistoryTurn` lose their generic parameter: `steps` is `ToolStep[]`.
  A JavaScript caller that still passes a decoder gets raw steps.
- `@aomi-labs/client/trace` keeps turn assembly only: `interpretContextStep`
  (now `contextDisplay`), `interpretReadOutput`, `unwrapToolStep`,
  `messageChainId`, `packageOf`, `STAGED_ACTION_ICON_REGISTRY`, the
  `InterpretedToolStep` / `ToolChip` / `TraceIcon` types and a read item's
  `sourceTool` are gone.
- New: `TraceToolPart.running` (a `tool_update` is a running call, not an
  answer), `isFinished(part)`, `isFailedResult(result)`, and
  `stepOutcome(display, result)` / `chipText(chip)`, the status and chip text
  the CLI and widget share.

Migration: read `step.display` instead of a decoded step.

```ts
// before
for await (const step of turn.steps({ decode })) show(step.title, step.chips);
// after
for await (const step of turn.steps())
  show(step.display?.title.done ?? step.name, step.display?.chips ?? []);
```

If you need your own wording, map `ToolStep` (`name`, `args`, `result`) in
your code. `display` is absent only for events from hosts older than the
display contract: show the tool name and do not assume success.

Release decision: a deliberate major for `@aomi-labs/client` (callers of 2.0.x
that decode steps migrate as above). Per
`docs/topics/development/facts/frontend-invariants.md`, the code owner approves
this breaking release on the release PR before it ships.

The CLI prints each step's host title and chips (`--json`: `icon` is the
host's icon key, `tool` the exact tool name; a step without display and no
error is `status: "unknown"`, one whose result is an error `"failed"`).
`aomi build check`, `test`, `pack` and `publish` hold a package's `[onchain]`
token entries against the `aomi/tokens` registry: `--tokens <folder or bundle>`,
else the Build API's tar bundle (fetched once per run with the builder key —
`AOMI_BUILDER_KEY` or the new `--key-file` on `check`, `test` and `pack` —
when the core asks for it, also for entries in a file `aomi.toml` includes).
The platform packages carry `aomi-build-core` 8.1.0 from aomi-sdk a04cc2d.
The model supplies titles, and `check` no longer reports title coverage.
Repacking 1.0 packages preserves their descriptor titles.

The widget renders display as given: titles, typed chips with multiplicity
(`5 USDC ×2`), and group rows of successful reads inside the dropdown. A
closed burst shows its newest non-quiet step's own row on one line (icon,
title, pills; no chain or wallet the headers above last named; pills that
don't fit hide, context first and amounts last, before the title ellipsizes),
each new step
rolling in, and a muted step count; no header is joined. A
burst of one step folds like a longer one.
Tokens draw their monochrome mark the way packages do, with no coin behind
it (a neutral disc with up to three characters of the ticker the host
sends when it has no mark, `?` only without one), in chips, rows and the review
card's balance and permission rows. A derivative carries where it comes
from in its corner: the host's optional `badge` icon key beside the token's
`icon` (USDC.e: its bridge; aUSDC: Aave). Balance marks are neutral and only
the amount is red (out) or green (in). Amounts follow the host's one rule: chips
arrive formatted, and the widget formats only what it adds up or decodes
itself (trace sums, the review card) the same way: four significant digits
with thousands separators, at most eight decimals, abbreviated from 1M
(`3.21`, `0.000347`, `50,000`, `16.86M`), caps rounded up and minimums down.
The exact value, with thousands separators, shows on hover and on tap
(chips and the review card). Rows lead with
the host's kind-of-action glyph and show every chip in the host's order (at
narrow widths whole chips wrap onto a second line; amounts and counts never
ellipsize, a name only when its chip alone is wider than the row); a
holdings count draws a pile of up to three token marks, and a count draws
the glyph the host sends (`glyph:receipt` on transactions); a passed simulation's
moved result (`−54.79 USDT`, `+54.51 USDC`, side by side) shows on the row it
folds into;
opened rows show the host's decoded `details`. Identical consecutive reads fold
from two into one row under the steps' own title (no count) that opens to
each item's subject and amount. The review card takes unknown tokens' symbol and decimals
from the host only (no RPC reads of its own), names approved spenders, and
names a plain send's recipient on its outgoing row (`To 0xF977…aceC`), and
shows the host's network fee after the signing wallet, behind a gas icon, in
USD when the coin has a price (`$0.03`), else native (`0.000004 ETH`); the
client's `PipelineSimulation` gains `networkFee` and `networkFeeUsd`. An
address nothing names draws a neutral glyph. Sidebar cards take their icon and heading from the
source each card stands for.
A failed step's `step_discarded` drafts leave To sign, and History reads
"Unresolved" for an expired commit whose wallet request went out, and "Not
sent" for one that failed only because the commit it depended on did.
Child-agent steps show the child's own display.

`@aomi-labs/react`: projected tool-call parts carry `running` (the host said
the call is still working) beside `display`; a task run's tool steps
(`TaskRunStep`) carry the child's `display`.
