# @aomi-labs/react

## 2.0.16

- Send the browser's time zone with each turn when a host sets `<ExtUserProvider includeDeviceTimeZone>`. Off by default.

## 2.0.15

- Wait for the host to confirm a session before loading saved chats. Hosts that omit session readiness still use wallet connectivity.
- Clear a chat's Working start time when its turn ends in the background or a new turn begins.

## 2.0.1

- Keep agent access refusals visible with the draft and explain when the current site is blocked.

## 2.0.0

### Major Changes

Built on `@aomi-labs/client` 2.0, with the same backend requirements.

- On `AomiRuntimeProvider` and `ControlContextProvider`, replace `applicationId` with `agent="publisher/name"`.
- `usePrivateApps` and its tab-local private agent key store are removed (nothing writes to them), and `useAppSecrets` is removed from the package entry.
- Thread control has no Auto/Direct mode: `AgentMode`, `ThreadControlState.agentMode`, `getCurrentThreadAgentMode` and `onAgentModeSelect` are removed. A thread's `agent` names its target and `null` talks to `aomi/main`; `onAgentTargetSelect(target)` takes no options and `onAgentTargetSelect({})` returns to `aomi/main`. A mode saved by an older version (`aomi_agent_mode`) is dropped on first load.
- `TaskRunState.app` is `TaskRunState.agent`, the delegated agent's `publisher/name`. Task events replayed from older threads (`app`, with `default` for main) read as the same agent, `default` as `aomi/main`.

### Patch Changes

- A rate-limited send ends without a pending turn and keeps the refusal visible with the draft; saved scroll positions restore after a partial transcript grows.
- The mobile sidebar closes when a chat is chosen; archiving the open chat moves to an empty chat at once.

## 1.1.0

### Minor Changes

- 0e96552: A message sent while a turn is working joins that turn. `Session.steer` posts it to `/v1/agent/chat/{sessionId}/steer` and resolves `false` when no turn is running. Portal and the embedded chat keep Send available during a run and split the working trace at the follow-up. The CLI REPL accepts input while a reply streams, and `aomi chat` adds to a running request.

### Patch Changes

- Only a `payment_required` 402 opens the out-of-funds modal. A `builder_debt` 402 says the Agent is temporarily unavailable until its builder adds funds, and other 402 codes show "Agent unavailable". A rate-limited guest sign-in (429) throws `GuestSignInError` with `retryAfterSeconds`, ends the pending send instead of leaving the thinking indicator running, and shows "Too many requests" with the wait. The Coinbase Wallet and Base Account connectors pass `preference.telemetry: false`, so the SDKs no longer load Coinbase's analytics script from cca-lite.coinbase.com.
- b08e7a9: Out of funds, the widget opens Add funds checkout in place instead of linking to Chat on another origin, so embedded hosts' visitors top up without leaving the page. A `builder_debt` refusal shows "Agent paused" instead of asking the user to pay, since their own balance can't fix it.
- A send that never started now ends at once. A 503 `agent_loading` and a failed guest session check no longer leave the thinking indicator and Stop running. The composer gets the message back and a notice says what happened. A failed guest session check is a `GuestSignInError`. The new notices read "Agent starting" and "Agent not available" for a 403 or 404 on a Direct Agent. In a Direct-only widget the composer keeps a failed message's text: its editor no longer clears the restored draft when it remounts. A finished working trace with a failed step shows a warning and the failed count in its header.
- Updated dependencies
- Updated dependencies
- Updated dependencies [0e96552]
- Updated dependencies
  - @aomi-labs/client@1.1.0

## 1.0.1

### Patch Changes

- Updated dependencies
  - @aomi-labs/client@1.0.1

## 1.0.0

### Major Changes

