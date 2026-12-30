# @aomi-labs/client

## 5.0.18

- Take funds out of an agent wallet's Swig vault with its owner's wallet (`withdrawVault`) and remove the agent's roles from it (`removeVaultRole`). Agent wallets and their balances list `vaults`.

## 5.0.17

- Type the network fee on a settled commit, a workflow's `icon`, and the transaction counts on scheduled runs.
- Add `aomi.portfolio.positionDetails()`: a position's yield over time, size, fee, manager and backing. Positions gain rates, pool fees, claim dates, margin mode and funding.

## 5.0.16

- Say that an unverified package's own rules can already block a bad call, and do not count as approval yet.

## 5.0.14

- Order replayed events by their turn, and acknowledge an action once.

## 5.0.7

- Expose optional liquidity range and perpetual trade details on portfolio positions.

## 5.0.4

- Preserve the HTTP status on OAuth errors, including failures with an empty response body.

## 5.0.3

- Preserve the order of repeated asset tags sharing a label across sends and edits.

## 5.0.0

- Use the root `Aomi` client for `chat`, `run`, `call` and `tx`. Use `withWallet(wallet)` to pin one agent wallet for conversation and code mode. A turn can contain proposals or existing commits.
- Inspect `builds` or require one result with `singleBuild()`. Choose an explicit payer and USDC ceiling for priced purchases. `retrieve()` returns unsigned transactions, and `commit()` opens a durable CommitHandle.
- Remove the root Pipeline facade and chain transport exports. Portable attestations use `raw.pipeline` and `commits.fromPipeline` for local signing.
- Stop and tool streaming finish with generation, even while the client recovers staged Builds.

## 2.0.3

- Expose package release versions, build provenance and agent package resolutions.
- Expose release capabilities, listing state, running versions and account consent.
- Share the package chain vocabulary, wildcard labels and family matching.

## 2.0.2

- Identify a disallowed embed origin as an agent access error and skip credential refresh.

## 2.0.1

### Major Changes

Upgrade together with the backend that serves `ask_mode` and the `/policy` routes; older clients and backends refuse each other's shapes.

- Chat targets take `{ agent: "publisher/name" }` in place of a numeric `applicationId`. For an agent-specific MCP connection, replace `/v1/apps/{app}/mcp` with `/v1/agents/{agent}/mcp` and encode the full agent name as one path segment (for example `/v1/agents/acme%2Fassistant/mcp`).
- The production host is `https://aomi.chat` and is the default. `chat.aomi.dev` only redirects, and sessions and OAuth tokens it issued no longer verify: upgrade, or pass `baseUrl: "https://aomi.chat"`.
- An agent wallet's lane is its ask mode: the wire field `lane` is `ask_mode` and `AomiLane` is `AomiAskMode`, with the values `ask_aomi`, `ask_client` and `instant` (were `portal` / `here`). `TransactionSafetyMode` is `strict`, `balanced` or `yolo` (was `guarded_only` / `unrestricted`). The old spellings are neither read nor sent.
- `aomi.account.rules` is `aomi.account.policy`, with no alias: `AomiRule*` / `AomiRules*` types are `AomiPolicy*` (`AomiWalletRules` is `AomiWalletPolicies`, `AomiRuleChange` is `AomiPolicyChange`, `AccountRulesTransport` is `AccountPolicyTransport`), `RULES_ERROR_CODES` is `POLICY_ERROR_CODES`, `hasRules` is `hasPolicies` and `ruleKey` is `policyKey`. Wire field names and error codes still say `rules`.
- A wallet's policies are `{ mode, rules, linked_only }` (`whitelist` or `blacklist`); an amount is a total that never resets, with `active_from` / `active_until`. `usage`, `window_ends_at` and `AomiRuleUsage` are removed. Enforcement has one entry per policy and provider, with `next` naming the wallet action `prepare` will ask for; `prepareEnforcement` / `confirmEnforcement` take the policy's `rule` key, and `confirmEnforcement` takes a `signature` for a `typed_data` action.
- `aomi.account.policies` (`AccountPoliciesTransport`) and the Swig-only types `AomiOnchainPolicyProviderCtx`, `AomiBindOnchainPolicy` and `AomiPreparedOnchainPolicy` are removed.
- `aomi.account.packages` writes take `account`, the id of the account the write is for; the server refuses another with `account_changed`.
- `CapabilityKind` drops `skill` (read back as a package), and `ToolChip.attribution` is `"agent"` (was `"app" | "skill"`).
- `TaskStartedEvent` and `TaskPhaseEvent` name their agent in `agent` (was `app`), as its `publisher/name` (`aomi/main` for main, where the backend sent `default`).
- Trace icons say agent: the unbranded agent glyph `app` is `agent-card` and an agent's logo key `app:<brand>` is `agent:<brand>`.
- The old app brand table is removed: `AGENT_CATEGORIES`, `CURATED_AGENT_IDS`, `canonicalAgentId`, `AgentCategoryInfo`, `agentIdentityKey` and `UNTAGGABLE_AGENTS` go, and `AgentInfo` is `{ id, brandId, displayName }`. `resolveAgentIdentity` names an agent by its card's display name, else by its slug's name.
- Solana builds commit like EVM ones: `build.commit()` and `pipeline.svm.commit()` return Commit Service commits, followed with `pipeline.svm.commits(result)`, under `/v1/pipeline/svm/commits/:id`. Commit results are a union tagged by `family`. The `execute_svm` wallet capability is removed.

