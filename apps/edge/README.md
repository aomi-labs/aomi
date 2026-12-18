# aomi-edge

The Cloudflare Worker that is the public edge for every Aomi HTTP surface. It
replaced product-mono's old in-repo Worker and owns the proxy half of
the Portal and Build BFFs.

One rule for every route: **the Worker owns the outside shape, the Rust
services own the inside shape.** Whatever a browser, CLI, MCP client or x402
venue sends, the Worker turns it into one typed call with a bearer it minted
as topology node `aomi-edge`. Rust never sees a venue header, a cookie or a
venue-specific URL.

## Route ownership after cutover 1

- `src/api/*` and `src/kernel/*`: the routing core ported from product-mono: route allowlist,
  CORS profiles, healthy origins from the private `FLEET` binding, tunnel failover,
  the hosted-agent availability probe and the manager cutover switch.
- `src/api/routes.ts`: the One Aomi HTTP mirror on the API Server
  (`/v1/catalog*`, `/v1/run`, `/v1/builds/bld_…` and its `retrieve` and
  `commit`), each path with its own methods. The Edge exchanges REST OAuth
  credentials for scoped assertions. A signed budget is required for OAuth
  checkout. Build capabilities and x402 proofs pass through. Cookies and
  caller-supplied budget headers are stripped. The payment challenge and
  receipt headers remain visible to browser clients.
- `src/api/x402.ts`: `/.well-known/x402`, which lists
  `POST /v1/builds/{id}/retrieve` as the one paid resource (x402 v2, USDC,
  outcome-priced) and points at `https://aomi.dev/skill.md`.
- `src/identity.ts`: the edge as an `AomiService` over
  `@aomi-labs/service-identity`; every bearer the proxies send is minted here.
- `src/portal/*`: the portal surface. On a `PORTAL_HOSTS` host the edge is
  the portal's only server; page paths pass through to `PORTAL_UPSTREAM_ORIGIN`
  (the portal app) unchanged, cookies included.
  `PORTAL_HOST_REDIRECTS` (`legacy-host=https://canonical-host`, comma
  separated) answers a retired portal host with an uncached 308 to the same
  path on a `PORTAL_HOSTS` origin, before any page, auth or API handling.
  - `principal.ts`: who is calling, from exactly one credential. OAuth access
    tokens (Bearer or DPoP) are verified against Better Auth's JWKS (isolate
    and `EDGE_CACHE`). A session cookie, Better Auth bearer or widget session
    token is read from the database in-process (`src/auth/server.ts`).
  - `@aomi-labs/account/policy`: shared session capabilities, OAuth resource
    policies and the one `authorize` check.
  - `routes.ts`: the route table. `/v1/agent/**`, `/v1/pipeline/**`,
    `/v1/account/{packages,transaction-safety,credits,statement}`, the account's
    wallets, agent wallets, ask modes and platform links (`/v1/account/{wallets,
agent-wallets,pause-all,connection-settings,connections/:key/wallets,
link}`), thread-less commits (`/v1/commits/:ref/**`), the agent, pipeline
    and agent-locked (`/<publisher>/<name>` on the MCP host, else
    `/v1/mcp/:publisher/:name`) MCP transports, the `/api/*` backend
    allowlist, discovery and the public catalog. Bearers are minted as
    `aomi-edge` with the same delegated claims the portal minted as
    `aomi-bff`; a backend bearer carries no scope, only how the caller signed
    in (`auth_source`: `session`, `cli_session`, `widget`, `oauth`), its
    class and its OAuth client, which decide portal-only writes, approvals
    and a thread's origin.
    MCP checkout without a positive grant budget is proof-only. The edge
    forwards a zero spending limit so a valid x402 payment can be used
    without authorizing an account debit. REST OAuth checkout still requires
    a budget. Both transports share the account and OAuth client's daily
    allowance. Switch from grant-based accounting at UTC midnight or reconcile
    earlier debits before cutover.
  - `headers.ts` and `src/kernel/{proxy,cors}.ts`: forwarding headers and
    open-widget CORS; the cookie CSRF rule is `@aomi-labs/account/csrf`.
