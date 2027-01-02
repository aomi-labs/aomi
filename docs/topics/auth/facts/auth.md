---
title: Auth
owner: frontend
status: authoritative
area: auth
review_after_days: 30
sources_of_truth:
  - packages/account/src/account.ts
  - packages/account/src/better-auth/auth.ts
  - packages/account/src/better-auth/provider-package.ts
  - packages/account/src/service/account-service.ts
  - packages/account/src/service/provider-exchange.ts
  - packages/account/src/types.ts
---

# Auth

## Overview

`@aomi-labs/account` owns account auth: Better Auth sessions, SIWE/SIWS,
provider-token sign-in/linking, anonymous users, OAuth Provider 1.7, and
canonical Aomi account resolution.

One Better Auth issuer serves Agent REST, Pipeline REST, Account REST, the one
Aomi MCP (`/v1/mcp`, scopes `aomi:read`, `aomi:act`, `aomi:execute`, `offline_access`)
and agent-locked MCPs. The `aomi:` scopes are a ladder: a grant holding a
higher rung holds every lower one (`withScopeLadder`). It uses the official OAuth Provider, MCP, CIMD, JWT/JWKS, Anonymous,
Bearer, and device-authorization components. The exact resources and scope
vocabulary live in `policy.ts` and `better-auth/oauth-policy.ts`. A
dynamically registered client bound to the retired Agent or Pipeline MCP is
rebound to the unified MCP on the same host at its next authorize; custom
Aomi token, refresh, registration, PKCE, or revocation implementations are not
part of this architecture.

MCP refresh tokens live 90 days and every refresh restarts that; REST resources
keep 30 days. Signing out of a live session revokes the MCP refresh tokens it
granted (`session.delete.before` in `auth.ts`).

A client's declared `grant_types` are a request, not a contract: clients list
every grant they can use with any authorization server. Both registration
routes keep the grants this server offers and ignore the rest. Dynamic
registration narrows in `oauth/request-policy.ts`, then still requires exactly
one public profile (authorization code or device code, each with refresh
token). Client ID metadata documents narrow in the OAuth Provider patch. The
stored and returned grants are the narrowed list, so the token endpoint rejects
grants this server does not offer. One grant is implicit: the provider lets any
client registered for authorization code use refresh token, even when its
stored list omits it.

## Source Map

- [packages/account/src/account.ts](../../../../packages/account/src/account.ts)
- [packages/account/src/better-auth/auth.ts](../../../../packages/account/src/better-auth/auth.ts)
- [packages/account/src/better-auth/provider-package.ts](../../../../packages/account/src/better-auth/provider-package.ts)
- [packages/account/src/service/account-service.ts](../../../../packages/account/src/service/account-service.ts)
- [packages/account/src/service/provider-exchange.ts](../../../../packages/account/src/service/provider-exchange.ts)
- [packages/account/src/types.ts](../../../../packages/account/src/types.ts)

## Key Flows

### Account Sign-In

Portal waits for a confirmed account session before reading saved chats.
An explicit `accountSessionAvailable={false}` holds history reads even when
a wallet connects. Hosts that omit this prop retain wallet-based loading.
When Privy reports a subject before its token is ready, the widget retries
the credential read with bounded backoff. Logout cancels this recovery.

Better Auth owns browser/device sessions. SIWE sign-in verifies an ERC-4361 message through the Better Auth SIWE package. Privy token sign-in goes through the Aomi provider package, which verifies the provider token server-side, creates or finds a Better Auth user, links the provider identity in the `aomi_*` graph, syncs attested provider wallets, and sets the Better Auth session cookie.

The consent page says who asks, where the browser returns, which account is in
use and what the grant allows; longer wording sits under Details, and scopes
outside the `aomi:*` ladder are always listed in full. For execution access it
reads the account's agent wallets and shows each one's approval mode. Allow
waits up to ten seconds for that read, or for its failure. On an ordinary
request Allow saves only the modes the user changed, before the grant; the
backend replaces the whole list, so the save reads the stored modes again and
sends the rest back unchanged. An agent-specific or Ask-only request saves the
full list the page shows, even without an edit. A failed save grants nothing,
and Deny writes nothing.

Portal’s normal sign-in and its OAuth sign-in take their rows from one list
(`apps/portal/src/components/providers/sign-in-options.tsx`): Google, then
email. Normal sign-in adds “More ways to sign in”, which opens Privy with every
method its app enables, then lists each network’s wallets, installed first. The
OAuth page has one wallet row instead, because it starts no wallet SDK. On
normal sign-in both are always shown.