### Minor Changes

- `wallet(signer)` signs in with SIWS for a Solana signer. `solanaSigner(key, { cluster })` takes a `cluster`, broadcasts on the commit's own cluster and signs v1 transactions (`canSignV1Transaction`). `SvmCluster` replaces `SiwsChainId`, which stays as a deprecated alias for this release.
- `aomi.account.policy.enforce` runs the owner's deploy flow and answers `{ policies, settled, transaction? }`; a step that fails after sending throws `AomiPolicySentError` with the `transaction`. `revise`, `policyOnChain`, `expectedPolicyAction`, `matchPolicyIds` and the policy draft helpers are exported.
- `CommitHandle.members` lists each batch member as its own handle, and `CommitHandle.groupView` is the batch as its card shows it.
- A commit view carries `account_change` when an agent wallet's operation points its own account at new code (EIP-7702).

### Patch Changes

- A rate-limited send ends without leaving a pending turn. Guest sign-in errors on staging name `https://staging.aomi.chat`.

## 1.1.3

### Patch Changes

- Preserve the xStocks brand spelling and RWA acronym in capability labels and working traces.

## 1.1.2

### Patch Changes

- An expired commit whose wallet attempt has a transaction hash saved in the recovery store reports that hash when executed again, so Commit Service can verify it on chain and reconcile the commit. Without a saved hash the commit stays blocked: nothing is sent or signed again.

## 1.1.1

### Patch Changes

- Show the Solana logo on chain chips, including DeFiLlama yield and protocol searches.

## 1.1.0

### Minor Changes

- 0e96552: A message sent while a turn is working joins that turn. `Session.steer` posts it to `/v1/agent/chat/{sessionId}/steer` and resolves `false` when no turn is running. Portal and the embedded chat keep Send available during a run and split the working trace at the follow-up. The CLI REPL accepts input while a reply streams, and `aomi chat` adds to a running request.

### Patch Changes

- Only a `payment_required` 402 opens the out-of-funds modal. A `builder_debt` 402 says the Agent is temporarily unavailable until its builder adds funds, and other 402 codes show "Agent unavailable". A rate-limited guest sign-in (429) throws `GuestSignInError` with `retryAfterSeconds`, ends the pending send instead of leaving the thinking indicator running, and shows "Too many requests" with the wait. The Coinbase Wallet and Base Account connectors pass `preference.telemetry: false`, so the SDKs no longer load Coinbase's analytics script from cca-lite.coinbase.com.
- Expose explicit live and Stripe sandbox credit funding, show the Base Sepolia payment option, and warn that test payments add spendable credits to the current account balance.
- A send that never started now ends at once. A 503 `agent_loading` and a failed guest session check no longer leave the thinking indicator and Stop running. The composer gets the message back and a notice says what happened. A failed guest session check is a `GuestSignInError`. The new notices read "Agent starting" and "Agent not available" for a 403 or 404 on a Direct Agent. In a Direct-only widget the composer keeps a failed message's text: its editor no longer clears the restored draft when it remounts. A finished working trace with a failed step shows a warning and the failed count in its header.

