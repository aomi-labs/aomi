---
title: Widget Frame
owner: frontend
status: authoritative
area: apps
review_after_days: 30
sources_of_truth:
  - packages/widget/src/frame/aomi-widget.tsx
  - packages/widget/src/frame/aomi-frame.tsx
  - packages/widget/src/thread/thread.tsx
  - packages/widget/src/sidebar/thread-list-sidebar.tsx
  - packages/widget/src/portfolio/portfolio-context.tsx
  - packages/widget/src/portfolio/history.tsx
  - packages/widget/src/controls/index.tsx
  - packages/widget/src/host-composition.ts
  - apps/portal/src/components/shell/portal-aomi-frame.tsx
---

# Widget Frame

`@aomi-labs/widget` is the prebuilt UI surface for embedding Aomi as a
React chat widget and for first-party host composition.

## Composition

- `AomiWidget` is the supported public integration. It owns wallet providers,
  widget authentication, transport configuration, and the default shell.
- `AomiFrame` is the lower-level compound component used for custom and
  first-party host composition.
- `AomiFrame.Root` mounts `AomiRuntimeProvider`, sidebar state, notification UI, auth-to-runtime sync, and the runtime transaction handler.
- `AomiFrame.Header` renders the current thread title plus `ControlBar`. The header and sidebar share plain-text titles from `ThreadStore`, which removes mention markers from position and wallet labels while preserving the tags in chat.
- `AomiFrame.Composer` renders the active thread view and can expose inline controls.
- Portal imports reusable account, settings, usage, and Library UI through
  `@aomi-labs/widget/host-composition`. It must not reach into private
  `packages/widget/src` paths.
- The Library (`packages/widget/src/library/`) lists package rows from
  `GET /api/account/packages` in groups: packages the thread's agent lists
  (always on), packages added with a code, other verified packages, and the
  rest. A row and its detail footer offer one first action: "Use in chat" (on),
  "Turn on" (off) or "Connect" (a required person key is missing). "Use in
  chat" closes the Library and asks the same frame's composer for the package's
  @ tag (`requestCapabilityMention`, private to that frame and dropped when the
  account or chat changes first); a chat routed to an agent is only focused. A package
  added with a code has "Remove". Open sheets and confirms close when the
  account changes, and each write first reads `/api/account` and is not sent
  unless the account that started it is still signed in. Every change invalidates all of the account's
  `account-packages` reads, so "@" in any chat follows without a reload.
  Turning on an unverified package shows the sites, chains, transactions and signatures
  the release requests. The server records that the account accepted it, and the
  package stays on. The
  Wallet section names checked calls (`checked`) only for a verified package,
  and is left out for a package that declares nothing, which is no promise. Person keys are entered there; builder
  keys are only explained. "Add with code" (signed-in accounts;
  guests see a sign-in prompt) redeems a private package code through
  `POST /api/account/packages/activate`; the code is never stored. The package
  then turns on, a not verified one after its notice.
- Workflows and Portfolio share the frame header and main content area.
  Both keep the chat mounted so a draft survives navigation. Workflows
  stays visible while the account loads and when signed out. Only signed-in
  users fetch schedules, run history, and reports. Guests can sign in from the page.
- Workflows has its title over its content, with the bell and New workflow
  beside it. The top bar names only Portfolio and chats. Before anything is
  saved, scheduled or run, the page is one line and the templates, without tabs.
- The bell beside the Workflows title turns on browser notifications for
  scheduled runs, per viewer and browser (`scheduled/notifications.tsx`). They
  come from the schedule list the frame already polls, which then also polls
  while the tab is hidden. A tab must stay open. Only the latest run per
  schedule is visible to the poller, so it can miss intermediate runs.
  Opt-in explains that the name and summary may appear on the lock screen.
  The first list is silent. New results, requests for review, failures after
  signing and package-change pauses can alert. Manual runs stay quiet.
  A script can suppress an uneventful completion with `{report, notify: false}`.
- Saved workflows, schedules and runs use Portfolio’s tab and Ledger row
  styles. Workflow details, editing, launch and review keep one backdrop.
  Wallet connection and app connection steps use the same transitions.
- Workflows keeps its tabs visible while scrolling. To sign shows up to
  three recent runs waiting for a signature, approval or review on Saved
  and Scheduled. Runs lists waiting items first, then groups the rest by
  day. Scheduled groups active, paused and done schedules. Sorting by
  status removes the grouping. Saved shows the latest non-test result in
  the recent run history. The row shortcut opens the usual launch form. A
  workflow with several runs has no shortcut; its page lists them.
- Portfolio filters can search individual positions, protocols, wallets,
  tokens and chains. Workflow token inputs group catalog results by asset
  and require a specific deployment. Changing the network clears the token.
- Rows and popups carry the icon Aomi picked for the workflow (a listed glyph or
  a package it uses), else the logo of its first package, else of its
  main token, else an icon per kind. Templates follow saved workflows. New workflow offers chat or writing by hand.
