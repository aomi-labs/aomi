---
title: Wallet routing
owner: frontend
status: authoritative
area: auth
review_after_days: 30
sources_of_truth:
  - packages/widget/src/wallet/context.tsx
  - packages/widget/src/wallet/composer/wallet-state.ts
  - packages/widget/src/account/use-account-acl.ts
  - packages/client/src/account/agent-wallets.ts
  - packages/widget/src/account/agent-wallets/trading-wallet.tsx
  - packages/widget/src/sidebar/activity/wallet-impact.tsx
  - packages/client/src/user-state/index.ts
  - packages/client/src/session/index.ts
---

# Wallet routing

Portal offers Privy next to external wallets in the wallet picker. The Privy SDK
loads only once chosen. Choosing it does not grant delegation or select an Auto
transaction account. The choice is remembered on this browser. Restore it before
mounting the SDK; a reload must not open login again. A remembered provider that
no longer exists is ignored.

The composer is the account-aware authority for wallet state. It intersects
live transport connections with the account's linked wallets, provider signer
readiness, and one stored selection per account and family. The resulting rows
and operating wallet are consumed directly by the picker, Settings, identity
publication, and signing-policy controls. The registry remains transport-only.

For a signed-in account, an operating wallet must be linked and locally
signable. Embedded wallets additionally require a hydrated provider signer and
an exact server-attested address match. A connected external wallet may remain
unlinked and expose Link, but it is not published to the agent. A connected
embedded address that is not attested is a mismatch and must reauthenticate; it
never falls back to challenge-linking. Linked embedded wallets whose provider
is not mounted remain visible with an explanation and Unlink, but no dead-end
Connect action. Guests may operate connected external wallets only.

Solana v1 signing requires the connected account's Wallet Standard
`solana:signTransaction` feature to support v1. The widget rechecks the
account before prompting and checks the signers and renewed blockhash. For
commits, it passes the wallet's full signed response to Commit Service, which
checks the reviewed instructions, wallet assertions, fee limits and signatures
before broadcast. Other v1 signing actions require the exact requested message.

Selection is stored in localStorage by canonical account id and family. A
valid stored selection wins; temporary unavailability retains it and produces
no operating wallet. A permanently invalid selection is cleared. With no
stored selection, exactly one eligible wallet is selected; multiple eligible
wallets require an explicit choice. Connecting another wallet never takes over,
while an explicit successful Link records that wallet as the selection.

Authorization and bind requests name the exact operating signer. A mode stays pending until the existing backend permit commit
succeeds; no UI availability check replaces backend linked-owner, exact-wallet,
expiry, or version checks.

## Trading connections

The Portal Manage sheet opts in with `agentWallets({includeTrading: true})`.
Its display cache is separate from the default list used for consent and
policies. The public key identifier is `trading.key_address`. The wallet’s
receive address list stays empty.

Agent wallet rows with `trading` metadata show the venue, selected owner,
expiry and connection status. They use a separate Manage sheet. They cannot
be selected as funding accounts, receive addresses or ordinary app wallets.
The Portal connection starts in Ask. Instant requires a confirmation and
applies only to that trading wallet. Disconnect disables local signing.
Until the venue confirms revocation the row links to the venue for recovery.
Open orders and positions remain live. Manage reads them from the owner's
venue account when the sheet opens. It shows an unavailable state if the
venue cannot answer, and disconnect remains available.

![Lighter testnet trading permissions, positions and approval mode for a sample account](trading-wallet.png)

Portfolio filters venue positions by venue and network. The chain in the
opaque key is used for discovery. A new receipt or a status change refreshes
Portfolio, even when an Instant trade arrives already signed. Reading the
same receipt again leaves the current scan in place.

A completed `perpetuals` check marks the signature as a venue action. The
review shows the full host-derived action and keeps the original signable
data available. The card omits the signing domain's chain label because it
can differ from the venue network.

## Widget library 3.0

In `@aomi-labs/widget` 3.0, `AomiWalletKit.identity.address` and
`identity.svmAddress` are the account-aware operating addresses, not the
transport-active addresses. Either is absent when no linked, signable selection exists.
Transport state remains available through `accounts`; canonical UI/domain state
is exposed through `wallets`.
Consumers that fund, quote, prepare, or sign must read `identity.*`, while
connection-management UI should project `wallets`.

Auto-approve (`client_auto`) is caller-side behavior. It is not server Auto and
does not create delegation or enable an agent wallet.

The agent-wallet list includes the maker as `agent` with its ID, name, and
label. Wallets without a maker have `agent: null`.

Changing a signing mode opens an Aomi confirmation dialog with the exact wallet,
current/proposed mode, and permission consequences. **Review change** fetches
the unsigned backend challenge and displays its full EIP-712 JSON (EVM) or
decoded signable message (Solana). **Sign to approve** signs that exact payload
and submits the existing permit; it never regenerates the challenge silently.
Cancel/Escape do not sign or commit. An expired permit or changed policy version
requires another review; repeated confirmation cannot duplicate signing work.

