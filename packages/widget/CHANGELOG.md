# @aomi-labs/widget

## 6.0.70

- Draw the Portfolio page's loading state in the shape of the page: its tabs, token cards and position cards sit where the real ones land, so nothing jumps when they arrive.
- Offer Claim on a rewards position, such as one from Merkl.
- Say "Not priced" once on a position without a price.

## 6.0.69

- Rework the token and position popups. Each starts with what the holding is worth and what it earns or costs, then shows what matters for its kind: a vault's yield over time and what it lends against, a loan's health and rates, a pool's price range, a claim's dates, a trade's funding. The perp calculator is gone.
- Rework the workflow, schedule and run popups. A workflow's description sits under its title, with the run that waits for you, its schedules and its last runs below. Runs say what they found or why they failed, and a schedule shows its last and next check and its latest result.
- Say the outcome first after signing: what was sent and received, the network fee your wallet paid, and that no tokens moved when that is certain.
- Show the icon Aomi picked for a workflow.

## 6.0.68

- Give wallet buttons stable test IDs by network family and provider so changing a label or badge keeps sign-in journeys working.

## 6.0.67

- List every wallet in Settings › Account the same way, on one line: its name, what it is, whether it is connected or signed in, and its address on EVM and SVM. A green dot marks the address Aomi uses, a grey one the rest. Clicking a wallet opens Manage, which now holds connecting, signing out and removing it; the "…" menu is gone.
- Pick the wallet Aomi uses from the strip at the top. Its list lines up, shows each address and the step a wallet needs first, and gains a search past six wallets.
- Make Receive smaller, with network logos instead of names, and keep its size when switching between EVM and SVM. In dark mode its QR code sits on white, which more scanners can read.
- Show the account's real connections under "Who can use it" for an exchange's trading key. Old sign-ins showed there by their raw id.

## 6.0.66

- Show the agent a chat is locked to with its own logo or round mark, first in the composer. The generic window icon is gone, in the "@" list and in sent messages too. An empty chat opens with the agent's mark and name and invites a message to it.
- Show the logo of a private package that only the open chat's agent may use.
- Keep a tag asked for while a chat is still starting. It was lost when the chat replaced its message box.
- Make the star on a finished answer's logo smaller, so it sits closer to the size of the small ring it grows from.

## 6.0.65

- Give popups three sizes. Token and position details use two columns on a computer, with a taller price chart and nothing behind tabs. On a phone they keep their tabs. Workflows and Hidden tokens are wider and fill a phone's screen.
- Show a schedule's timing beside its status and its prompt once, cut to three lines with Show all. Scripts open in full, and the instructions box starts taller and grows as you type.
- Cut long popup titles to two lines. Wider popups put their buttons at the right.

## 6.0.64

- Open the Library in another chat at once: the packages already loaded for the account show while that chat's own list refreshes. The extra package read at startup is gone, since the open chat already makes its own.
- Give the Library a loading state in the shape of the loaded page, with the networks and the details panel in place, so nothing moves when the packages arrive.

## 6.0.63

- Show token logos in the "$" list again. They had lost their size there and stayed invisible.
- Show logos sooner when tagging with "$" or "@". Common tokens load when the composer is focused and package logos when "@" opens. A logo still on its way shows a faint disc instead of an empty space, and a bare "$" lists its tokens without a pause.

## 6.0.62

- Show a vault position's deposit once. The rows that repeated it as vault shares and a share price are gone; for a vault token we have no name for, they showed a raw address.

## 6.0.60

- Answer a typed question straight from the composer: the cursor is already in it, Stop turns into Send as you write, and Skip sits beside the title. The Skip and Continue row between the question and the input is gone. Questions with choices, amounts or splits keep their buttons.

## 6.0.59

- List sign-in wallets by network: EVM networks, then Solana, each under its networks' logos. A wallet with both, such as Phantom, is in both lists and connects straight from there; the screen that asked for a network is gone.
- Sway the small ring of the Aomi mark at one calm pace while Aomi works, instead of a lap for each step.
- Change the closed line of a group of steps at most once a second. Failures and the opened list show at once.