## 1.0.2

### Patch Changes

- Describe EVM and SVM discard calls in the Working trace with a transaction icon and the number of drafts actually discarded; refused calls show failure without a discard count, and unconfirmed discards stay neutral.

## 1.0.1

### Patch Changes

- Complete the unreleased TypeScript clean cutover: remove the obsolete provider-link SDK method and terminal session endpoints, share Build GitHub session signing through `@aomi-labs/account/build-session`, and describe auth ownership as the Edge. Terminal sign-in continues to use OAuth device authorization.

## 1.0.0

### Major Changes

- 665e1dc: Cut over to owner-scoped funding events and one Card / USDC checkout for account and builder credits. Remove top-up and purchase APIs, end-user BYOK options and funding headers. Consumers must upgrade with the backend; no compatibility adapters are provided.

  Builder grants specify canonical model coverage. Agent metadata carries fundedModelOnly and sponsoredModelIds inline. Hosting charges debit builder credits, separately from personal Chat credits.

  Use the generated CreditBalance and CreditLedger contracts. credits.get() returns only the balance; load history with credits.ledger(). Remove AomiCreditPosition/AomiCreditActivity and export CreditBalance, CreditLedger and CreditLedgerEntry. The shared checkout component is CreditCheckoutDialog.

- fd0c2aa: Remove the `aomi` bin from @aomi-labs/client. The command ships in @aomi-labs/cli; install that package instead.

### Minor Changes

- e7d4c1e: Agent wallets and approvals.
  - `client.account.wallets`: `listWallets()` (every wallet the account owns; an agent key carries `agent_wallet_id` and `maker_app`, a browser one `browser_app`), `agentWallets()` (`{pause_all, wallets}`), `createAgentWallet`, `updateAgentWallet` (rename, pause, archive), `agentWalletBalances`, `withdrawAgentWallet`, `pauseAll(paused)` (`PUT /v1/account/pause-all`) and `setThreadWallet(threadId, id)`. Failures are `AomiWalletError`; wallet ids are `w_<id>` (`walletRef`, `parseWalletRef`).
  - `client.account.connections`: list, label (`setConnectionSettings(key, {label?})`), lanes (`setConnectionWallets(key, {wallets: [{id, lane}], agent?, new_app_wallet?: {lane}, ask_only?})`) and disconnect. Every connection sees every wallet; an `AomiLane` says who finishes its trade from an agent wallet: `portal` (you approve on Aomi), `here` (it approves its own) or `instant`. `ask_only` caps every lane at `portal`. `listWallets()` entries carry the caller's `lane`.
  - `client.account.link`: preview, confirm and cancel a one-time link code for a platform account (`previewLink("telegram", code)`; `LinkError`, `isLinkCode`).
  - `aomi.commits.get(ref)` opens a commit without a thread (`CommitHandle`: `view`, `review`, `refresh()`, `sign()`, `approve()`, `reject()`). It loads every member of the commit's batch; `batch` lists them and `settled` says when the whole operation is over. Writes name the reviewed version and digest (`CommitStaleError`); `CommitNotFoundError`, `CommitApprovalForbiddenError`, `CommitExpiredError`, `CommitNotAwaitingApprovalError`.
  - `CommitView` gains the `awaiting_approval` state and `approval`; `CommitRefView` gains `can_approve` and `sign_url`.
  - Removed: client-side automatic signing (`beginPrivyDelegation`, `client_auto`).