After confirmation, an embedded wallet may sign using its existing session
without another popup. The dialog discloses this explicitly. Aomi does not force
a native provider popup. Ordinary signing is
unchanged. The backend still verifies the signed permit's exact authority,
version, and expiry; the Aomi dialog is not cryptographic proof of user presence.

Authorization (Manual/Auto), submission (Wallet/Hosted/Venue), and execution
(ordinary transaction/AA) are separate. A connected wallet is an identity and
capability, not a promise that it submits every transaction.

Settings selects the exact transaction account. Choosing Auto selects Hosted
before new preparation; an explicit Venue choice for that same account stays
Venue. Already-authorized agent accounts can be selected with **Use for this
session**. This selection is session-local: select it again after a reload.
Network/auth refreshes preserve it; an actual wallet switch or disconnect clears
the prior account's route. A login address is never replaced implicitly
with an agent address.

The shared `ClientSession` boundary refreshes AccountProfile and resolves the
selected account with `UserState.route`. `route` only selects and never blocks
a turn: Auto with an active, unrevoked, unexpired delegation for that exact
address, chain, and provider defaults to Hosted; explicit selections are never
rewritten, including Manual Hosted/Venue; everything else is sent as-is.
EVM address comparison ignores case; SVM comparison does not. The backend commit
gate is what blocks (`signing_denied`, `broadcaster_incompatible`,
`broadcaster_unsupported_for_chain`), and it fires only when a transaction is
prepared, so a locked wallet or a missing delegation still lets the user chat.
Missing Auto capability blocks execution there; it never falls back to Manual.
An uncertain start retries the same complete intent and idempotency key.

`userState.evm.broadcaster` and `userState.svm.broadcaster` are optional values
`wallet | hosted | venue`, not authorization. Backend agent policy bounds them.
Assembly freezes explicit selections and agent defaults. Otherwise commit defaults
to Hosted for Auto or Wallet for Manual; it rejects Auto × Wallet and
unsupported adapters without changing authorizer, submitter, or payer.

## EVM routes

| Broadcaster × execution | Manual × UI                       | Manual × CLI                          | Auto × UI                 | Auto × CLI                |
| ----------------------- | --------------------------------- | ------------------------------------- | ------------------------- | ------------------------- |
| Wallet × no AA          | Wallet signs/submits              | Local key signs/submits               | Invalid; prepare Hosted   | Invalid; prepare Hosted   |
| Hosted × no AA          | Unsupported adapter               | Unsupported adapter                   | Provider signs/submits    | Provider signs/submits    |
| Venue × no AA           | Unsupported adapter               | Unsupported adapter                   | Unsupported adapter       | Unsupported adapter       |
| Wallet × AA             | Unsupported adapter               | Unsupported adapter                   | Invalid                   | Invalid                   |
| Hosted × AA             | Owner authorizes; backend submits | Owner key authorizes; backend submits | Server authorizes/submits | Server authorizes/submits |
| Venue × AA              | Unsupported adapter               | Unsupported adapter                   | Unsupported adapter       | Unsupported adapter       |

SVM sealing is not AA. Supported no-AA adapters additionally allow Manual Hosted
(supported agent-bound instructions) and Manual/Auto Venue (with the venue adapter).
Clients preserve explicit Hosted/Venue selections under Manual. Signed bytes return
through the existing Action lifecycle, not Wallet submission.

## Client contract

Chat and Workflows use the connected provider's capabilities for the selected
account and network. MetaMask refreshes on focus, reconnect and every 30
seconds while visible. A clean bundle refusal suppresses another attempt for
30 seconds for that provider, address and chain. Rabby skips the probe because
it can prompt the user.

Before reserving a browser send, the widget checks that the MetaMask connector
still exposes the reviewed account. If it is locked, disconnected or silent
for four seconds, the request stays available for retry or rejection.
Once the wallet accepts a batch, the browser saves its calls ID with the
attempt. Check status can recover receipt hashes for verification by Commit
Service without opening another send. If the wallet returns no outcome and
the model turn has ended, the composer accepts a new message while Aomi
waits for the receipt. Dismiss hides an unresolved review in
the sidebar while the controller keeps polling. It cannot cancel a wallet send.

- UI prompts only for Manual. Auto never returns a caller-signature prompt.
- CLI selects EVM with `--public-key` and SVM with `--solana-public-key`.
  Auto needs account authentication and delegation, not the selected wallet's
  private key. Manual requires a matching local key and supported adapter.
- CLI `--aa`/`--eoa` assert the prepared Action kind. They cannot change it;
  obsolete AA provider/mode overrides are rejected.
- Backend AA signatures use the supplied bytes exactly once. Ordinary backend
  transactions cannot acquire wallet-side AA or an injected paymaster at
  execution.
- Portable Pipeline V2 Builds retain origin, expiry, digest and attestation.
  Native action records are not a second wallet Action envelope.

Unit/component tests cover these boundaries. Real provider popups and funded
onchain execution are separate release gates, not implied by these tests.