- `src/auth/*`: the account surface on a portal host. Better Auth
  (`@aomi-labs/account/better-auth`, built once per isolate) and its OAuth
  server, device login and consent under `/api/auth/**`, widget sign-in
  (`/api/auth/widget/**`), the account graph (`/v1/account`, identities,
  wallets, connections, merge and provider links), the OAuth discovery documents and
  `/openapi.json`. Every request that needs the database gets its own pg
  pool over the `HYPERDRIVE` binding (`withDatabase`), closed when it ends.
- `src/landing.ts`: the Landing surface. On a `LANDING_HOSTS` host the edge
  forwards the API consoles' public thread routes to the backend anonymously
  and passes every other path to the private Landing page Worker
  (`LANDING_PAGES`).
- `src/dev.ts` supplies local backend admission for browser contracts.
  Interactive `wrangler dev --env dev` uses `src/dev/wallet-worker.ts` to add
  the E2E wallet harness (`/api/dev/e2e/*`). Both entries are local only.

- `src/build/*`: the Build surface (cutover 1, step 3). On a `BUILD_HOSTS`
  host the edge serves Build's GitHub sign-in (`/api/build/auth/github/*`), CLI
  login (`/api/build/cli/*`), builder credits (`/v1/builder/credits/**`), the
  anonymous GitHub App install start, the launch, deployments and operate
  control-plane families (`/api/build/{launch,deployments,operate}/**`) and
  the release API (`/api/build/{packages,agents}/:name/*`);
  everything else passes through to `BUILD_UPSTREAM_ORIGIN` (the Vercel Build
  app) unchanged: the build sandbox, integrations and local-only helpers.
  - `session.ts`: the `aomi_github`, `aomi_github_visibility` and
    `aomi_github_oauth_request` cookies and the CLI bearer, signed with
    `BUILD_SESSION_SECRET` (HS256, and a JWE for the PKCE exchange code
    derived from it). The Build server's remaining routes still read the
    `aomi_github` cookie and CLI bearer with the same value under its own
    `BUILD_SESSION_SECRET`, until those routes move here.
  - `manager-client.ts`: the GitHub code exchange and project claim, called
    as the `aomi-edge` service. `src/kernel/manager.ts` is the single resolver
    for Manager destinations across the API and Build surfaces.
  - `deploy.ts`, `operate.ts`: the launch, deployments and operate routes,
    each one `endpoint()` (auth, a zod input, a handler) with the ownership
    checks of the Build BFF. The manager is called through
    `@aomi-labs/internal` (`ManagerClient`) with a five-minute `aomi-edge`
    service bearer; failures answer with the same
    `{ error, code?, retryable?, deployError? }` bodies.
  - `api-keys.ts`: builder API keys (`aomi_key_…`), stored as SHA-256 hashes
    in the `api_keys` table behind `HYPERDRIVE` (the migration is
    product-mono's). `GET`, `POST` and `DELETE /api/build/keys` list, create
    and revoke the signed-in builder's keys and take the portal session
    cookie only. A key holds some of `project:{deploy,activate,observe}`,
    `package:{publish,promote}` and `agent:{publish,promote}`. A request
    presenting a key is served only by the release routes and the
    `endpoint()` routes that stay on the manager (activate, promote and the
    secrets routes read the vault and refuse a key). Its manager calls carry a `role: "user"` builder
    bearer (`auth_source: "api_key"`, the key's capabilities as `scope`)
    instead of the service bearer, so the manager enforces the capabilities;
    calls that leave the manager's routes, such as the secrets vault, are
    refused at the edge. Credits, sign-in, key management and the
    pass-through answer a key 403.
  - `releases.ts`: package releases and agent configs. `/api/build/<path>`
    proxies to the manager's `/api/<path>` with the raw body, at most 10 MB
    (`413 too_large`). A key needs the route's capability
    (`403 insufficient_scope`); a CLI bearer or the session cookie is sent as
    a builder bearer holding all four release capabilities.
  - `github-auth.ts` also serves the local dev sign-in,
    `GET /api/build/auth/github/dev-sign-in`. It issues the `aomi_github`
    session for the builder in `BUILD_DEV_SIGN_IN=<github_user_id>:<login>`
    without calling GitHub, and the status route reports `devSignIn`. It is
    404 unless that var is set and the topology is `default`; deploy never
    passes the var.
  - Not moved: `build/**` (the Vercel sandbox) and `integrations`.

The portal has no server code: every portal API path is served here. Build
retains its sandbox and sidecar authentication; sidecar bearers still use the
`aomi-sidecar` audience.

## Tracing

Edge is the trace boundary. Every request gets a new W3C root `traceparent` at entry (`src/kernel/trace.ts`), and any `traceparent`, `tracestate` or `baggage` the caller sent is dropped, so no client picks a trace id or forces sampling on. Edge samples traces probabilistically (`TRACE_SAMPLE_RATIO`, default 10%) and the Rust services inherit that decision. The header allowlists toward Backend and the API Server pass `traceparent`. Edge exports no spans of its own: in Tempo the api-server or Backend server span is the first span of the trace, under Edge's injected parent id.

Edge sends account events to PostHog (`signed_up`, `signed_in`, `mcp_connected`, `cli_connected`, `$create_alias`) after the response when `POSTHOG_PROJECT_TOKEN` is set: see `docs/topics/apps/facts/product-analytics.md`.

## Running

The example below uses local backend bindings from `.dev.vars`.

```sh
pnpm --filter aomi-edge test        # vitest, no network
pnpm --filter aomi-edge typecheck
cp apps/edge/.dev.vars.example apps/edge/.dev.vars
CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgresql://postgres:postgres@127.0.0.1:54322/<db> \
  pnpm --filter aomi-edge dev
```

Set `LOCAL_BACKENDS` to a comma-separated list of loopback origins or explicit
HTTPS `*.ts.net` origins for split development. Only the local entry reads it.

When a route needs a backend, Edge calls `GET https://fleet/origins` through
the private `FLEET` binding with a 1.5-second timeout. The response carries a
positive safe integer `generation` and an `origins` array of
`https://<intent>.origins.aomi.dev` origins. Each intent is one DNS label.
Missing, invalid, unavailable or empty admission yields a non-cacheable 503.
Independent routes remain available. Each read starts at a random origin
without thread affinity. Reconnects retain the caller's cursor and read
admission again. Safe requests, including public catalog reads, can fail over
on transport or tunnel failures. Edge never replays an uncertain POST.

Each hosted-agent availability probe has a 1.5-second deadline. A timed-out
origin is unavailable for that attempt, so healthy pool members can serve
the request; configured warm-up retries retain their existing limit.

## Deploying

`wrangler.jsonc` is one configuration for every environment: staging, rc and
production deploy the same revision with the same settings. What differs per
environment is inventory and comes from the deploy environment, never from
this repository:

- `EDGE_WORKER_NAME` (`aomi-edge-<env>`), `EDGE_ROUTES` (comma-separated route
  patterns) and `EDGE_TOPOLOGY` (`staging`, `rc` or `production`);
- `FLEET_SERVICE` must equal `aomi-fleet-<EDGE_TOPOLOGY>`. Release keeps each
  environment on its prior pinned Edge until its Fleet service exposes the
  `Admission` entrypoint. Only then does release supply this deploy setting
  and advance that environment. The setting creates a service binding and
  is never passed as a runtime var.
- the origins `API_SERVER_ORIGIN`, `PAYMENT_ORIGIN`,
  `PORTAL_UPSTREAM_ORIGIN`, `BUILD_UPSTREAM_ORIGIN` and `MANAGER_ORIGIN`;
- the hosts and policies `PORTAL_HOSTS`, `BUILD_HOSTS`, `LANDING_HOSTS`,
  `CORS_ALLOWED_HOST_PATTERNS` and `BUILD_DEFAULT_PLATFORM`;
- `BUILD_GITHUB_CLIENT_ID`, the environment's one-shot GitHub App client id,
  required wherever `BUILD_HOSTS` is set;
- the optional auth settings `PORTAL_TRUSTED_ORIGINS`,
  `AOMI_TRUSTED_ORIGINS` and `AOMI_AUTH_DOMAIN` (the SIWE domain, default the
  `BETTER_AUTH_URL` host);
- where the environment runs the portal, `BETTER_AUTH_URL` (the portal origin
  Better Auth issues for) and `EDGE_HYPERDRIVE_ID`, the environment's Hyperdrive
  config, created with `--caching-disabled`. The deploy binds it in a generated
  copy of the config; without a portal it drops the local binding.
  `LANDING_HOSTS` requires `LANDING_PAGES_SERVICE`, the private Landing page
  Worker the deploy binds as `LANDING_PAGES`.

`scripts/deploy.mjs` passes them to `wrangler deploy` as `--name`, `--route`
and `--var`. `aomi-labs/release`'s deploy pipeline reads them from its
`infra/cloudflare/edge-environments.json` and Terraform inventory, so routing a
new host is a release change plus a deploy, with no change here.

### Secrets

The Worker's secrets are `EDGE_SERVICE_PRIVATE_KEY`, `BETTER_AUTH_SECRET`,
`BUILD_SESSION_SECRET`, `BUILD_GITHUB_TOKEN` and the Privy and Para keys the
account surface verifies with. Each one is stored in exactly one place, the
matching `aomi-labs/release` GitHub Environment (`staging`, `rc`, `production`),
copied from 1Password. Its deploy pushes them to the Worker on every deploy.

- Never run `wrangler secret put` by hand. A value that exists only on the
  Worker is stored nowhere else, so nobody can read it back or rotate it.
- `EDGE_SERVICE_PRIVATE_KEY`: generate it with `pnpm --filter aomi-edge
generate-key <env>`. Store the private half with `gh secret set
EDGE_SERVICE_PRIVATE_KEY -e <env> -R aomi-labs/release` after storing it in 1Password. Commit the
  public half in `packages/service-identity/src/topologies.ts` and
  product-mono's `service.<env>.toml` in the same change.
- `BETTER_AUTH_SECRET`: the portal's current value, so sessions and the
  encrypted OAuth signing keys survive the move.
- `BUILD_SESSION_SECRET`: the HS256 key of Build's GitHub session cookies. The
  Build server holds the same value until its last cookie-reading routes move
  to the edge. Rotate both together, from the GitHub Environment value.
- `BUILD_GITHUB_TOKEN`: read access to platform repositories for the
  release-manifest secret gate. Only the edge reads it.

Everything else is either a per-environment `--var` from the deploy
environment or a constant in code. There are no committed Wrangler vars.

## Portal and Build host prerequisites

An environment's portal routes (`<portal host>/api/*`, `/v1/*`,
`/.well-known/*`) only take effect when that hostname is proxied by Cloudflare
(orange cloud) in the `aomi.dev` zone; a DNS-only CNAME to Vercel bypasses the
Worker. `PORTAL_UPSTREAM_ORIGIN` must be the portal's Vercel alias, never the
public host, or the Worker would call itself.

The same holds for `build-staging.aomi.dev/api/*` and `/v1/*` with
`BUILD_UPSTREAM_ORIGIN`. The GitHub OAuth apps' callback URL stays
`https://<build host>/api/build/auth/github/callback`, which the edge now answers.
Build signs in with the staging or production GitHub App for its topology. Their
public OAuth client ids are committed in `src/build/github-auth.ts`. The client
secrets stay in Manager's second `[[apps]]` entry (app index 2).

## Clean cutover from #806

The Edge owns authentication, account APIs and Build control-plane endpoints.
The Build server still owns sandbox orchestration, integrations and sidecar
access; it is a separate signer (`aomi-build`), not another Edge identity.

Build app endpoints use `/api/build/*` (deployment operations under
`/api/build/deployments/*`); dev wallet helpers use `/api/dev/e2e/*`.
Guest sign-in has one endpoint, `POST /api/auth/guest`; `/api/auth/widget/guest`
and `/api/auth/sign-in/anonymous` stay as aliases for published SDKs
(client <= 0.11, widget <= 4) until partners have upgraded.

Before deploying the stack, reconcile these external settings together:

- `BUILD_DEFAULT_PLATFORM` selects Build's default platform.
- Supply Build's existing signing key under `BUILD_SERVICE_PRIVATE_KEY` and
  update the sidecar image to trust issuer `aomi-build`. The committed public
  keys stay unchanged; the service and key identifiers are renamed.
- Update the GitHub OAuth callback to `/api/build/auth/github/callback`.
- Deploy the Edge and app/sidecar outputs as one coordinated cutover. No old
  route, configuration-name or signing-identity aliases are retained.