Both pages run Google and email through one component, `PrivyLogin`
(`packages/widget/src/wallet/providers/privy/privy-login.tsx`): Google leaves
for Google’s own page, email opens Privy’s dialog. Both confirm the account
with `exchangeProviderSession` (`wallet/account/exchange-session.ts`). They
keep separate session rules. The OAuth page accepts only the login it just
started; normal sign-in also resumes a restored Privy session and links a
login after “Add a wallet”. On normal sign-in a Google return must belong to
this tab, once and within ten minutes. The widget creates missing embedded
wallets before the exchange, because Privy creates them only in its dialog.
It waits for Privy’s hidden wallet frame first. After 15 seconds the exchange
goes ahead without them, and a wallet that arrives later is added by linking
the same login to the same account again.

Portal’s OAuth login and consent routes resolve the cookie through `GET /v1/account`
before starting any wallet SDK. The sign-in sheet offers methods enabled by
the Privy app as equal rows, Google first, and loads Privy only on selection. This login disables automatic
Ethereum and Solana wallet creation. External wallets use the
wallet picker on demand. A Google return carries a one-use nonce for a
tab-local, expiring signed request. Privy validates its own OAuth state and the
Portal checks the resulting cookie against the exchanged account and subject
before continuing. Cancelling the attempt aborts outstanding exchange requests.

For native and widget provider sign-in, a shared email or an email-derived
Better Auth record alone cannot recover an account. Recovery requires the
verified subject in its issuer and tenant or a wallet attested by that provider.
Native sign-in distinguishes missing REST configuration from a failed lookup. Neither proves a new subject has no existing wallets. Privy wallet pages
share one five-second deadline. A verified Privy identity token listing only
Google or email logins can create a wallet-free account if all recovery
signals are unclaimed. Other unknown
identities require a successful lookup. Partial claims never revoke wallets.

### OAuth and backend bearer handoff

Public OAuth access tokens are verified at the portal for the exact resource,
business scope, and optional DPoP proof. Session and anonymous Bearer callers
remain supported only on REST. The portal maps the Better Auth subject to the
canonical Aomi UUID, strips the public credential, and mints the existing
`aud=aomi-api-server` assertion with downscoped resource, scope, client,
auth-source, and user/guest context. Rust verifies and narrows that context
again before minting `aud=aomi-backend`. A public OAuth token never reaches
Rust.

Anonymous account upgrades run through Better Auth `onLinkAccount`. The
canonical identity rows are relinked transactionally before Better Auth deletes
the old anonymous user; OAuth sessions, refresh tokens, access tokens, and
consents cascade from that old user. A verified subject already owned by a
different canonical UUID fails with the explicit merge-required recovery path.

JWT/JWKS is public OAuth plumbing only. Backend identity still crosses the
service mesh through the Aomi EdDSA signer, never through `/api/auth/token`.

### Providers

Privy verification lives under
`packages/account/src/providers/`. Provider tokens are verified server-side
before account sign-in or linking. Reconciliation of embedded wallets is
scoped to one provider, issuer, tenant and subject. A provider widget session
requires a live identity for its original account in the configured login app
on every use, including OAuth handoff.

Privy is the only embedded login provider. Disabled identities and their
wallets stay out of the account UI and login-factor counts. Managed keys,
including those detached from a wallet, remain reserved. They cannot sign a
user in, create a new account, be linked or identify a merge candidate.

### Archived agent wallets without a key

The backend's move to Privy archives every earlier agent wallet and sets
`agent_wallet_keys.public_key_id` to NULL. No flag marks these wallets.

- The key's `public_keys` row stays, under an identity with method `agent`. The
  account graph lists it nowhere, refuses to unlink it and keeps it when the
  account is deactivated.
- The agent wallet API returns such a wallet archived, with no addresses. The
  widget does not show it, so it cannot be restored. An archived wallet that
  still has an address keeps Restore and Send.

## Operational Notes

- Raw provider credentials must never be returned to MCP callers or persisted in approval rows.
- Raw Privy tokens must never be stored in Aomi account tables.
- Only the edge mints service bearers, as `aomi-edge`. The portal, Build and landing mint nothing. Its public key lives in `packages/service-identity/src/topologies.ts` and the backend `service.toml`.
- Privy verification keys/secrets are server-only and must not be exposed to the browser.

## Related Topics

- [auth/facts/wallet-kit.md](wallet-kit.md)
- [auth/facts/base-account.md](base-account.md)
- [client-runtime/facts/react-runtime.md](../../client-runtime/facts/react-runtime.md)

### Terminal authentication

`aomi login` uses the OAuth device authorization flow and `/oauth/device`.
The retired provider loopback handoff (`/device-auth` and
`/v1/account/device-auth/*`) and its SDK grant method are removed. Provider
sign-in and linking remain available through the browser account flow.

The unused `/v1/account/session/cli` rotation endpoint is removed. OAuth
refresh remains the terminal renewal mechanism; Better Auth session bearers
remain supported for REST sign-in.

### Hosted agent MCP resources

Hosted resources use `https://<AGENT_MCP_HOST>/<publisher>/<name>` (else
`<portal>/v1/mcp/<publisher>/<name>`). Runtime code reads only the canonical
resource URI; resources and grants for retired paths are not migrated.