- 87fccb6: `TRANSACTION_SAFETY_NAMES` gives the guard modes their shared names (Strict, Balanced, Yolo); the widget uses them. The CLI chat screen gains `/guard` and drops `/mode`; chat routes Auto unless `--app` pins an app for a run (`aomi apps use` is gone). `aomi guard` takes strict, balanced or yolo. Concurrent calls that need a wider sign-in share one device approval, and the `/v1` sign-in asks for all the client's scopes.
- 61c8882: `thread.history()` returns what was said in a thread and its active wallet; `aomi.account.wallets.use(id, { thread })` switches a thread's wallet. The CLI chat screen renders replies as markdown, shows a thread's history when it continues one, adds `/threads` to continue another and `/wallet` to pick the thread's wallet (each described by how it signs), and shows that wallet in the status bar. `aomi wallets` gains a SIGNS column and `aomi threads show` prints a thread.
- bb9e018: Declare `better-auth` as an optional peer for the browser-auth entry.
- b32a534: `modelLabel` moves from the widget into @aomi-labs/client (the widget re-exports it). The CLI chat screen shows model names as the web app does, picks the model and routing from a list, and shows the credits left.
- e008a8d: SDK v2 facade, additive. `new Aomi()` (baseUrl defaults to https://chat.aomi.dev) with `auth: oauth({ clientId, store, onCode, scopes? })`, `bearer(token)` or `wallet(account)` (SIWE with an EVM key, for bots and scripts), `cookieSession` for first-party pages, and `signer: { evm, svm }` (replaces `wallet`). The device flow registers a public client (`clientName`) when no `clientId` is given.
  - `aomi.agent.thread(id?)` → `Thread.send(text)` → `Turn`: await it for `{ state, reply, commits }` (a failed turn rejects with `turn_failed`), iterate `turn.steps({ decode? })`, `turn.interrupt()`. `thread.rename()`, `aomi.agent.threads.list()`; `aomi.agent.run()` answers `reply`.
  - One `Commit` (`CommitHandle`) for EVM and Solana transactions and messages: `kind`, `state`, `signUrl`, `sign()` and `approve()` (at the version you were handed or reviewed), `refresh()`, `settled()` (waits; rejects with `CommitSettleError`; the snapshot is `settlement`).
  - `aomi.pipeline.build(op, args)`, `operations()`, `invoke()` use the default app unless `{ app }` is given, pick EVM or Solana from the operation and fill `topic`; for EVM, `build.commit()` answers a Commit. `aomi.pipeline.skills.list()`.
  - `aomi.account`: `me()`, `wallets.list/balance`, `apps.install/uninstall` and `apps.credentials(name).set/save/clear` (by name or agent id), `guard.get/set` (with `revision`), `statement()`, `logins`, `merge()` (offers and Retry-After are on the error), `keys` (the BYOK and secrets vault, `/v1/account/keys`), `policies` (on-chain Swig policies), `switchTo(ticket)`, SIWE/SIWS nonce and verify, Solana wallet links, `exchangeProviderCredential(c, { newSession })` and `grantDeviceLink()` (a Privy or Para credential for the CLI's one-time device-link code). `aomi.builder.credits`.
  - `AomiError` (`code`, `hint`, `status`) and `isAomiError(e, code?)`. `AccountGraphApiError` messages are the server's message or code.
  - `AomiClient`'s secret methods use `/v1/account/keys`; `AomiClient.resolveAgentKey(key)` and `addAccountAgent(…, { apiKey })`. An `x402` client is kept when there is no signer.
  - Subpaths: `@aomi-labs/client/viem` (`viemSigner`), `@aomi-labs/client/solana` (`solanaSigner`; Solana libraries are now optional peers), `@aomi-labs/client/node` (`fileGrants`), and `@aomi-labs/client/trace`, the React-free trace decoder: `decode(step)` turns a tool call into a title, chips, status and icon key; `traceFromEvents(events)` groups one turn into notes, steps, delegated agents, context steps and folded `read_tool_output` reads. Icons are string keys (`"swap"`, `"simulate"`, `chain:8453`), so each renderer picks its own glyphs. The root entry does not import it.

- 391ac57: Allow browser OAuth sessions to retain non-exportable DPoP keys in IndexedDB and restore without interactive authorization. Export the shared account menu, avatar, checkout and widget scope for host composition; support menus below a header control.
- ae50dbc: `thread.history()` also returns the thread turn by turn (your message, its tool calls, the agent's replies, working time) and takes `{ decode }` like `turn.steps()`. The CLI chat screen shows past turns with their steps, and links are clickable.
- Clean cutover of the TypeScript reform. Remove legacy widget exports, subpaths,
  auth props and the SDK wallet option; use signer and curated widget entries.
  Remove CLI command aliases and old state migration. Keep saved OAuth device
  identity and isolate interactive conversation transitions. Build APIs use
  /api/build, with one deployments route family. The Build sandbox signer is
  aomi-build with BUILD_SERVICE_PRIVATE_KEY; Edge remains a separate identity.

### Patch Changes

- 7a5e7d8: Refreshing an OAuth grant keeps all its scopes. A refresh made for one call used to save a token for only that call's scopes, so the next call needing another scope started a new sign-in.
- 7a071dd: Read simulation step evidence under `result` as well as `execution`, so passed batches no longer render as failed with zero gas.

## 0.10.6

- Report the origin and route for failed guest sign-in, with Portal/BFF recovery guidance for backend-origin 404s and no credential-bearing URL details.

## 0.10.4

- Publish under the MIT license, with a `repository` link so npm can show build provenance.

## 0.10.3

- Read simulation step evidence under `result` as well as `execution`, so passed batches no longer render as failed with zero gas.

## 0.10.1

- Expose typed context budget and compaction events.

## 0.10.0

- Prepare guest sessions on first composer interaction and join preparation before the first send; retain existing cookies and explicit account credentials.
- Fence anonymous conversation requests when renewal returns a different guest identity; keep backend ownership checks authoritative.

- Keep Better Auth core aligned with the auth and OAuth client release so strict fresh npm installs resolve compatible fetch peers.

- Add shared account graph and project transport, structured fetch errors and scoped browser storage.
- Emit stable public UserState declarations and a browser authentication entry; move the CLI to its own package.

## 0.7.5

- Normalize backend-owned Library `feature_catalog` and registration metadata
  while keeping same-name hosted apps distinct by agent ID.

## 0.7.4

- Correct Arc Testnet native-currency metadata to 18 decimals, matching the
  chain RPC and wallet network configuration.

## 0.7.0

Pipeline contract correction and transaction routing surfaces.

### Breaking

- Pipeline Build values are version 2. `EvmStagedBuild`, `EvmSimulatedBuild`,
  `SvmStagedBuild`, and `SvmSimulatedBuild` now carry the server's native
  action records plus `origin`, `expiresAt`, `digest`, and `attestation`.
  Pass the complete value through simulate and commit; do not reconstruct it.
- Removed `EvmStagedAction`, `SvmStagedAction`, `EvmPresentedAction`,
  `SvmPresentedAction`, and `PipelineTransactionReceipt`. Commit results are
  `PipelineEvmCommitResult` / `PipelineSvmCommitResult` with `result` or
  `results` plus `requests`; commit never manufactures a wallet Action.
- `pipeline.evm.stage` rejects a per-call `from`; `pipeline.svm.stage` rejects
  `cluster`/`feePayer` overrides and non-base64 instruction data.
- CLI: `--aa-provider` and `--aa-mode` are rejected. `--aa` and `--eoa` only
  assert the kind of an already-prepared Action; `--eoa` rejects only a
  backend-prepared AA owner authorization and passes ordinary, permit, and
  Solana Actions through.

### Added

- `UserState.route(state, profile)` selects the submitter before a turn: Auto
  with an active delegation defaults to `hosted` (an explicit `venue` stays).
  It never throws; the backend commit gate is the authority.
- `UserState.sameAddress` (case-insensitive EVM, exact SVM).
- `userState.evm.broadcaster` / `userState.svm.broadcaster` (`wallet` |
  `hosted` | `venue`) on the Agent API contract.
- CLI `--solana-public-key` selects an exact SVM account without its key.
- Typed SVM Build actions: `SvmBuildAction` (tagged by `lane`),
  `AssembledSvmInstruction`, `SvmAssembledAccountMeta`; `PipelineActionSummary`
  is a structural interface again.
