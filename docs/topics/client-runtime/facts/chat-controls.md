---
title: Chat regeneration, editing, and cancellation
owner: frontend
status: authoritative
sources_of_truth:
  - packages/client/src/references.ts
  - packages/client/src/account/scheduled.ts
  - packages/widget/src/scheduled/launch.tsx
  - packages/widget/src/scheduled/receipt.tsx
  - packages/widget/src/scheduled/run-review.tsx
  - packages/widget/src/controls/payment-required-gate.tsx
  - packages/widget/src/thread/notice-codes.ts
  - packages/widget/src/thread/reply.tsx
  - packages/widget/src/thread/reply-markdown.ts
  - packages/widget/src/thread/reply-prompts.tsx
  - packages/widget/src/thread/reference-preview/movement.ts
  - packages/widget/src/thread/reference-preview/labels.tsx
  - packages/client/src/session/index.ts
  - packages/client/src/session/ledger.ts
  - packages/react/src/runtime/message-projection.ts
  - packages/widget/src/thread/assistant-turn-parts.tsx
  - packages/client/src/session/conversation.ts
  - packages/react/src/runtime/message-actions.ts
  - tests/e2e/journeys/edit-rerun-stop.spec.ts
---

# Chat controls

Insufficient credits show an inline **Add funds** action. Admission failures
appear above the composer. Mid-turn failures stay with the work in the
transcript. Checkout never resubmits a message. Temporary holds and spending
limits show a short explanation without checkout. **Continue** remains
available for the active-work timeout.

Edit and Rerun work like a linear chat: they replace the conversation from a
user message onward and continue it with a normal turn, with the same agent,
tools and signing rules as any other message. Edit sends the revised text with
`edit` set to the selected user's durable `message_key`. The widget's Rerun
sends the request before the selected answer unchanged, also with `edit`, so it
works for failed or stopped answers too. SDK callers may instead pass
`regenerate` with a completed answer's `message_key`; the server then reruns the
user message before it. The options are mutually exclusive. Threads are
linear, so the widget renders no branch picker.

The session echoes the new request at once and publishes the replaced user key
as `SessionSnapshot.pendingReplacesMessageKey`, so the runtime hides the
replaced message and everything after it before the server answers. The server
then records a durable `branch` event listing the removed message keys and turns,
followed by the new user message and the new answer. `SessionSnapshot.events`
keeps the full ledger for receipts and audit; `SessionSnapshot.messages` and
`projectConversationEvents` give the active conversation, also after reload.

The host records `commit_admitted` with its turn, operation, commit and
initial prompt. A wallet signature or in-app approval parks the turn in
`awaiting_action`. The open trace shows the same yellow marker as user input
and excludes time waiting on the user. Commit views supply the current prompt.
The receipt resumes the original trace, including when a callback requests
another signature. A tool topic labels the card. Only the host review
describes the action being signed.

A rerun also hides wallet callbacks owned by the removed turns, including
callbacks that arrive later. The raw ledger still holds the receipts.
Branch events from the first release kept the user message with replaced text;
the projection still reads them.

Stop publishes `isStopping` immediately and deduplicates concurrent requests.
The control stays an icon-only button and becomes disabled while streaming
continues until acknowledgement. `started_turn_id` identifies an accepted start.
Interrupt responses carry `terminal_turn` with the requested turn's actual
`complete`, `failed`, or `interrupted` outcome, independently of bounded event
pages. `stopped_turn_id` is present only for an interrupted turn. These
acknowledgements preserve the ordered cursor and do not fabricate ledger events.

Reopening a turn waiting for user input resumes its stream so that expiry
and answers from other tabs reach the composer. The session displays only
the latest action revision and remembers every observed event ID. Replaying
earlier revisions during Stop or cursor recovery cannot reopen the question.

Start, history, poll, stream and Stop pages share one ordered session ledger.
The session checks a whole page before it updates the cursor or the view.
Messages from before the ledger have their own ordering; session copies give
them stable negative positions so their database IDs cannot collide with
ledger sequences. A cursor moves only with the latest accepted page. Gaps
trigger reads from the last contiguous cursor and a changed `stream_epoch`
triggers a cursorless replay. A response to an action updates its display
immediately while the cursor waits for the ordered page, and an invalid reply
leaves the action retryable. These repairs never submit a message or an action.

An interrupted outcome freezes partial text and restores the composer. If
completion or failure wins the race with Stop, its answer and terminal status
remain intact, and a completed answer retains its Rerun identity. The client
drains remaining result pages and keeps scoped terminal acknowledgements until
durable history catches up. A rejected interruption keeps streaming available
and shows a retry message. Backend cancellation targets the requested provider
turn before runtime lock cleanup; transaction receipts remain durable.

Run `pnpm run test:journeys tests/e2e/journeys/edit-rerun-stop.spec.ts` (see `tests/e2e/README.md`). The same spec exercises edit, rerun, interruption and reload on the production Portal and embedded widget. The shared typed fake backend supplies agent events over real HTTP SSE; auth stays with the configured Portal. Traces, videos and sanitized agent request logs are retained under `output/playwright/journeys/`.