- Workflow popups share one layout (`scheduled/dialog.tsx`): everything sits
  on the same left and right edge, facts are one ruled table, and long or
  technical text (instructions, scripts, code, steps) is in closed rows at the
  end. A workflow's description sits under its title. The popup then shows the
  run that waits for the person, its schedules and its last three runs. All
  opens the full list. A menu switches between the files of a workflow that
  has several.
- A run row says what the run found, or how its transactions ended, with its
  time and status (`runResult` in `scheduled/model.ts`). A failed run says why.
- A wallet's logo keeps its brand colour when it stands alone in a row and
  takes the text colour inside a sentence. Token, chain and package marks
  always take the text colour.
- A confirm opened from a popup slides up inside that popup's card
  (`SheetCardContext`). Elsewhere it is its own dialog.
- A schedule popup is titled with the schedule's name. The cadence sits beside
  the schedule's own status, which is never its last run's. A time schedule
  shows its next and last run and the latest result. A condition shows its
  plain summary with its last and next check. What the check read is large only
  when it is one short number with a unit; other text is a plain line. An older
  condition without a summary reads “Its saved condition is met”.
  Condition code sits behind View code, a prompt behind View instructions.
  Pause and Resume are footer buttons. A failed refresh keeps the data on
  screen.
- Conditions are prepared in chat and reviewed before saving. The New
  schedule form sets times only. Scheduling sends one `request_id` per
  review, so a retry reuses the first schedule.
- A run receipt with transactions leads with each transaction, what moved, the
  wallet, network and fee. The fee is the `network_fee` the wallet itself paid,
  each transaction once; a sponsored or unreported one shows none. “No tokens
  moved” appears only when every transaction was reverted, never sent, or only
  approved something (`noTokensMoved` in `commit/settlement.tsx`). A failed
  run offers Run again, and says when its schedule starts it again by itself. The report behind it was written before signing, so
  it sits in a closed row named for that. Steps and run details follow. The
  full list is not polled while a receipt is open. Known wallet references display their
  wallet names.
- A condition's run that asks for approval carries a `request`
  (`scheduled/request.tsx`). A renewed one shows the old and new reading and
  trade above the review. When its price expires, "Get a new price" takes
  Approve's place and opens the replacement in the same popup, so the numbers
  under a button never change. A wallet that was already asked keeps its
  review. Renewal stays disabled until the server allows it. For an unknown
  wallet or service outcome, the owner can check activity and open the schedule
  to pause and resume it explicitly before another request. A closed request says whether its condition still holds, from a later
  reading and never from the simulation. A run list shows one row per danger,
  with "updated N times". Without `request` a run reads as any other.
- A condition's value shows the time it was read (`last_reading_at`), not the
  time of a later failed check. After five minutes of failed checks the
  schedule says it couldn't read it.
- Each workflow wallet input has its own picker. Read-only and Ask first
  runs can also work without wallet inputs. Automatic script schedules
  name an `automatic_signer`, a wallet with Instant access for Portal.
- Chat runs show the workflow icon from the first progress event. Activity
  groups them under Workflows, with a separate Subagents group for ordinary
  tasks. Both groups keep their own count and running status. Inline programs
  appear as ordinary code steps in the working trace only.
- The Portal passes `portfolio="api"` to `AomiFrame.Root`. Omitting the prop
  removes the Portfolio row. Opening Portfolio or Workflows leaves the chat
  mounted, and choosing a chat brings it back.
- `AomiFrame.Root` takes `page` and `onPageChange` (`AomiPage` from
  `host-composition`). A host that passes them owns navigation; without them
  the frame keeps the open page itself.
- In the Portal the URL is the only record of where the person is, so a
  reload, a link and Back all land on the same place. The pages are routes
  under `_app.tsx`, which keeps the frame mounted between them: `/` (new
  chat), `/chat/<thread>`, `/portfolio` and `/workflows/<tab>/<id>`, where the
  tab is `saved`, `schedules` or `runs` and the id opens that item's sheet. An
  unknown tab is a 404. `?settings=<tab>` and `?library=open` lay Settings and
  the Library over any page. `?connect=open` opens “Use Aomi in your agent”
  there for everyone, signed in or not; closing it drops the key. It is where
  the Edge sends a browser that opens the MCP address, and it sends no
  `onAgentSetup` events. `/?thread=<id>` and `/?page=portfolio` redirect.
  Going somewhere adds a history entry. A change the app makes itself, such as
  the first message naming its chat, replaces the current one. Unsaved forms
  are not in the URL.