## 6.0.58

- Use one set of controls, menus, popups, tables and motion across Chat, Portfolio, Workflows, Library and Settings.
- Say each title once: page titles are 24px and no heading repeats them. Workflows has its title over its content and, before anything is saved, only the templates.
- Show how a turn is going in the Aomi mark alone, in one colour: a lap for each step, half full to sign, a question mark, a star when the work succeeded and a broken ring when it failed. It replaces the small eclipse and star beside the words.
- Give the sidebar of Chat and Build warm, evenly spaced rows with the title at the left and icons at the right.
- Show work as short steps grouped by helper, with "Finished" at the end, and lead with failed signatures, failed saves and sent transactions that failed.
- Open signing on the transaction, name the network of each transaction and leave a limited approval to its own row instead of a warning box.

## 6.0.57

- Match the Design Atlas registry. Every button uses one round, borderless shape and hover only changes the fill. Pills lose their borders. Page and panel titles are larger and tighter, and text no longer uses `antialiased`.
- Show a small eclipse while Aomi works and a star when a run succeeds. Workflows has one icon everywhere.
- Offer a white Reject beside Send, and a solid "Reject request" alone when a request can never be sent. Show warning text on review cards and say an expired quote once.
- Simplify the account menu to one list, group mentions correctly for screen readers and remove the lines beside chat dates.
- Mark the selected amount and network with a check when adding credits.
- Say "Finished" instead of "Worked it out" when a step failed or a transaction was not confirmed. Announce the account menu as a panel of buttons.

## 6.0.56

- Resolve reply references in captions and visual fallbacks. Keep the Working timer across the first chat transition, show grouped results in full and retry delayed provider credentials.
- Name the owner of a missing holding when the reference uses a wallet address.

## 6.0.49

- Show liquidity price bands, token mix and vault shares in the portfolio. Show perpetual direction, leverage, size, net P&L and distance to liquidation. Perpetual positions contribute their quoted equity to net worth.

## 6.0.48

- Clarify fixed trade approvals and wallet signatures when connecting an app.

## 6.0.44

- Keep Scheduled visible before sign-in and show it alongside Portfolio in the chat frame.

## 6.0.43

- Allow repeated mentions of the same token, position, wallet or agent.
- Show each delegated task as a compact, independently expandable trace row with simulation amounts when available.
- Keep holdings titles visible and offer Continue after interrupted work.

## 6.0.2

- Show release verification and what an unverified package can do before it turns on in the Library.
- Show family-wide package support and include those packages in each matching network filter.

## 6.0.1

- Show persistent agent refusal notices in embedded chats.

## 6.0.0

### Major Changes

Built on `@aomi-labs/client` 2.0, with the same backend requirements (`aomi.chat` by default, `ask_mode`, the `/policy` routes).

- Replace the numeric `applicationId` prop on `AomiWidget` with `agent="publisher/name"`. Omitting `agent` selects `aomi/main`.
- `ConnectionLanes` is `ConnectionAskModes`, `useConsentLanes` is `useConsentAskModes`, and `ConsentWallets` takes `startAskMode` (was `startLane`).
- `useConsentAskModes().save` resolves to `{ saved, note? }` instead of a boolean, and saves Instant on a wallet whose admin is a wallet as a policy change.
- In `@aomi-labs/widget/host-composition`, `RuleChangeCard`, `RuleChangePanel` and `RuleChangePanelProps` are `PolicyChangeCard`, `PolicyChangePanel` and `PolicyChangePanelProps`, with no alias.
- The Limits step, its form and the Swig-specific policy helpers are removed; Settings › Policies replaces them.
- `controlBarProps.enabledAgentIds` is removed; it was never read.
- `AomiRoutingConfig` is a list of agents with an optional default: `{ agents?: string[]; defaultAgent?: string }`, replacing `targets` and `defaultMode`. A chat talks to its thread's agent when listed, else `defaultAgent`, else `aomi/main`; the composer offers @ tags only while it talks to `aomi/main`. `AomiRoutingTarget` and `DirectRoutingAgent` are removed. The old shape is not accepted: `{ targets: [{ mode: "auto" }] }` becomes `{}`, and a Direct target `{ targets: [{ mode: "direct", agents: [{ agent }] }], defaultMode: "direct" }` becomes `{ defaultAgent: agent }`.