The client state-machine tests cover cancellation failure/retry, early Stop, completion races, bounded history and uncertain admission. Real BFF identity and signing checks remain in the browser-contract suite.

### Uncertain start admission

A lost start response retains the exact intent, idempotency key and funding lane.
The optional `SessionSnapshot.isStartUncertain` keeps Stop visible even when the
last known turn is terminal. Stop follows bounded canonical pages for possible
new activity, then replays that exact key to recover `started_turn_id`; it never
selects a turn by matching text or by choosing the latest processing event.
Exhausted history with no active work, or a missing session, releases the running
state and optimistic echo while retaining the original intent/key for a Send
retry. Terminal answers remain canonical and use the normal final-answer drain;
matching text never establishes admission ownership. No start is replayed solely
to cancel an idle request. Failed or stalled history reads retain uncertainty. Failed recovery
and failed interruption remain actionable; repeated Stop joins a single request
and targets the recovered identity until acknowledgment. Newer or unrelated runs
retain their state/stream. The guest backend resolves accepted/completed replay
before checking new-admission concurrency.

## Tool results and mentions

Tool calls stay in Working. Only a final answer can request an inline chart
or flow. The composer owns questions and the commit flow owns approval.

The latest completed answer can end with up to two optional follow-ups.
After a blank line, use one plain `{{prompt:Compare USDC yields}}` or
`{{prompt:Compare yields|Compare USDC yields on Base}}` per line. The full
message shows under the label when it brings an amount or the label uses other
words; otherwise it is in the tooltip. Clicking appends the full message as
a new user message in the current thread. Suggestions stay out of Working,
earlier answers and pending reviews. They have no wallet privileges.

The default `portfolio_read` overview shows wallet, token and position counts from
that read. The trace groups tokens by registry identity across chains and
omits dust, unverified tokens and suspected spam. Expanding an overview shows
just its chips. A running overview scoped by wallet ID shows only the linked
address for that ID, and skips wallet attribution when the ID is unknown.
Balance, holdings and position views retain their own titles and details.
Multichain balance rows show the network beside each amount. A selected
position can be refreshed with `view="positions"`, its exact key and
`fresh=true`. A single logo stands alone. Only stacks of multiple logos
use circular separators. Contract and position references
use the Library artwork available to the account, including private packages.

Price charts in chat and the portfolio support pointer movement, arrow keys, Home and End. Leaving the chart or moving focus away returns to the latest observation.

The client parses Aomi IDs with `parseAomiReference`. In prose, lists and GFM
tables use `{{asset:USDC}}`, `{{chain:eip155:8453}}`, `{{package:aomi/aave}}`
or a result ID supplied by the host. A general asset refers to a registry entry across its deployments.
A deployment uses `token:<CAIP-2>/<address or native>`. A holding also
requires an exact owner. Preserve case for mints and position keys. A
`tx:<CAIP-2>/<hash>` or contract link uses the configured explorer.
Use `{{pnl:+2.4%}}` only for signed performance. A question option takes
the raw ID and keeps its original value on submission.

During streaming, the latest working note reveals prose in small batches.
Inline references and Markdown links appear together once complete. Reduced
motion skips the pacing. Finished and interrupted messages show their full
source through the same Markdown renderer.

While the answer streams, incomplete chart and Mermaid fences show a
drawing indicator. Other code blocks keep their normal rendering. Inline
names share the sentence baseline. Asset tickers and chain labels also resolve
in delegated notes, link captions, standalone inline references and visual fallbacks. Captions
stay plain so they do not nest controls inside links. Code samples and link
targets keep their source. Hover, focus or tap a reference to see
its details. Explorer links retain their destination. Known token links
use the registry name and mark. Signed changes stay plain numbers.
A wallet preview covers its linked address. Token balances include only
controlled holdings on matching deployments. The price chart uses the
portfolio history cache. Only packages in the picker or portfolio receive
package previews. Other venue names stay plain. A package reference
identifies no specific market.

Swap and bridge estimates share an input and output preview. Both labels
must come from the same quote in this answer. A route diagram also needs
a complete matching path. A transaction link can show a confirmed swap
when the successful receipt matches the URL, network, staged IDs and
prepared token pair. Both amounts must be exact and both tokens verified.
Chat links and History rows look up individual receipts even when one call
commits several transactions. An isolated approval uses the token registry
for the exact network and contract. The quoted minimum reuses the matched
output token. A confirmed swap alone never adds a second graphic.

Network references show the configured native gas currency and look up its
icon by network and native asset in the token registry. Transaction
previews in chat and History estimate the USD fee from the confirmed native
cost and that network’s price history near the receipt time. Hover or tap
the estimate for the exact native fee. Without a matching price or timestamp,
the native amount stands alone.