- The widget reads linked wallets and watched addresses from `GET /v1/portfolio`.
  A single skeleton covers account restoration and the wait for the first
  holdings. It has the page's own layout, down to the token and position
  tiles, so nothing moves when they land. Cached tokens or positions appear immediately with the filters
  and total, even if a chain is partial. An empty cache can also reveal the
  first holdings from a poll before the fresh request finishes. During
  discovery `aomi.portfolio.refresh` polls the stored revision every 1.5 seconds until
  every chain is done, also after the page closes. Known holdings stay until the
  replacement arrives. Manual refresh has a 30-second
  cooldown. A confirmed transaction triggers a fresh read even during cooldown.
  Signed-in users keep watched addresses in account-scoped widget storage.
- When the API supplies a wallet observation, Balance details names the stale,
  partial and unsupported wallets, one line per problem. Retained positions
  stay visible. Fresh balances and confirmed zeros age after `fresh_until`
  (Unix seconds), even when the poll revision stays unchanged. An incomplete
  empty read cannot establish that the wallet holds nothing.
- Lending cards round the health factor to two decimals. Health details
  show up to four decimals. When only a debt-to-supply ratio is available,
  the card labels it separately.
- The wallet and network filters apply to the total and sections. Hidden
  tokens are scoped to blockchain deployments. Known net worth includes
  priced balances and fully priced positions, including dust. The summary shows categories over $1, up to three per row. Vaults
  and lending supplies count as deposits. LP principal excludes claimable
  fees. Rewards and ready claims join fees. Hovering over a partial subtotal
  explains that it includes only priced amounts. These can come from
  positions excluded from net worth.
  Balance details groups excluded holdings separately from included
  dust and shows the oldest successful balance read and oldest price
  separately. Position timestamps and failed or unread inventory never
  supply the balance time. Expand the status row to see each network once,
  affected wallet counts and coverage messages without raw reader errors.
  Balances only means inventory completed without
  position readers. Those balances use the normal freshness window. Unpriced debt and
  failed refreshes stay visible beside the total. Both Portfolio settings and the footer open
  Hidden tokens. Only counts travel with the initial response.
  `GET /v1/portfolio/tokens` searches unverified, suspected spam or hidden
  tokens before paging. Names are plain text. Hide, Not spam,
  restore and undo use `POST /v1/portfolio/token-choice` per account and
  chain/contract pair. Not spam moves a token to Unverified and never gives
  it a value. The dust tab uses the priced rows already loaded.
- Portfolio also labels networks from the package catalog, including Gnosis
  and Unichain. A portfolio network does not imply wallet signing support.
- Token and position sheets have no tabs. From 768px they show two columns,
  below that one column with the same content. A fact the API does not send
  hides its row, tile or chart. Wallets and chains appear only where the
  asset is held, with a share bar only for several. Shares use listed dollar
  values and are omitted for missing prices, negative balances or a zero total.
  The facts (price source, contracts, when it was read) open from the info
  button beside Close. Rows that open something have no hover fill: the arrow
  moves. The picked wallet has a check, the others and their shares go quiet.
- The second column ends with the History of that token or position, from the
  same read as the History tab. It scrolls in the room that is left and follows
  the picked wallet. A row opens the transaction sheet on top; "See all" opens
  the History tab searching for the token's ticker or the position's app. The
  filter is the ticker for a listed token and the contract for an unlisted one;
  for a position, the app and chain for lending, the share token for a vault,
  receipt, stake or pool share, else the contract. Ranges share one contract,
  so one range lists what moved its own NFT or only its two tokens: two ranges
  of one pair show each other's. Trades and everything on an exchange have no
  history; their facts stay in the column.
- An exchange is one more chain (`service:<publisher>:<package>:<network>`)
  in the same lists, filters and sheets, shown only when a wallet holds
  something there. Its USDC joins the USDC held elsewhere and its trades are
  ordinary positions. Swap, Send and Bridge only target on-chain balances.
- Balances on an exchange's testnet keep their own token and count in no
  total, share or history. One line under the total says so when there are any.
- Tokens join by the API's asset group across wallets and chains. A wallet
  selection includes all its networks in the current filters. Chain rows
  show balances and shares. Contract addresses are copyable by network. Price
  requests `GET /v1/prices/history` on first opening. The day's change in
  dollars comes from the value and its percentage. The 30-day low, high and
  distance below the high always come from the 30-day history.
- History lists what the wallets in view did, newest first, from
  `GET /v1/portfolio/transactions`. It reads when the tab opens and again when
  a portfolio refresh ends. The type, "Made in Aomi", wallet,
  network and search filters run on the backend. A row opens a sheet without
  another read: what moved, how that compares with the review for a
  transaction made in Aomi (more than 1% apart is pointed out), and the
  technical facts under Details. "Open chat" goes to the chat that made it,
  "Ask Aomi" starts one about it.
- A transaction link in a reply or an Activity row shows the same decoded
  transaction on hover, from `GET /v1/portfolio/transaction`. The widget
  decodes no receipts itself. While the network does not have the transaction,
  the card shows only its network and ID.