- 665e1dc: Cut over to owner-scoped funding events and one Card / USDC checkout for account and builder credits. Remove top-up and purchase APIs, end-user BYOK options and funding headers. Consumers must upgrade with the backend; no compatibility adapters are provided.

  Builder grants specify canonical model coverage. Agent metadata carries fundedModelOnly and sponsoredModelIds inline. Hosting charges debit builder credits, separately from personal Chat credits.

  Use the generated CreditBalance and CreditLedger contracts. credits.get() returns only the balance; load history with credits.ledger(). Remove AomiCreditPosition/AomiCreditActivity and export CreditBalance, CreditLedger and CreditLedgerEntry. The shared checkout component is CreditCheckoutDialog.

### Minor Changes

- e7d4c1e: Agent wallets: `AomiRuntimeApi` exposes `activeWallet` and `setThreadWallet(id)`, and the user state carries `wallet_pick`, `wallet_presence` and `active_wallet`. `ThreadMetadata` carries `origin` and `awaitingApproval`; chats started in Telegram stay off the list. Display resources `account-wallets`, `wallet-balance` and `connections`.
- bb9e018: Accept an `account` prop on the runtime provider and keep display persistence per backend, Agent and account.
- e008a8d: `AomiRuntimeProvider` takes `aomi` or makes one; the display cache's `apiClient` is now `aomi`; `ControlContextProvider` takes `aomi`. `CONTEXT_STEP_TOOL` and `ContextStep` come from `@aomi-labs/client/trace`. React no longer re-exports `AomiClient`, the wallet helpers and types (import them from `@aomi-labs/client`), `cn` (from `@aomi-labs/widget`) or `formatAddress` (use `shortAddress` from `@aomi-labs/client`).
- Clean cutover of the TypeScript reform. Remove legacy widget exports, subpaths,
  auth props and the SDK wallet option; use signer and curated widget entries.
  Remove CLI command aliases and old state migration. Keep saved OAuth device
  identity and isolate interactive conversation transitions. Build APIs use
  /api/build, with one deployments route family. The Build sandbox signer is
  aomi-build with BUILD_SERVICE_PRIVATE_KEY; Edge remains a separate identity.

### Patch Changes

- ea42447: Builders manage a private Agent's key from Build: `BackendClient.getBuilderAgentKey` shows the current key and `regenerateBuilderAgentKey` issues a new one, revoking the old. The Agent key input and the "Agent key required" notice now point people to the key the Agent's builder shared.
- b35b714: Prefer GPT-6.1 Sol for new and Auto threads when the backend offers it, preserving manual model selections and existing fallbacks.
- 82be57d: The account chip asks to sign in (or shows "Signing in…") instead of showing a connected wallet that has not signed in. @-mention tags and explorer links sit on the text baseline. Chat titles drop the mention markers. The working trace no longer shows a commit hand-off card; the activity panel shows signing.
- Updated dependencies [665e1dc]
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
- Updated dependencies [ae50dbc]
- Updated dependencies
  - @aomi-labs/client@1.0.0

## 0.9.2

- Prefer GPT-6.1 Terra for Auto when the backend offers it, preserving manual selections and the existing fallbacks.

## 0.9.1

- Use the backend model catalog without adding app-sponsored supplier routes to the general picker. Recover saved supplier selections as the same manual model in the current catalog, preserving the backend's provider routing and the default-model Auto setting.

## 0.8.5

- Publish under the MIT license, with a `repository` link so npm can show build provenance.

## 0.8.2

- Prefer GPT-6.1 Sol for new and Auto threads when available, preserving manual selections and existing fallback models.

## 0.8.1

- Project context compaction events into the message runtime.

## 0.8.0

- Add per-account display caching, controlled thread selection, draft preservation and shared query transport.
- Replace guest transports on wallet sign-in without losing unsent drafts; re-admit expired guests once on a fresh conversation without carrying old history or actions.
- Refresh stale profile and ACL display data on focus, and credits after admitted replies settle, with account and operation ownership fences.
- Keep API credentials in memory by default with an explicit scoped session-storage option.
- Expose stable frame runtime integration without restarting chat during wallet-provider initialization.