Use a closed `chart pie usd` or `chart bar apy` fence with one
`asset:ETH | 500` or `package:aomi/aave | 5.12` row per line. Percentages
use percentage points. An optional `principal_usd=5000` on APY bars enables
a one-year estimate only for an explicit USD assumption or a typed saved
value. A line uses dated rows or one result ID. Candles require OHLC points.
The current price history source supplies closes only.

A `mermaid` fence supports LR and TD flowcharts with up to 12 nodes,
16 arrows, six steps and four nodes per step. Aomi draws its own boxes,
solid arrows and optional dotted paths. Illustrative nodes can combine up
to two references with short text, such as `Mock: {{asset:USDC}} on {{chain:eip155:1}}`.
Quoted stops must use a single exact result reference. Aomi discards recognized `classDef`,
`class`, `style`, `linkStyle` and `:::class` annotations. Narrow diagrams
stack vertically and scroll within the answer if needed. Quoted paths use
solid arrows and every edge and stop must match one host result. An explanatory flow has no
authority over a transaction. No arbitrary Mermaid execution, HTML, external
scripts or model-provided icon URLs are supported. Inline code and links
retain their original meaning. The renderer never reads a raw tool result
as a UI specification.

Wallet, token, position and package mentions supply context. A mention alone
does not activate a package. The model can load it when needed.

## Workflows and schedules

Signed-in viewers open Workflows and Portfolio below New chat. Guests see
neither entry. Workflows has Saved, Scheduled and Runs tabs. Signed-in viewers
can write private instructions or ask Aomi in a new chat to create instructions
or a script. `aomi.workflows` uses `/v1/account/workflows` for saved
definitions and run receipts. Script tests simulate in isolation and discard
drafts. Retrying a launch reuses its request ID.

A workflow is a flat folder of files with one version. A `.ts` file is a
script and a `.md` file holds instructions. Its `runs` name what can be
started, each with its own inputs and whether it can trade. Files that no run
names hold shared code. A run that cannot trade has read-only tools and shows
no signing choice. One that can prepares a wallet review. The `main` run is
the default, and its name shows only beside other runs. A workflow with several
runs lists them on its page, each with Run and Schedule, and its schedules,
receipts and trace rows name the run. The editor changes one instructions run
and saves the workflow's other files and runs as they were.

Amounts may name a token directly or reference a token input. A balance limit
also names a wallet input. Only a verified balance for that exact wallet and
deployment enables a slider. A budget and a scheduled amount stay editable as
decimal text. The server checks balance limits again on execution. Source
wallets constrain the signers. Recipients and read targets confer no signing
rights.

The run sheet follows a specific execution even if a newer one starts.
Scripts can return Markdown or a record with a `report` string. Chat Markdown,
references and charts render above the separate activity and run details.
The timestamp opens recent runs for that workflow. Search by time, result
or status. A Details section holds the inputs and returned data. The
transaction panel loads the owned, ordered batch and checks its thread, membership, signer, network and
revision. In a conversation, wallet actions remain in the activity sidebar.
Opening the run separately resolves the same request. The wallet decides
whether to proceed. Confirmed effects come from receipts. A partly completed
run can start a draft asking Aomi to recheck the remainder. The portal offers
fresh preparation on expiry or rejection only when the server can rule out a
wallet attempt for the whole batch.

Chat and workflow reviews share wallet recovery. After an ambiguous response
to a single-hash report, the client reads the commit again. It clears the
saved report only if the wallet attempt and hash match and the server has
not flagged a mismatch. A single visible hash cannot verify a multi-hash
report. Recovery never asks the wallet to send again.

When a wallet accepted an EIP-5792 batch but the page closed before its result,
the client asks the wallet for that batch's status in the background and reports
the hashes, or that it was never submitted. An expired request the wallet did
see reads as unconfirmed. Commit Service refuses a late report for a batch of
several transactions.

After Commit Service explicitly refuses a changed Solana message, the next
user retry renews its blockhash and requests a new signature. A lost response
keeps the original signature for reconciliation.

Schedules pin the reviewed binding and run at a time or when a read-only
condition first evaluates to true. A recurring condition re-arms after a false
observation. Aomi composes the condition in chat. The schedule shows a
plain summary, the last observed value and the program behind View code. It can
be reused for the same run and workflow version while the inputs its program
reads keep their values.
A review-each-run script runs when the schedule fires and leaves a simulated
transaction to sign. Review-each-run instructions wait until the viewer starts
the run. Only eligible agent wallets can opt into automatic runs.

`aomi.workflows.schedules.renew(id, runId)` replaces an expired or failed request for
approval without waiting, and `dismiss(id, runId)` rejects one. Both require
the displayed run’s `thread_id` as `runId` and return the run to show. A stale
request refreshes the receipt without acting on its replacement.
"Once, until you answer" labels a single run only when the schedule
carries `last_reading_at`, which marks a server that renews requests.

`aomi.workflows.schedules` reads schedules from
`/v1/account/schedules` and each schedule's `/runs` history. Run history opens
without switching the active conversation. The
widget stores the latest seen completion time per viewer. A durable
`spawned_thread_completed` event adds a report to the originating chat.
Deleting a schedule requires confirmation.