### Minor Changes

- The Library labels each person’s saved package secrets as “Your secrets”. “Session secrets” identifies values kept in memory for the current session.
- Settings has a Policies tab (`policies`) for every agent wallet's policies and their on-chain enforcement. Each destination in its picker wears its package's icon, as in the Library, else a cube. `SettingsModal` takes `policyFocus` (`PolicyFocus`) to bring one wallet's policy into view.
- `host-composition` exports `ProductSwitcher`, `sidebarRowClass`, `StatusPill`, `ListGroup`, `SectionHeader` and `aomiButton`.
- `TransactionReview` takes `notices`, and the approval card warns when an agent wallet's account would point at new code.
- Library rows offer "Use in chat", "Turn on" and "Connect" in place.
- Para embedded wallets and wallets that list version 1 sign Solana transactions, including v1.

### Patch Changes

- Main wears its mark whether it is named `aomi/main` or `default`, in traces, wallet rows and the agent indicator.
- The working trace shows Working with its time while it runs, waits for a signature in the open, and no longer counts failed steps in its header.
- The sign page gives each card of a batch its own progress and sends every leg from one Send. A card's last phase is always "Signed".
- A refused send keeps its draft; the mobile sidebar closes on a chat choice; a hosted signing or sponsorship retry shows on the review.

## 5.1.9

### Patch Changes

- Phone layout pass. Settings and Library open as full-screen pages below 768px, with pill tabs that scroll edge to edge. The chat header keeps every control on screen: the network pill drops its label and controls grow to 36px touch targets. The sidebar sheet is wider, opens faster and keeps clear of the notch and home indicator. Hosts that draw under the status bar set `--aomi-safe-top` and `--aomi-safe-bottom`. No change from 768px up.

## 5.1.8

### Patch Changes

- Run Solana actions on the network Phantom signed in on. When Phantom refuses the selected Solana network at sign-in and signs on another, Aomi switches to that network, so Devnet or Testnet Phantom gets Devnet or Testnet transactions instead of Mainnet ones. No new UI.

## 5.1.7

### Patch Changes

- Wait for native cached messages before completing reader scroll restoration on a first revisit.

## 5.1.6

### Patch Changes

- Restore saved transcript position after initial message layout and close Settings with Escape.

## 5.1.5

### Patch Changes

- Encode the complete EIP-1559 transaction envelope for Para signing so the provider can decode it before review. Preserve the exact prepared transaction and existing review and unknown-outcome safeguards.

## 5.1.4

### Patch Changes

- Show the staged Solana action titles in signing links and the portal sidebar, including saved reviews with generic assembly labels. Compute-budget instructions do not replace the human-readable action name.

## 5.1.3

### Patch Changes

- Signing in or linking a Solana wallet from the wallet sheet works when Phantom is on a different network than Aomi. Phantom won't show a sign-in message whose Chain ID isn't its own network, and wallets don't say which network they're on, so on that refusal the sheet asks again on the next Solana cluster (at most three tries), each time with a fresh nonce bound to that cluster. Any other failure, including the user declining, ends the attempt as before, and a sheet that is closed, restarted, switched to another wallet or unmounted asks no further. Widget wallet-session sign-in is unchanged.

## 5.1.2

### Patch Changes

- Add xStocks and RWA artwork and reuse Jupiter's mark for Jupiter Lend. Library, capability mentions, the picker, and the working trace share the same local icons in both themes.

## 5.1.1

### Patch Changes