- Cards and Ledger combine matching lending markets, vaults, pool shares,
  receipts and stakes across wallets on the same chain. Requests, NFTs and
  trades stay separate. Pool fees appear as claimable amounts and count in
  the position total. A claim offers Claim for a payout or a reward. Rates join across wallets weighted by value.
- Lending with debt shows a health scale that marks 1.00 as the liquidation
  threshold and stops at 3.00+; the number keeps the reported value. Debt /
  supply appears when both sides have prices. Interest over a year appears
  only when every asset reports its rate. "Liquidated at" appears only for
  one supplied asset that is not a stablecoin, debt that is all stablecoins
  (within 3% of $1) and a health factor above 1: the price divided by it.
- Vaults, stakes and receipts with a yield read
  `GET /v1/portfolio/position/details` when opened, once per position and
  span, for the yield history, fee, curator and lending markets. Shares do
  not count in the total, only the underlying does.
- Concentrated positions with range data show the price band, the move to
  each bound and the token mix by priced value excluding fees. A reported
  current tick or bin enables the marker. The upper tick is exclusive and
  the upper bin is inclusive. Prices use both decimals; a tick gives an
  approximate price. Under each bound stands the one token the position
  becomes beyond it.
- Requests list what is ready and what still waits, with the date it was
  asked for when the API states it.
- A perpetual trade's market, side and size come from the API, not from its
  legs. The direction badge shows size divided by collateral. The API sets
  the position value to the quoted equity and excludes the individual legs
  from net worth. Net P&L is equity less posted collateral, with the
  percentage relative to collateral. Liquidation distance is measured from
  the mark price. Positive funding was received, negative was paid. Free on
  exchange is the USDC the same wallet holds there.
- All, Tokens and Positions filter both layouts. Filter holdings combines
  token, protocol, wallet and chain choices. Wallet and chain mirror the header.
  Token and protocol narrow the lists and their subtotals. Matching positions
  retain their full value. Clear all resets all four choices.
  Cards initially show six tokens and three positions. Show more expands each
  section into a separate scrollable list. Edges fade where more items remain
  and Show fewer stays below the list. Portfolio settings switches to Ledger, which sorts tokens
  and positions together by value, with unpriced entries last. Both layouts
  open the same detail sheets with Ask Aomi. The composer's `$` picker lists
  grouped markets, priced holdings worth at least one cent, then registry
  tokens. Picking a market adds one position tag for all its holdings.
  A wallet tag narrows the selection to that holder.
- Token and position actions open editable chat drafts. Select a wallet in
  the sheet's list or the wallet filter to tag it with the asset. The wallet
  label returns to the whole list. Group actions include
  all eligible linked holdings without adding wallet tags. Linked wallets
  can draft while disconnected. Watched addresses support read-only questions.
  The composer checks linkage again on send. Signing still requires the
  selected wallet's usual authorization.
- `AomiWidget` embeds one agent: the `agent="publisher/name"` prop (default
  `aomi/main`) is the target of every new thread, sent as `agent` in the
  start intent. Passing the removed `applicationId` prop displays a configuration
  error before the wallet provider mounts. A thread keeps its agent; `thread_agent_mismatch` shows a
  notice and is never retried with another agent. There is no agent
  picker and no `routing` prop. If the backend refuses the site or the agent,
  the composer keeps the draft and the widget displays the reason until dismissal
  or a successful send. Retrying replaces the previous refusal.
- `AomiFrame.Composer` takes host-owned routing in `controlBarProps.routing`:
  `agents` (slugs a chat may talk to) and an optional `defaultAgent`, which
  counts as listed. A chat talks to its thread's agent when listed (a host
  switcher sets it with `useControl().onAgentSelect`), else the default, else
  `aomi/main`. The composer's @ tags are model hints for `aomi/main`, so they
  are offered only while the chat talks to it. Portal passes `{}`, or
  `{ defaultAgent }` for a locked project link.
- The composer accepts repeated $ and @ tags. Each occurrence can be edited independently. The same selection contributes one model hint until its last occurrence is removed. When distinct assets share a label and one repeats, the hint block also records their order so editing and copying preserve each identity.
- Restored token tags use a registry logo only when the symbol, chain and
  token address match the saved token. Unknown tokens show initials.
  Sent and restored position tags show the logo of the saved package.
  Older tags without a package keep the generic position glyph.
- A question answered by typing has no buttons of its own: the composer takes
  the cursor (not on touch), and Stop turns into Send once there is something
  to send.
