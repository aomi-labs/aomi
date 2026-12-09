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
Aomi MCP (`/v1/mcp`, scopes `mcp`, `aomi:read`, `aomi:act`, `aomi:execute`)
and agent-locked MCPs. The `aomi:` scopes are a ladder: a grant holding a
higher rung holds every lower one (`withScopeLadder`). It uses the official OAuth Provider, MCP, CIMD, JWT/JWKS, Anonymous,
Bearer, and device-authorization components. The exact resources and scope
vocabulary live in `policy.ts` and `better-auth/oauth-policy.ts`. A
dynamically registered client bound to the retired Agent or Pipeline MCP is
rebound to the unified MCP on the same host at its next authorize; custom
Aomi token, refresh, registration, PKCE, or revocation endpoints are not part
of this architecture.

Access tokens live five minutes. A refresh token lives 90 days on an MCP
resource (the Aomi MCP and every agent MCP) and 30 days on the REST resources,
set per resource in `auth.ts` and `oauth/agent-mcp-resource.ts`. The global
`refreshTokenExpiresIn` is the 90-day ceiling, so a grant that names no
resource (OIDC-only) also gets 90 days. Every refresh rotates the token and
restarts its lifetime, so an agent signs in once per machine and stays
connected while it is used. A refresh does not need the browser session it
was granted from, which expires after 7 days unused. Signing out of a live
session (`session.delete.before` in `auth.ts`) revokes the MCP refresh tokens
that session granted. Better Auth's back-channel logout keeps every
`offline_access` refresh token. A session deleted because it expired revokes
nothing. Settings → Connections removes one client's consent and tokens
across the account (`DELETE /v1/account/connections/oauth/:client_id`).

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

Better Auth owns browser/device sessions. SIWE sign-in verifies an ERC-4361 message through the Better Auth SIWE package. Privy/Para token sign-in goes through the Aomi provider package, which verifies the provider token server-side, creates or finds a Better Auth user, links the provider identity in the `aomi_*` graph, syncs attested provider wallets, and sets the Better Auth session cookie.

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

Privy and Para provider verification lives under
`packages/account/src/providers/`. Provider tokens are verified server-side
before account sign-in or linking, and provider-attested wallets are synced
only when the corresponding REST credentials are configured.

## Operational Notes

- Raw provider credentials must never be returned to MCP callers or persisted in approval rows.
- Raw Privy/Para tokens must never be stored in Aomi account tables.
- `PORTAL_SERVICE_PRIVATE_KEY` provides the `aomi-bff` Ed25519 signing key. Only Build reads it, to mint sidecar bearers. The portal and landing mint nothing; the edge mints as `aomi-edge`. The matching public key lives in `packages/account/src/topology-data.ts` and the backend `service.toml`.
- Privy and Para verification keys/secrets are server-only and must not be exposed to the browser.

## Related Topics

- [auth/facts/wallet-kit.md](wallet-kit.md)
- [auth/facts/base-account.md](base-account.md)
- [client-runtime/facts/react-runtime.md](../../client-runtime/facts/react-runtime.md)

### Terminal authentication

`aomi login` uses the OAuth device authorization flow and `/oauth/device`.
The retired Privy/Para loopback handoff (`/device-auth` and
`/v1/account/device-auth/*`) and its SDK grant method are removed. Provider
sign-in and linking remain available through the browser account flow.

The unused `/v1/account/session/cli` rotation endpoint is removed. OAuth
refresh remains the terminal renewal mechanism; Better Auth session bearers
remain supported for REST sign-in.

### Hosted agent MCP resources

Hosted resources use `https://<AGENT_MCP_HOST>/<publisher>/<name>` (else
`<portal>/v1/mcp/<publisher>/<name>`). Runtime code reads only the canonical
resource URI; resources and grants for retired paths are not migrated.