- Para embedded wallets sign commit transactions through Para's `signTransaction` with its review callback, and commits use `sign_and_broadcast`: Commit Service stores the signed transaction (nonce pinned) before anything is broadcast. Para's review page opens from a "Review in Para" button, a fresh user gesture, instead of a popup the browser blocks after async work (Para's SDK then waited forever). Signing is bounded; an unfinished signature is reported as not completed, never as a user rejection, and a retry signs the same nonce.

## 5.1.0

### Minor Changes

- 0e96552: A message sent while a turn is working joins that turn. `Session.steer` posts it to `/v1/agent/chat/{sessionId}/steer` and resolves `false` when no turn is running. Portal and the embedded chat keep Send available during a run and split the working trace at the follow-up. The CLI REPL accepts input while a reply streams, and `aomi chat` adds to a running request.

### Patch Changes

- Only a `payment_required` 402 opens the out-of-funds modal. A `builder_debt` 402 says the Agent is temporarily unavailable until its builder adds funds, and other 402 codes show "Agent unavailable". A rate-limited guest sign-in (429) throws `GuestSignInError` with `retryAfterSeconds`, ends the pending send instead of leaving the thinking indicator running, and shows "Too many requests" with the wait. The Coinbase Wallet and Base Account connectors pass `preference.telemetry: false`, so the SDKs no longer load Coinbase's analytics script from cca-lite.coinbase.com.
- b08e7a9: Out of funds, the widget opens Add funds checkout in place instead of linking to Chat on another origin, so embedded hosts' visitors top up without leaving the page. A `builder_debt` refusal shows "Agent paused" instead of asking the user to pay, since their own balance can't fix it.
- Expose explicit live and Stripe sandbox credit funding, show the Base Sepolia payment option, and warn that test payments add spendable credits to the current account balance.
- A send that never started now ends at once. A 503 `agent_loading` and a failed guest session check no longer leave the thinking indicator and Stop running. The composer gets the message back and a notice says what happened. A failed guest session check is a `GuestSignInError`. The new notices read "Agent starting" and "Agent not available" for a 403 or 404 on a Direct Agent. In a Direct-only widget the composer keeps a failed message's text: its editor no longer clears the restored draft when it remounts. A finished working trace with a failed step shows a warning and the failed count in its header.
- Updated dependencies
- Updated dependencies [b08e7a9]
- Updated dependencies
- Updated dependencies [0e96552]
- Updated dependencies
  - @aomi-labs/client@1.1.0
  - @aomi-labs/react@1.1.0

## 5.0.3

### Patch Changes

- Remove discarded EVM and Solana drafts from the activity sidebar, including earlier turns, legacy Jupiter drafts and persisted event replay. Show discard count bubbles in the Working trace.

## 5.0.2

### Patch Changes

- Replace Usage settings with Billing and show dollar balances throughout the account UI. Add a stepped card and USDC checkout with optional wallet selection while preserving existing host wallet integrations.
- Subscribe to billing data only while the payment gate is visible, keeping the closed gate out of ordinary chat updates.

## 5.0.1

### Patch Changes

- Updated dependencies
  - @aomi-labs/client@1.0.1
  - @aomi-labs/react@1.0.1

## 5.0.0

### Major Changes

- 665e1dc: Cut over to owner-scoped funding events and one Card / USDC checkout for account and builder credits. Remove top-up and purchase APIs, end-user BYOK options and funding headers. Consumers must upgrade with the backend; no compatibility adapters are provided.

  Builder grants specify canonical model coverage. Agent metadata carries fundedModelOnly and sponsoredModelIds inline. Hosting charges debit builder credits, separately from personal Chat credits.

  Use the generated CreditBalance and CreditLedger contracts. credits.get() returns only the balance; load history with credits.ledger(). Remove AomiCreditPosition/AomiCreditActivity and export CreditBalance, CreditLedger and CreditLedgerEntry. The shared checkout component is CreditCheckoutDialog.

- Clean cutover of the TypeScript reform. Remove legacy widget exports, subpaths,
  auth props and the SDK wallet option; use signer and curated widget entries.
  Remove CLI command aliases and old state migration. Keep saved OAuth device
  identity and isolate interactive conversation transitions. Build APIs use
  /api/build, with one deployments route family. The Build sandbox signer is
  aomi-build with BUILD_SERVICE_PRIVATE_KEY; Edge remains a separate identity.
- e008a8d: The account shell runs on one `Aomi` and never mints a guest. `ConsentWallets`, `useConsentLanes` and `TelegramLinkPanel` take any `{ account }`. The working trace decodes tool calls with `@aomi-labs/client/trace`, with the same icons and logos. Exports `cn`, which knows the Aomi theme's class names. Removes the deprecated `formatAddress` (use `shortAddress` from `@aomi-labs/client`).

### Minor Changes

- e7d4c1e: Agent wallets in the wallet menu and Settings: create (portal only), rename, pause, archive, deposit (QR) and send. One wallet view (search, kind chips, three rows a page) lists every wallet with each agent wallet's lane (Ask on Aomi, Ask in the client, Instant) on consent, the terminal and Telegram link pages, Settings › Connections and each wallet's "Who can use it"; sign-in wallets show their fixed "Sign in <wallet>". Consent pre-fills a client's lanes and writes nothing when they are unchanged. Sign-in wallets get a Manage sheet (Receive, Rename, who can use it); an address row under a wallet only copies, and the wallet's ⋯ opens with Manage. The sign page puts "Connect <wallet>" in the Submit slot until the signer is connected. Approve in the sidebar and on the sign page (`CommitSignPanel`), which, like send, follows the whole batch. `TelegramLinkPanel` links a Telegram account. Thread rows mark chats started elsewhere (scheduled, MCP/API, CLI/SDK, Telegram, inside an app). Removed: provider-delegated and client-side automatic signing (`usePrivyDelegation`, `PrivyDelegationProvider`).
- da4f7b0: Add an `opening` prop to `AomiFrame.Composer`: while the host opens a saved chat, the thread stays empty instead of showing the new-chat screen. The loading-chat skeleton and its `testIds.skeleton` id are removed; a loading chat now shows nothing until it arrives.
- bb9e018: Add `theme` and `baseUrl` props, load `privyAuth`/`paraAuth` without a provider import, and move host APIs to `./host-composition` and `./frame`. The old main-entry names and `apiUrl` stay as deprecated aliases until 4.0.

### Patch Changes

- 87fccb6: `TRANSACTION_SAFETY_NAMES` gives the guard modes their shared names (Strict, Balanced, Yolo); the widget uses them. The CLI chat screen gains `/guard` and drops `/mode`; chat routes Auto unless `--app` pins an app for a run (`aomi apps use` is gone). `aomi guard` takes strict, balanced or yolo. Concurrent calls that need a wider sign-in share one device approval, and the `/v1` sign-in asks for all the client's scopes.
- b32a534: `modelLabel` moves from the widget into @aomi-labs/client (the widget re-exports it). The CLI chat screen shows model names as the web app does, picks the model and routing from a list, and shows the credits left.
- 391ac57: Allow browser OAuth sessions to retain non-exportable DPoP keys in IndexedDB and restore without interactive authorization. Export the shared account menu, avatar, checkout and widget scope for host composition; support menus below a header control.
- ea42447: Builders manage a private Agent's key from Build: `BackendClient.getBuilderAgentKey` shows the current key and `regenerateBuilderAgentKey` issues a new one, revoking the old. The Agent key input and the "Agent key required" notice now point people to the key the Agent's builder shared.
- b35b714: Prefer GPT-6.1 Sol for new and Auto threads when the backend offers it, preserving manual model selections and existing fallbacks.
- 665e1dc: Offer Aomi credit top-ups as the primary out-of-credit recovery action, with BYOK as an alternative. Allow hosts to open the existing top-up dialog after sign-in.
- 48f464b: The model picker groups routed and dated DeepSeek ids under DeepSeek and hides snapshot suffixes in their labels.
- a487c0a: Embedded widgets show the dividers and gaps between list items again (`divide-*`, `space-*`); the scoped reset no longer overrides them.
- 1f3b6a8: A Privy or Para login that opens another account offers its merge once: a token refresh for the same login no longer mints a second offer. Closing the provider's sign-in modal stops the pending spinner on the wallet row.
- 82be57d: The account chip asks to sign in (or shows "Signing in…") instead of showing a connected wallet that has not signed in. @-mention tags and explorer links sit on the text baseline. Chat titles drop the mention markers. The working trace no longer shows a commit hand-off card; the activity panel shows signing.
- 0cab445: Picking a wallet address that another connected app also lists now keeps it active instead of snapping back. A failed pick shows an error, and the row being switched to shows a pending spinner. Settings stays on screen while Privy or Para loads, and their wallet rows are named by the provider with the login's email after the address.
- Updated dependencies [665e1dc]
- Updated dependencies [e7d4c1e]
- Updated dependencies [e7d4c1e]
- Updated dependencies [87fccb6]
- Updated dependencies [61c8882]
- Updated dependencies [bb9e018]
- Updated dependencies [fd0c2aa]
- Updated dependencies [b32a534]
- Updated dependencies [7a5e7d8]
- Updated dependencies [e008a8d]
- Updated dependencies [7a071dd]
- Updated dependencies [391ac57]
- Updated dependencies [ea42447]
- Updated dependencies [bb9e018]
- Updated dependencies [b35b714]
- Updated dependencies [e008a8d]
- Updated dependencies [ae50dbc]
- Updated dependencies
- Updated dependencies [82be57d]
  - @aomi-labs/client@1.0.0
  - @aomi-labs/react@1.0.0

## 4.0.5

- Use the React runtime's GPT-6.1 Terra preference for Auto, preserving manual selections and the existing fallbacks.

## 4.0.4

- Clarify that Auto uses the default model. Provider routing and fallback remain backend policy for every selected model.

## 3.1.7

- Publish under the MIT license, with a `repository` link so npm can show build provenance.
- Show transactions staged by protocol staging tools (`stage_*`, which return `staged: [records]`) in the working trace and the activity sidebar, with "Stage …" titles. Retired `*_prepare_*` tool names still render in saved threads.

## 3.1.6

- Show transaction history and transaction detail reads in the working trace, with network, transaction, balance-change, and status chips.
- Link transaction-history counterparties to their chain explorers.

## 3.1.2

- Consume the React runtime that prefers GPT-6.1 Sol for new and Auto threads while preserving manual model selections.

## 3.1.1

- Show context compaction progress in the working trace.

## 3.1.0

- Publish the canonical compiled widget with one required agentId prop and browser wallets by default.
- Pin package-controlled pre-1 dependencies to the tested wallet adapter, class utility and icon versions.
- Isolate styles, themes, overlays and notifications per instance; load Para or Privy only through the selected provider island.
- Preserve chat, thread drafts, controlled selection and account state through provider initialization and thread switches.
- Retain the reader's expanded trace on revisits and keep account-menu updates stable when credits resolve.
- Prepare guest auth on composer interaction, share the first send's pending preparation, and keep private profile reads behind a confirmed account.
- Scope browser preferences by backend, Agent and account; keep API keys out of plaintext local storage.
- Include Solana recovery and the default payment signer, and leave backend AA provisioning to explicit hosts.
- `auth={privyAuth(…)}` and `auth={paraAuth(…)}` load their SDK on demand from the main entry; no provider import is needed, and a missing SDK package shows a message inside the widget. Para defaults to PROD.
- Add `theme` and `baseUrl` (`apiUrl` stays as a deprecated alias); accept a numeric `agentId`; show invalid props as a message inside the widget; keep the host's `style.transform`.
- The main entry exports the widget, its types, the auth helpers and `preloadWalletProvider`. Other names stay as deprecated aliases until 4.0; host APIs move to `./host-composition`.
- Deprecate `./aomi-widget`, `./aomi-frame`, `./hooks/*`, `./components/*` and the raw `./themes/*.css` source until 4.0.