- Other composer questions keep the action buttons visible as choices scroll.
  Fades show which edges have more content. Token options and slider units
  use registry marks. A symbol alone must have one exact match. Chain,
  package, wallet and position options use the same IDs as composer tags.
  Selection returns the original option ID regardless of artwork. A holding
  binds an owner, network and token. Its amount comes from the matching
  portfolio balance or held receipt leg. Asset choices carry no balance.
  Short choices can use two columns. Longer lists scroll within the panel.
  The normal composer collects written answers and notes on a form, including
  tagged references. Enter and Continue resolve the same pending action.
  An answer that fails is sent again only when the person presses Continue,
  under the same idempotency key. On `action_conflict` or `session_busy` the
  dock reads the chat again first, so an answered question leaves the page.
  Zero and unfinished decimals stay neutral. Invalid amounts show a short
  inline hint. A valid amount shows an approximate USD value only when the
  portfolio has a price for one matching asset. Amount and split sliders
  snap to nearby presets during pointer drags. Keyboard steps stay free.
  The slider keeps a consistent decimal width. Focus or hover reveals the
  full preset value, which is also the value submitted. Typed amounts retain
  their precision. Stop remains available while composing a written answer.
  A resolved question does not imply a pending wallet signature.
  Written replies include a valid selection when present and omit invalid
  or zero token amounts.
  Ordinary chat drafts stay separate. Skipping rejects the whole form.
- Copying a sent message or selecting part of it keeps complete tags available
  when pasting in another chat in the same frame and account. The clipboard
  carries visible text and an opaque marker. The composer ignores pasted
  formatting and checks wallet, package, chain and agent tags against the
  current picker. Other apps receive the readable text.

## Layout Behavior

`AomiSheet` has three sizes: small (422px, the default), medium (600px, every
Workflows popup and Hidden tokens) and large (800px, Token and Position).
Height follows the content up to a cap. Medium and large fill a phone's screen.
Popup titles stop at two lines and show the rest on hover.

`AomiSheet` blurs the page on the first frame. The dimming color and card
animate separately so the shared container stays opaque. Reduced motion
disables both transitions.

Motion has three lengths, 90, 120 and 150 ms, in `design-tokens.css`.
`DURATION` in `ui/aomi/motion.tsx` repeats them for animations started from
script. The marker of a tab, segment or nav list travels by transform alone.
The card tabs of the portfolio keep both lists mounted and hide one.

When the reader scrolls up, automatic trace folds leave the thread scroll position under the reader’s control.

- The default layout shows the thread list sidebar unless `showSidebar={false}` is passed.
- Wallet controls can live in the sidebar header, sidebar footer, or be hidden entirely.
- The public widget receives its BFF `apiUrl` explicitly. Lower-level
  `AomiFrame` composition may use `backendUrl`.

## Supporting UI Surfaces

- Assistant UI primitives such as the thread list, message thread, and tool fallbacks live under `packages/widget/src/components/assistant-ui/`.
- The control surface lives under `packages/widget/src/components/control-bar/`.
- The registry package also exports themed CSS and individual component entrypoints for consumers that do not want the default frame layout.

## Host-specific policy

Shared UI does not mean identical host policy. Portal integrates first-party
cookies, URL handoffs, BFF routes, and cookie-owned guest recovery. The public
cross-origin widget establishes an origin-bound widget session and does not
persist an anonymous guest thread by default. Keep those policies with their
hosts while reusing the same presentation and interaction implementation.

## Related Topics

- [client-runtime/facts/react-runtime.md](../../client-runtime/facts/react-runtime.md)
- [auth/facts/wallet-kit.md](../../auth/facts/wallet-kit.md)
- [apps/facts/app-surfaces.md](../../apps/facts/app-surfaces.md)

The sign page links broadcast transaction hashes to supported explorers while confirmation is pending and after it is indexed. It shows **Retrying…** while an approved hosted commit reports a signing failure. A paymaster failure identifies gas sponsorship as the blocked step. Its result names the outcome (“1 of 2 transactions confirmed” for a batch that stopped), then each transaction with its state and explorer link, what moved, the wallet and the network fee once.

When a wallet rule refuses an approval, the parked-commit card shows the rule's message. If the refusal carries `rule.allow`, the card offers **Allow this**, which files that change on the owner's rules route (`aomi.account.policy.change`) and opens Settings, where the owner approves it; otherwise it offers **Open wallet settings**.

The Portal's `/sign/:ref` page reads the commit and loads the review sheet's code, Approve step included (`preloadCommitSignPanel`), while the session restores, so the review renders when the commit arrives.

## Guest conversation layout

Portal home (`/`) is the ordinary home. The guided layout opens only at
`/start`, for visitors and guests. A conversation started there carries
`?onboarding=1` on its thread link. New chat, sign-in and sign-out go to `/`.
Unmarked threads, agent links and signed-in accounts use the ordinary vertical
transcript. The flag selects presentation only.

The Edge (`apps/edge/src/portal/start.ts`) decides who reaches `/start`. A
browser it knows gets a 302 to `/` with the query kept. A browser it does not
know gets a 302 from `/` to `/start` when the page load has no query or only
campaign tags: `utm_*` and ad click IDs such as `gclid`. Any other query keeps
the ordinary home. It knows a browser by any Better Auth session cookie, whether or not the session is still valid, or
by `aomi-seen` (`__Host-` prefixed on HTTPS, `HttpOnly`, value `1`, 400 days,
renewed on every page load). The Edge sets `aomi-seen` when a response starts a
session, which covers sign-in and a guest's first message, and when the page
posts to `/start`. The page does that when someone leaves onboarding, opens
sign-in there, or arrives with a wallet that reconnects by itself. The Edge
can't see that wallet, so the page also takes that visitor home. A wallet
connected during onboarding keeps them there. The mark survives sign-out.
`/start?show=1` skips the check and opens the guided page for a signed-in account too.

Portal slides two rows of prompts across the signed-in welcome screen with `aui-suggestions-marquee`, which embeds can use too. They pause under the pointer and wrap in place for keyboard focus and reduced motion.

Tabs announce session changes without credentials and re-read their cookie
on activation. A confirmed sign-out replaces the URL with home. Guest and
user identifiers belong to separate namespaces. On sign-in the runtime closes
guest sessions and checks the signed-in thread list before reopening a linked
guest conversation. It never submits a message on the user's behalf. A question
the guest left open in that conversation is stopped once the account loads it.
Choosing a wallet to sign in is allowed while only a question is open. It is
refused beside an open approval, and in a signed-in account beside either.

The opening is page zero. Each user message and settled user-input decision
adds a page. Incomplete form fields, assistant streaming and tool revisions
stay on the same page. Paging projects the existing assistant-ui messages and
action history. Back and forward never send a message. The composer remains
available when suggestions fail.

Simple single-choice questions and amounts use the guided page.
Their exact drafts and responses still belong to the question dock. The
question can carry facts and readings on its user-input request. They stay
with that revision and reappear on its history page. The result page reads
the optional `onboarding` block from the completed assistant message. Both
paths resolve evidence within their own block. Only complete role sets drive a
relationship. An answer falls back to the pearl over one reading, or to the pearl
alone without one, and a question to no picture. That number shows its name, and
its time stays in the disclosure. Readings keep
their units, times and sources in a disclosure, in plain words
(`frame/guided/words.ts`). The backend names each subject. A raw id is left out,
and two rates get no picture unless both have a name.
On a phone the sign-in button of a result stays above the composer. In a wide
window under 60rem high, Back moves into the bar and the result closes its gaps.
A result has up
to two facts, and with none its headline, picture and button stay. An invalid
summary leaves the ordinary answer available. Messages without a block keep their
ordinary Markdown and the `{{offer_sign_in}}` invitation.

A structured result has one primary action. A guest action sends a fixed
read-only follow-up on click, never the action's label, target or amount.
When a guest's latest answer names no concrete next step, that action is
“Sign up to continue”, which opens the sign-in picker and sends nothing.
Guest invitations show all available sign-in methods even when external
wallets are connected. A wallet identity conflict returns the guest to that
choice with a prompt to try another wallet or sign-in method.
“Use Aomi in your agent” stands beside every “Sign up to continue” that follows
an answer, and not beside “Sign in and check my …” or the used-up allowance. It
opens a drawer (`frame/agent-setup.tsx`) with one row per company, its apps, and
how to add Aomi: MCP, or a skill prompt where the app can follow one. The
drawer repeats the guest’s last question to paste and sends nothing itself. App
names, steps and addresses live in `account/connections/ai-apps.ts`, which
Settings › Connections reads too. The MCP address follows the environment.
On an earlier page “Continue” only turns to the next page.
A verified swap or lending option can invite sign-in for an account-specific
next step. After sign-in, “Continue” sends a fixed swap or lending request on
click. The page never shows the text of these requests.
Only an `inspect` action for positions, loans or balances can offer “Sign in
and check my …”.
This explicit tap authorizes one request on the original thread and reply after
the picker verifies the account and the thread is restored. The permission
expires after five minutes and is never persisted. Cancelling, changing
threads or owners, and an unrelated login cannot trigger it. Without a verified
handoff the user can still tap “Check now” after signing in.
A trailing Markdown sign-in marker cannot add a second invitation. “Back to home” returns to page zero in the same
thread, even when the agent omitted follow-ups. Only the newest completed
answer can send or sign in. Signing in never changes market limits.

Portal fetches public ideas from `GET /api/onboarding` without credentials.
It returns the stored batch and starts no research. A cron on the Edge Worker
(`triggers` in `apps/edge/wrangler.jsonc`) runs every 20 minutes and researches a
batch when the stored one is at least 50 minutes old. It signs in its own guest
and sends one ordinary turn to `aomi/main` through `/v1/agent/chat`. The agent words a
question and points at a story, a tool, an asset and a field. Edge prints the
story's own headline and the figure (`apps/edge/src/portal/opening-cards.ts`). It takes the value, unit,
source and time from the one record that names the asset, in a successful
result the host attributes to a package. Tool arguments, web pages and
`run_code` never back a figure. A bare rate is
shown as the host printed it, with its sign, precision and period, or not at all.
The time is the source's own. A result without one backs no card. The story must be a search result from the last two days
about the same asset. A card that fails any of this is dropped.

One batch per environment is stored in the `EDGE_CACHE` KV namespace, and a
successful run replaces it. A failed run leaves it in place. Edge leaves out each
card six hours after its original reading or 48 hours after publication,
whichever comes first. Source times stay unchanged and `expiresAt` marks the
first remaining expiry. With no card left Edge returns the figures alone, and the Portal still asks for stories once more. With no figure either, or no namespace bound, Edge returns 503. `EDGE_CACHE_ID` names the namespace at deploy. Without it the deploy warns
and turns the cron off. Responses use `no-store`.

The dial shows the whole batch, with one of the
Portal's fixed questions after each story (`QUESTIONS` in
`apps/portal/src/components/shell/use-onboarding.ts`). Each fixed question has one
line under its headline, and a tap sends only the question. The line is a live
figure with its source, or a fixed phrase for what the answer looks at while
there is no current figure. The same cron reads the figures from public
endpoints without a key or a model (`apps/edge/src/portal/opening-figures.ts`), on
every run, whatever happens to the stories. They have their own entry in
`EDGE_CACHE`. A source that fails loses only its own lines, once their last figures
are two hours old. The page drops a figure at the same age. A new
batch arrives by itself when the old one ends. It waits until the visitor has stopped turning the
dial. A card the visitor turned to or opened stays in front while the new list
still holds it. Otherwise the first story does. A card links to its story. Beside the top, a
headline takes three lines at most, ends at a whole word and keeps its figure. The panel also lists editable starters for
perpetuals, prediction markets, lending and spot. While stories load or after they
fail, the dial holds the fixed questions alone. Without live
figures a short note follows the question's own line when the stories are slow, and
“Try again” once they have failed. The composer's list always has both. A host without
questions of its own shows the starters there, under one title. After 15 seconds it
says that loading failed, or that the stories are taking a while. The Portal
tries once more by itself, after 10 seconds.
Selecting a starter fills the composer without sending a request.

For a neutral price direction question the opening agent can request a local
first question with `askView: true`. Edge appends “Ask my view first, then help me
decide.” to the linked story’s question. On an empty guided thread, the widget
shows the question without that invitation. Back sends nothing. Choosing a
view, asking for Help or skipping sends one visible message with the question,
story, figure and response, omitting the invitation. Free text remains
independent. Other cards send their question and sources directly. Only the
visitor chooses a direction and amount. The marker stays on the page and
never enters the session. A quote still requires a fresh venue read.

The frame sets `userState.ext.onboarding` for guest turns. If an account adds
a useful next step, a completed answer may end with a separate
`{{offer_sign_in}}` paragraph. “Sign up to continue” opens the wallet picker
even when the conversation contains no amount or quote. Up to two prompt lines
above the marker offer alternatives. The frame ignores any label in the marker.
Only the latest actionable reply can show the invitation. “Keep exploring”
dismisses it for the current thread.

Ordinary sign-in sends nothing. A Markdown invitation can then show “Continue”.
A click sends a fixed read-only request (`CONTINUE_REQUEST` in
`frame/onboarding.tsx`) without adding agent text.
The client sets `userState.ext.onboardingContinue` for that submission alone.
It cannot steer a running turn or fall back to a normal composer send on failure.

When the latest answer's turn has a successful Solana `swap_quote` and a signed-in
account has no Solana wallet, one button, “Connect a Solana wallet”, replaces the
answer's other primary button. It opens the wallet picker and sends nothing.
Linked, Privy and agent wallets count even when this browser can't sign with them. A
connected wallet whose signature was declined does not. Once the account has a
Solana wallet, “Continue” sends `CONTINUE_REQUEST` on click.

A guest's `select` question gets
"Help me decide" from the question dock when the agent left it out.
A later choice replaces the dock’s Help request. A typed answer replaces
the agent’s Help option and preserves any ordinary choice as context.
The marker grants no permissions. The service owns the guest allowance. There is no page-count gate.
When the allowance can’t cover the next step, before a turn or during one, the page
says so and offers “Sign in”, which sends nothing. It promises no credits, because an
account the guest already has may have none left.

The guest composer (`composer/guest-questions.tsx`) is one pill with an arrow and
no placeholder, except where a pending question has its own. A click or Tab into
it opens a panel of other questions above it: the cards on the dial, then the
starters. It leaves out the story on the page and questions already asked, and
“More questions” comes last. It goes away once every question is shown. “Try again”
is the last row only after stories failed to load. A new batch arrives with the
panel open and the typed text kept. The
panel scrolls inside and stays clear of the story above it. Focus moved by the page does not open it. A choice,
sending, Escape or focus elsewhere closes it. Where the open panel would cut the
stories beside the headline, they fade until it closes.

A picked question only fills the composer. It stays a new question, edited or
not, until it is sent or dropped. It never answers a pending question or joins
running research. Sending it stops an open turn, waits for that turn to end, then
starts a turn of its own in the same chat. If Stop fails, nothing is sent. The
person’s earlier words are set aside and the X brings them back. Typed text still
answers the pending question or follows up on the running turn.

The line under the pill is the copyright notice. Its year comes from the
visitor’s clock, so server HTML leaves the text out. It is small and
grey on the first page’s pearl and pale on the blue pages, quiet on purpose, and hides on screens under 34rem high.
The host can put a line of its own there (`notice`), at full strength and also
over the keys. Portal asks about cookies in it.
A refusal that stays until a message is sent also shows there, not as a toast.

The server allows a guest one open turn across all chats. When it refuses a send
for that reason (`session_busy`) and the page has the guest’s other chat loaded
with only a question waiting, it stops that turn and sends again. A turn that is
still working is left alone, and the refusal shows.

An arrow named “Back” sits above the words, on their left edge, on every page
after the first and on an opened story. It goes one page back and sends nothing.
“Latest” beside it returns to the newest page. On the first page it stands alone.

Guest mode hides the sidebar, regular toolbar and activity panel. The logo,
sign-in button and composer stay in place as the visitor moves through the
thread. A horizontal swipe or the left and right arrow keys step through
history outside text entry and interactive controls. One page shows one
exchange.

The visitor's question is the page's heading, on one left edge with Back, the
trace and the answer. It keeps its place from the wait to the result, a stop, a
failure, a pending question and a reload. Copy and Edit sit behind it and show
under the pointer or keyboard focus, always on touch. A question sent from a
story shows the story and its figure as a note.
When one of our buttons sent a fixed request, a guest reads the button's words
instead, and still does after signing in (`fixedRequestLabel` in
`frame/guided-next.tsx`). Only the exact request text counts, and the answer that
offered the button supplies its name, so it works after a reload. A read that
waited for a sign-in is named “Continue”, like the button that sends it. The sent
and stored text stay the same, and Edit is not offered. Text a person wrote shows
as it was sent.

While Aomi works, a guest sees the ordinary `WorkingTrace` in the words column
of `GuidedWorking` (`frame/guided/working.tsx`), beside a track with one pearl per
finished step. Beside few words the pearl stands close and level with them, and
settles in the middle of its room as the trace grows. A long trace scrolls under
its first line. In one column the pearl gets smaller to stay above the message
box, and leaves when there is no room (`keepClear` in `frame/guided/canvas.ts`).
The same trace folds to that line when a guest is asked
something, and for the answer even while the guest reads a step. Focus inside
moves to the line, which opens the trace again. The last text Aomi wrote since the
previous answer leaves the trace and stands above the question (`GuidedAdvice`). It
is cut to 3 to 5 lines by the page's size, and “Read more” opens it in place. For a guest a step opens
only to fields the host decoded, never to raw arguments or results.

On a wide page a pending question goes on in the words column, with its hint and
buttons, and the choices stand where an answer has its picture. Up to four
choices with short words are keys on a keyboard. Five are keys only on a page at
least 1040px wide and 700px high (`useRoomy`). Assets are keys too, without their
icon. A second line names the chain when it tells two of them apart (`guidedKeys` in
`composer/question/options.tsx`). Choices that belong to a wallet stay in the
question dock. Without rates, other choices are
a list. On a narrow page they share one column and `useRoomLeft`
(`frame/guided/index.tsx`) sizes the choices to the height above the message box. If the smallest still do not fit,
the page starts scrolled to the choices and buttons. The pearl among the keys
fades before it reaches the message box, and the copyright line is hidden while
keys are drawn.

An amount is typed on keys (`frame/guided/keypad.tsx`, drawn by
`frame/guided/pad.ts`). From 1040px wide and 560px high, two rows stand in a
keyboard that runs to the horizon. Narrower pages from 620px high have a phone's
order of keys on open ground. Lower pages have two rows of plain keys. The last
key submits, so there is no Continue button. The computer's own keys work unless
a field has the focus. There is a "." key when the limits need one, or when
there is no limit. The message box is not on this page. "Write instead", beside
Skip, brings it back. Skip and Back work without it. The guest's own words and
the trace are there for screen readers, and show when the keyboard focus gets to
them.
The pearl stands behind the keys, and its area follows the amount up to the
limit (`moon`). Without a limit it grows more slowly the larger the amount is.
It keeps clear of the words and links at every size. Advice stands in the top
left corner, or over the question in one column. It is cut shorter here, and
scrolls when it is open.

`GuidedStage` (`frame/guided/stage.tsx`) keeps the sky and pearl on screen
across the story dial, waiting screen, questions and results. With reduced
motion, the canvas switches scenes in one frame. Guided illustrations use
structured readings. Interactive charts in replies still use the shared
chat renderers. When `portfolio_read` reads a public wallet for a guest,
the widget watches it in memory to enrich form options.
